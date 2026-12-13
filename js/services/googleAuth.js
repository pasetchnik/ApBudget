import {
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_ID_STORAGE_KEY,
  GOOGLE_OAUTH_SCOPE,
} from '../config.js';

const GIS_URL = 'https://accounts.google.com/gsi/client';
const PROFILE_KEY = 'ap_budget_google_profile';
const SESSION_KEY = 'ap_budget_google_session';
const TOKEN_KEY = 'ap_budget_google_token';
const TOKEN_MARGIN_MS = 60_000;
const TOKEN_TIMEOUT_MS = 20_000;

const listeners = new Set();

let gisPromise = null;
let tokenClient = null;
let tokenClientId = null;
let tokenRequestPromise = null;
let pendingTokenRequest = null;
let token = readSessionToken();
let profile = readStoredProfile();
let signedIn = readFlag(SESSION_KEY) && Boolean(profile);
let signingIn = false;
let lastError = null;

function safeGet(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage, key, value) {
  try {
    storage.setItem(key, value);
  } catch {
    /* Приватный режим браузера может запрещать storage. */
  }
}

function safeRemove(storage, key) {
  try {
    storage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function readFlag(key) {
  return safeGet(window.localStorage, key) === '1';
}

function readJson(storage, key) {
  const raw = safeGet(storage, key);
  if (!raw) {
    return null;
  }

  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function readStoredProfile() {
  const stored = readJson(window.localStorage, PROFILE_KEY);
  if (!stored || typeof stored.name !== 'string') {
    return null;
  }

  return {
    name: stored.name,
    email: typeof stored.email === 'string' ? stored.email : '',
    picture: typeof stored.picture === 'string' ? stored.picture : '',
  };
}

function readSessionToken() {
  const stored = readJson(window.sessionStorage, TOKEN_KEY);
  if (!stored || typeof stored.accessToken !== 'string') {
    return null;
  }

  const expiresAt = Number(stored.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    safeRemove(window.sessionStorage, TOKEN_KEY);
    return null;
  }

  return { accessToken: stored.accessToken, expiresAt };
}

function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function getProfile() {
  return profile
    ? { ...profile, initials: initials(profile.name) }
    : null;
}

export function getClientId() {
  const stored = safeGet(window.localStorage, GOOGLE_CLIENT_ID_STORAGE_KEY);
  const value = stored !== null ? stored : GOOGLE_CLIENT_ID;
  return String(value ?? '').trim();
}

export function setClientId(value) {
  const next = String(value ?? '').trim();
  const previous = getClientId();

  // Пустое значение сохраняем как override, если Client ID задан в config.js:
  // так пользователь может отключить интеграцию прямо в интерфейсе.
  if (next || GOOGLE_CLIENT_ID) {
    safeSet(window.localStorage, GOOGLE_CLIENT_ID_STORAGE_KEY, next);
  } else {
    safeRemove(window.localStorage, GOOGLE_CLIENT_ID_STORAGE_KEY);
  }

  if (next !== tokenClientId) {
    tokenClient = null;
    tokenClientId = null;
  }

  // Токен выпущен для конкретного Client ID — после смены нужен новый вход.
  if (previous !== next) {
    token = null;
    profile = null;
    signedIn = false;
    signingIn = false;
    lastError = null;
    safeRemove(window.sessionStorage, TOKEN_KEY);
    safeRemove(window.localStorage, PROFILE_KEY);
    safeRemove(window.localStorage, SESSION_KEY);
  }

  emit();
  return next;
}

export function isConfigured() {
  return getClientId().length > 0;
}

export function getAuthState() {
  return {
    configured: isConfigured(),
    signedIn,
    signingIn,
    profile: signedIn ? getProfile() : null,
    hasToken: Boolean(token && token.expiresAt > Date.now()),
    offline: !navigator.onLine,
    error: lastError,
  };
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  const state = getAuthState();
  for (const listener of listeners) {
    try {
      listener(state);
    } catch {
      /* Слушатель не должен ломать авторизацию. */
    }
  }
}

function loadGis() {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve(true);
  }

  if (gisPromise) {
    return gisPromise;
  }

  gisPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = GIS_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      resolve(Boolean(window.google?.accounts?.oauth2));
    };
    script.onerror = () => {
      gisPromise = null;
      resolve(false);
    };
    document.head.append(script);
  });

  return gisPromise;
}

function finishTokenRequest(result) {
  const request = pendingTokenRequest;
  pendingTokenRequest = null;
  request?.finish(result);
}

function handleTokenResponse(response) {
  if (!response?.access_token) {
    finishTokenRequest(null);
    return;
  }

  const expiresIn = Number(response.expires_in) || 3600;
  token = {
    accessToken: response.access_token,
    expiresAt: Date.now() + expiresIn * 1000,
  };
  safeSet(window.sessionStorage, TOKEN_KEY, JSON.stringify(token));
  lastError = null;
  finishTokenRequest(token);
  emit();
}

function handleTokenError(error) {
  if (error?.type && error.type !== 'popup_closed_by_user') {
    lastError = error.message || error.type;
  } else {
    lastError = null;
  }
  finishTokenRequest(null);
}

