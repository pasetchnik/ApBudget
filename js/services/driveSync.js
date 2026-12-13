import {
  DRIVE_DATA_FILE_NAME,
  DRIVE_SETTINGS_FILE_NAME,
  SYNC_DEBOUNCE_MS,
  SYNC_STARTUP_DELAY_MS,
} from '../config.js';
import * as googleAuth from './googleAuth.js';
import {
  createJsonFile,
  downloadJsonFile,
  findFile,
  isAuthError,
  isNetworkError,
  updateJsonFile,
} from './driveApi.js';

const SYNC_METADATA_FIELDS = [
  'lastSyncTime',
  'driveModifiedTime',
  'driveSettingsModifiedTime',
  'hasPendingChanges',
  'driveDataFileId',
  'driveSettingsFileId',
];

function parseTime(value) {
  const time = Date.parse(value ?? '');
  return Number.isFinite(time) ? time : 0;
}

function isDriveNewer(modifiedTime, baseline) {
  const remote = parseTime(modifiedTime);
  if (!remote) {
    return false;
  }

  const local = parseTime(baseline);
  if (!local) {
    return true;
  }

  return remote > local;
}

function userSettings(settings) {
  const copy = { ...settings };
  for (const field of SYNC_METADATA_FIELDS) {
    delete copy[field];
  }
  return copy;
}

function settingsPayload(snapshot) {
  return {
    ...snapshot,
    settings: userSettings(snapshot.settings ?? {}),
  };
}

/**
 * Двусторонняя синхронизация с Google Диском.
 *
 * Сервис хранит только метаданные в настройках приложения, а сам токен —
 * в модуле googleAuth. Любая сетевая ошибка оставляет локальные данные
 * нетронутыми и помечает их как ожидающие отправки.
 */
export function createDriveSync({ app, onConflict = null } = {}) {
  const listeners = new Set();

  let initialized = false;
  let internalDepth = 0;
  let changeCounter = 0;
  let debounceTimer = null;
  let startupTimer = null;
  let busyPromise = null;
  let authUnsubscribe = null;
  let previousSignedIn = false;

  const state = {
    configured: false,
    signedIn: false,
    signingIn: false,
    profile: null,
    offline: !navigator.onLine,
    pending: false,
    lastSyncTime: null,
    busy: false,
    error: null,
    errorKind: null,
    revision: 0,
  };

  function statusInfo() {
    if (!state.configured) {
      return { status: 'disabled', label: 'Локальный режим', hint: 'Укажите Client ID, чтобы включить Google Диск.' };
    }
    if (state.offline) {
      return { status: 'offline', label: 'Нет сети', hint: 'Изменения сохраняются локально.' };
    }
    if (state.busy) {
      return { status: 'syncing', label: 'Синхронизация…', hint: 'Обмен данными с Google Диском.' };
    }
    if (!state.signedIn) {
      return { status: 'signed-out', label: 'Вход не выполнен', hint: 'Войдите через Google, чтобы включить синхронизацию.' };
    }
    if (state.error) {
      return {
        status: 'error',
        label: state.errorKind === 'network' ? 'Ошибка сети' : 'Ошибка синхронизации',
        hint: state.error,
      };
    }
    if (state.pending) {
      return { status: 'pending', label: 'Есть локальные изменения', hint: 'Отправка на Диск произойдёт автоматически.' };
    }
    return { status: 'idle', label: 'Синхронизировано', hint: 'Данные совпадают с Google Диском.' };
  }

  function getState() {
    const info = statusInfo();
    return {
      ...state,
      ...info,
      clientId: googleAuth.getClientId(),
      canSync: state.configured && state.signedIn && !state.offline && !state.busy,
    };
  }

  function emit() {
    const snapshot = getState();
    for (const listener of listeners) {
      try {
        listener(snapshot);
      } catch {
        /* Подписчик не должен ломать синхронизацию. */
      }
    }
  }

  function applyAuth(auth) {
    state.configured = auth.configured;
    state.signedIn = auth.signedIn;
    state.signingIn = auth.signingIn;
    state.profile = auth.profile;
    state.offline = auth.offline;
  }

  async function refreshLocalState() {
    try {
      const settings = await app.settings.get();
      state.pending = settings.hasPendingChanges;
      state.lastSyncTime = settings.lastSyncTime;
    } catch {
      /* Настройки недоступны — работаем без метаданных. */
    }
  }

  function clearDebounce() {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  }

  function schedule(delay = SYNC_DEBOUNCE_MS) {
    if (!state.configured || !state.signedIn || state.offline) {
      return;
    }

    clearDebounce();
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      syncNow({ manual: false, reason: 'auto' }).catch(() => {});
    }, Math.max(500, delay));
  }

  /**
   * Вызывается после локальных изменений. Сохраняет флаг ожидания и
   * планирует фоновую отправку, если пользователь вошёл в Google.
   */
  function markChanged() {
    if (internalDepth > 0) {
      return;
    }

    // В локальном режиме метаданные синхронизации не нужны.
    if (!googleAuth.isConfigured()) {
      return;
    }

    changeCounter += 1;
    const wasPending = state.pending;
    state.pending = true;

    if (!wasPending) {
      app.settings.setSyncMetadata({ hasPendingChanges: true }).catch(() => {});
    }

    emit();
    schedule();
  }

  function isInternal() {
    return internalDepth > 0;
  }

  async function runInternal(callback) {
    internalDepth += 1;
    try {
      return await callback();
    } finally {
      internalDepth -= 1;
    }
  }

  async function resolveConflict(kind) {
    if (typeof onConflict !== 'function') {
      return 'cancel';
    }

    try {
      const choice = await onConflict(kind);
      return choice === 'download' || choice === 'upload' ? choice : 'cancel';
    } catch {
      return 'cancel';
    }
  }

  async function downloadData(token, remote) {
    const snapshot = await downloadJsonFile(token, remote.id);
    await runInternal(() => app.snapshots.importData(snapshot));
    await app.settings.setSyncMetadata({
      driveDataFileId: remote.id,
      driveModifiedTime: remote.modifiedTime ?? null,
    });
    state.revision += 1;
    return { action: 'downloaded' };
  }

  async function uploadData(token, remote) {
    const payload = await app.snapshots.exportData();
    const updated = await updateJsonFile(token, remote.id, payload);
    await app.settings.setSyncMetadata({
      driveDataFileId: updated?.id ?? remote.id,
      driveModifiedTime: updated?.modifiedTime ?? new Date().toISOString(),
    });
    return { action: 'uploaded' };
  }

  async function syncDataFile({ token, settings, pending }) {
    const remote = await findFile(token, DRIVE_DATA_FILE_NAME);

    if (!remote) {
      const payload = await app.snapshots.exportData();
      const created = await createJsonFile(token, DRIVE_DATA_FILE_NAME, payload);
      await app.settings.setSyncMetadata({
        driveDataFileId: created?.id ?? null,
        driveModifiedTime: created?.modifiedTime ?? new Date().toISOString(),
      });
      return { action: 'created' };
    }

    const driveNewer = isDriveNewer(remote.modifiedTime, settings.driveModifiedTime);

    if (driveNewer && pending) {
      const choice = await resolveConflict('data');
      if (choice === 'cancel') {
        return { action: 'cancelled', cancelled: true };
      }
      return choice === 'download'
        ? downloadData(token, remote)
        : uploadData(token, remote);
    }

    if (driveNewer) {
      return downloadData(token, remote);
    }

    if (pending) {
      return uploadData(token, remote);
    }

    if (settings.driveDataFileId !== remote.id) {
      await app.settings.setSyncMetadata({ driveDataFileId: remote.id });
    }

    return { action: 'unchanged' };
  }

  async function downloadSettings(token, remote) {
    const snapshot = await downloadJsonFile(token, remote.id);
    const normalized = app.snapshots.validateSettingsSnapshot(snapshot);

    await runInternal(() => app.settings.update({
      defaultCurrency: normalized.defaultCurrency,
    }));
    await app.settings.setSyncMetadata({
      driveSettingsFileId: remote.id,
      driveSettingsModifiedTime: remote.modifiedTime ?? null,
    });
    return { action: 'downloaded' };
  }

  async function uploadSettings(token, remote) {
    const snapshot = settingsPayload(await app.snapshots.exportSettings());
    const updated = await updateJsonFile(token, remote.id, snapshot);
    await app.settings.setSyncMetadata({
      driveSettingsFileId: updated?.id ?? remote.id,
      driveSettingsModifiedTime: updated?.modifiedTime ?? new Date().toISOString(),
    });
    return { action: 'uploaded' };
  }

  async function syncSettingsFile({ token, settings, pending }) {
    const remote = await findFile(token, DRIVE_SETTINGS_FILE_NAME);

    if (!remote) {
      const snapshot = settingsPayload(await app.snapshots.exportSettings());
      const created = await createJsonFile(token, DRIVE_SETTINGS_FILE_NAME, snapshot);
      await app.settings.setSyncMetadata({
        driveSettingsFileId: created?.id ?? null,
        driveSettingsModifiedTime: created?.modifiedTime ?? new Date().toISOString(),
      });
      return { action: 'created' };
    }

    const driveNewer = isDriveNewer(remote.modifiedTime, settings.driveSettingsModifiedTime);

    if (driveNewer && pending) {
      const choice = await resolveConflict('settings');
      if (choice === 'cancel') {
        return { action: 'cancelled', cancelled: true };
      }
      return choice === 'download'
        ? downloadSettings(token, remote)
        : uploadSettings(token, remote);
    }

    if (driveNewer) {
      return downloadSettings(token, remote);
    }

    if (pending) {
      return uploadSettings(token, remote);
    }

    if (settings.driveSettingsFileId !== remote.id) {
      await app.settings.setSyncMetadata({ driveSettingsFileId: remote.id });
    }

    return { action: 'unchanged' };
  }

  function countAction(counters, result) {
    if (result.action === 'downloaded') {
      counters.downloaded += 1;
    } else if (result.action === 'uploaded') {
      counters.uploaded += 1;
    } else if (result.action === 'created') {
      counters.created += 1;
    } else if (result.cancelled) {
      counters.cancelled = true;
    }
  }

  async function runSync({ manual = false, reason = 'manual' } = {}) {
    clearDebounce();

    const auth = googleAuth.getAuthState();
    applyAuth(auth);

    if (!state.configured) {
      emit();
      return { ok: false, reason: 'disabled' };
    }

    if (!navigator.onLine) {
      state.offline = true;
      state.error = 'Нет подключения к интернету. Данные сохранены локально.';
      state.errorKind = 'network';
      emit();
      return { ok: false, reason: 'offline', error: state.error };
    }

    state.offline = false;

    if (!state.signedIn) {
      emit();
      return { ok: false, reason: 'signed-out' };
    }

    const token = await googleAuth.ensureToken({ interactive: manual });
    if (!token) {
      state.error = 'Не удалось продлить сессию Google. Войдите снова.';
      state.errorKind = 'auth';
      emit();
      return { ok: false, reason: 'auth', error: state.error };
    }

    state.busy = true;
    state.error = null;
    state.errorKind = null;
    emit();

    const startCounter = changeCounter;
    const counters = { downloaded: 0, uploaded: 0, created: 0, cancelled: false };

    try {
      let settings = await app.settings.get();
      const pendingAtStart = settings.hasPendingChanges;
      state.pending = pendingAtStart;

      countAction(counters, await syncDataFile({
        token,
        settings,
        pending: pendingAtStart,
      }));

      if (!counters.cancelled) {
        settings = await app.settings.get();
        countAction(counters, await syncSettingsFile({
          token,
          settings,
          pending: pendingAtStart,
        }));
      }

      const now = new Date().toISOString();
      const changedDuringSync = changeCounter !== startCounter;
      const keepPending = counters.cancelled || changedDuringSync;

      await app.settings.setSyncMetadata({
        lastSyncTime: now,
        ...(keepPending ? {} : { hasPendingChanges: false }),
      });

      state.lastSyncTime = now;
      if (!keepPending) {
        state.pending = false;
      }

      if (changedDuringSync) {
        schedule(1200);
      }

      return {
        ok: !counters.cancelled,
        cancelled: counters.cancelled,
        downloaded: counters.downloaded,
        uploaded: counters.uploaded,
        created: counters.created,
        reason,
      };
    } catch (error) {
      if (isAuthError(error)) {
        googleAuth.invalidateSessionToken();
        state.error = 'Сессия Google истекла. Войдите снова.';
        state.errorKind = 'auth';
      } else if (isNetworkError(error)) {
        state.error = 'Ошибка сети. Данные сохранены локально.';
        state.errorKind = 'network';
      } else {
        state.error = error?.message || 'Не удалось синхронизировать данные.';
        state.errorKind = 'drive';
      }

      return { ok: false, reason: 'error', error: state.error };
    } finally {
      state.busy = false;
      emit();
    }
  }

  function syncNow(options = {}) {
    if (busyPromise) {
      return busyPromise;
    }

    busyPromise = runSync(options).finally(() => {
      busyPromise = null;
    });

    return busyPromise;
  }

  function handleOnline() {
    state.offline = false;
    if (state.errorKind === 'network') {
      state.error = null;
      state.errorKind = null;
    }
    emit();
    if (state.pending) {
      schedule(800);
    }
  }

  function handleOffline() {
    state.offline = true;
    emit();
  }

  async function init() {
    if (initialized) {
      return getState();
    }
    initialized = true;

    const auth = googleAuth.getAuthState();
    applyAuth(auth);
    await refreshLocalState();

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    authUnsubscribe = googleAuth.subscribe((next) => {
      const becameSignedIn = next.signedIn && !previousSignedIn;
      previousSignedIn = next.signedIn;
      applyAuth(next);
      emit();

      if (becameSignedIn && navigator.onLine) {
        schedule(600);
      }
    });
    previousSignedIn = auth.signedIn;

    emit();

    if (state.configured && state.signedIn && !state.offline) {
      startupTimer = window.setTimeout(() => {
        startupTimer = null;
        syncNow({ manual: false, reason: 'startup' }).catch(() => {});
      }, SYNC_STARTUP_DELAY_MS);
    }

    return getState();
  }

  function dispose() {
    clearDebounce();
    if (startupTimer !== null) {
      window.clearTimeout(startupTimer);
      startupTimer = null;
    }
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    authUnsubscribe?.();
    authUnsubscribe = null;
    listeners.clear();
  }

  function subscribe(listener) {
    listeners.add(listener);
    listener(getState());
    return () => listeners.delete(listener);
  }

  return {
    init,
    dispose,
    syncNow,
    markChanged,
    isInternal,
    subscribe,
    getState,
  };
}