async function ensureTokenClient(clientId) {
  if (tokenClient && tokenClientId === clientId) {
    return tokenClient;
  }

  const loaded = await loadGis();
  if (!loaded) {
    return null;
  }

  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: GOOGLE_OAUTH_SCOPE,
    callback: handleTokenResponse,
    error_callback: handleTokenError,
  });
  tokenClientId = clientId;
  return tokenClient;
}

function requestToken(prompt) {
  if (!tokenClient) {
    return Promise.resolve(null);
  }

  if (tokenRequestPromise) {
    return tokenRequestPromise;
  }

  tokenRequestPromise = new Promise((resolve) => {
    let settled = false;
    let timer = null;

    const finish = (value) => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };

    pendingTokenRequest = { finish };

    try {
      tokenClient.requestAccessToken({ prompt });
    } catch {
      finish(null);
      return;
    }

    timer = window.setTimeout(() => finish(null), TOKEN_TIMEOUT_MS);
  }).finally(() => {
    tokenRequestPromise = null;
    pendingTokenRequest = null;
  });

  return tokenRequestPromise;
}

/**
 * Возвращает access token. Без interactive=true сначала пробует тихое
 * продление сессии. При отсутствии сети или согласия возвращает null.
 */
export async function ensureToken({ interactive = false } = {}) {
  if (token && token.expiresAt > Date.now() + TOKEN_MARGIN_MS) {
    return token.accessToken;
  }

  if (!isConfigured()) {
    return null;
  }

  if (!navigator.onLine) {
    lastError = 'offline';
    emit();
    return null;
  }

  try {
    const client = await ensureTokenClient(getClientId());
    if (!client) {
      lastError = 'offline';
      emit();
      return null;
    }

    const response = await requestToken(interactive ? 'select_account' : '');
    if (response?.access_token) {
      return response.access_token;
    }
  } catch {
    lastError = 'sign-in-failed';
    emit();
  }

  return null;
}

async function fetchProfile(accessToken) {
  const headers = { Authorization: `Bearer ${accessToken}` };

  try {
    const response = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)',
      { headers },
    );

    if (response.ok) {
      const data = await response.json();
      const user = data?.user;
      if (user) {
        return {
          name: user.displayName || user.emailAddress || 'Google аккаунт',
          email: user.emailAddress || '',
          picture: user.photoLink ? String(user.photoLink).replace(/=s\d+$/, '=s96') : '',
        };
      }
    }
  } catch {
    /* Пробуем резервный endpoint ниже. */
  }

  try {
    const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers,
    });

    if (response.ok) {
      const data = await response.json();
      return {
        name: data.name || data.email || 'Google аккаунт',
        email: data.email || '',
        picture: data.picture || '',
      };
    }
  } catch {
    /* Профиль необязателен для синхронизации. */
  }

  return { name: 'Google аккаунт', email: '', picture: '' };
}

export async function signIn() {
  if (signingIn) {
    return { ok: false, message: 'Вход уже выполняется.' };
  }

  const clientId = getClientId();
  if (!clientId) {
    lastError = 'no-client-id';
    emit();
    return {
      ok: false,
      message: 'Сначала укажите Google Client ID в настройках.',
    };
  }

  if (!navigator.onLine) {
    lastError = 'offline';
    emit();
    return {
      ok: false,
      message: 'Нет подключения к интернету. Локальный режим продолжает работать.',
    };
  }

  signingIn = true;
  lastError = null;
  emit();

  try {
    const accessToken = await ensureToken({ interactive: true });
    if (!accessToken) {
      return {
        ok: false,
        message: 'Вход через Google не выполнен. Проверьте Client ID и разрешения.',
      };
    }

    const nextProfile = await fetchProfile(accessToken);
    profile = nextProfile;
    signedIn = true;
    safeSet(window.localStorage, PROFILE_KEY, JSON.stringify(nextProfile));
    safeSet(window.localStorage, SESSION_KEY, '1');
    return { ok: true, profile: getProfile() };
  } catch {
    return { ok: false, message: 'Не удалось получить профиль Google.' };
  } finally {
    signingIn = false;
    emit();
  }
}

export async function signOut() {
  const currentToken = token?.accessToken ?? null;

  token = null;
  profile = null;
  signedIn = false;
  signingIn = false;
  lastError = null;
  safeRemove(window.sessionStorage, TOKEN_KEY);
  safeRemove(window.localStorage, PROFILE_KEY);
  safeRemove(window.localStorage, SESSION_KEY);
  emit();

  if (currentToken) {
    try {
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(currentToken)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        },
      );
    } catch {
      /* Отзыв токена — best effort; локальный выход уже выполнен. */
    }
  }

  return getAuthState();
}

/** Сбрасывает только access token, сохраняя профиль и отметку о входе. */
export function invalidateSessionToken() {
  token = null;
  safeRemove(window.sessionStorage, TOKEN_KEY);
  emit();
}

/**
 * Завершает сессию без отзыва токена: профиль остаётся в localStorage,
 * но приложение снова показывает кнопку «Войти через Google».
 */
export function expireSession() {
  token = null;
  signedIn = false;
  safeRemove(window.sessionStorage, TOKEN_KEY);
  safeRemove(window.localStorage, SESSION_KEY);
  emit();
}

/** Предзагрузка GIS, чтобы кнопка входа не теряла пользовательский жест. */
export function preloadGoogleIdentity() {
  if (!isConfigured() || !navigator.onLine) {
    return Promise.resolve(false);
  }
  return loadGis();
}
