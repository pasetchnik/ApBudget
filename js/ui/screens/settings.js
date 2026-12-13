import { elementFromHtml, html, raw } from '../dom.js';
import { BACK_BUTTON, icons } from '../icons.js';
import { showToast } from '../toast.js';
import { confirmSheet } from '../sheet.js';
import { COMMON_CURRENCIES } from '../../../src/db/schema.js';
import { getCurrencySymbol } from '../../../src/core/money.js';
import { formatOperationDate } from '../format.js';
import {
  getClientId,
  preloadGoogleIdentity,
  setClientId,
  signIn,
  signOut,
} from '../../services/googleAuth.js';

const SYNC_METADATA_FIELDS = [
  'lastSyncTime',
  'driveModifiedTime',
  'driveSettingsModifiedTime',
  'hasPendingChanges',
  'driveDataFileId',
  'driveSettingsFileId',
];

function currencyOptions(current) {
  const codes = [...new Set([...COMMON_CURRENCIES, current].filter(Boolean))];

  return codes.map((code) => {
    const symbol = getCurrencySymbol(code);
    const label = symbol && symbol !== code ? `${code} · ${symbol}` : code;
    return html`
      <option value="${code}"${code === current ? raw(' selected') : ''}>${label}</option>
    `;
  }).join('');
}

function userSettings(settings) {
  const copy = { ...(settings ?? {}) };
  for (const field of SYNC_METADATA_FIELDS) {
    delete copy[field];
  }
  return copy;
}

function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'Л';
}

function renderAvatar(node, profile) {
  node.replaceChildren();

  if (!profile?.picture) {
    node.textContent = profile ? initials(profile.name) : 'Л';
    return;
  }

  const image = document.createElement('img');
  image.src = profile.picture;
  image.alt = '';
  image.loading = 'lazy';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => {
    node.replaceChildren(document.createTextNode(initials(profile.name)));
  });
  node.append(image);
}

async function hasLocalUserData(app) {
  try {
    const [wallets, operations] = await Promise.all([
      app.wallets.list(),
      app.operations.list(),
    ]);
    return operations.length > 0 || wallets.length > 1;
  } catch {
    return true;
  }
}

function downloadJson(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default {
  async render({ app, navigate, back }) {
    const settings = await app.settings.get();
    const authState = app.sync?.getState();
    let currentCurrency = settings.defaultCurrency;
    let destroyed = false;
    let lastSyncTime = authState?.lastSyncTime ?? settings.lastSyncTime;

    // Скрипт Google Identity загружаем заранее, чтобы вход не терял жест.
    preloadGoogleIdentity();

    const element = elementFromHtml(html`
      <div class="screen">
        <header class="topbar topbar--bordered">
          ${raw(BACK_BUTTON)}
          <div class="topbar__title">Настройки</div>
          <span></span>
        </header>

        <main class="screen__body">
          <section class="card profile">
            <span class="profile__avatar" data-ref="avatar" aria-hidden="true">Л</span>
            <div class="profile__main">
              <span class="profile__name" data-ref="profile-name">Локальный режим</span>
              <span class="profile__status" data-ref="profile-status">Данные хранятся на этом устройстве.</span>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group__title">Google Диск</h2>
            <div class="card settings-card">
              <div class="settings-row settings-row--stack">
                <label class="settings-row__label" for="google-client-id">Google Client ID</label>
                <div class="field__row">
                  <input
                    id="google-client-id"
                    class="input"
                    type="text"
                    inputmode="url"
                    autocomplete="off"
                    spellcheck="false"
                    placeholder="1234567890-abc.apps.googleusercontent.com"
                    value="${getClientId()}"
                    data-field="client-id"
                  >
                  <button type="button" class="button button--ghost" data-action="save-client-id">Сохранить</button>
                </div>
                <p class="field__hint">Хранится только на этом устройстве. Без Client ID приложение работает локально.</p>
              </div>

              <div class="settings-row">
                <span class="settings-row__label">Статус</span>
                <span class="settings-row__value" data-ref="drive-status">Локальный режим</span>
              </div>
              <div class="settings-row">
                <span class="settings-row__label">Последняя синхронизация</span>
                <span class="settings-row__value" data-ref="last-sync">—</span>
              </div>

              <div class="settings-actions">
                <button type="button" class="button button--primary button--wide" data-action="google-sign-in">Войти через Google</button>
                <button type="button" class="button button--ghost button--wide" data-action="sync-now">Синхронизировать сейчас</button>
                <p class="settings-note" data-ref="drive-hint" hidden></p>
              </div>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group__title">Резервная копия</h2>
            <div class="card settings-card">
              <div class="settings-actions">
                <button type="button" class="button button--ghost button--wide" data-action="export-backup">
                  Экспорт в JSON-файл
                </button>
                <button type="button" class="button button--ghost button--wide" data-action="import-backup">
                  Импорт из JSON-файла
                </button>
                <p class="settings-note">
                  Файл содержит кошельки, категории, операции и настройки. Импорт заменяет текущие данные на этом устройстве.
                </p>
              </div>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group__title">Основное</h2>
            <div class="card settings-card">
              <div class="settings-row">
                <label class="settings-row__label" for="default-currency">Валюта по умолчанию</label>
                <select id="default-currency" data-field="currency">
                  ${raw(currencyOptions(currentCurrency))}
                </select>
              </div>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group__title">Справочники</h2>
            <div class="card settings-card">
              <button type="button" class="row-link" data-nav="categories">
                <span class="row-link__icon">${raw(icons.categories)}</span>
                <span class="row-link__main">
                  <span class="row-link__title">Справочник категорий</span>
                  <span class="row-link__sub">Расходы и доходы, дерево до трёх уровней</span>
                </span>
                ${raw(icons.chevronRight)}
              </button>
              <button type="button" class="row-link" data-nav="wallets">
                <span class="row-link__icon">${raw(icons.wallet)}</span>
                <span class="row-link__main">
                  <span class="row-link__title">Справочник кошельков</span>
                  <span class="row-link__sub">Балансы, валюты и переводы</span>
                </span>
                ${raw(icons.chevronRight)}
              </button>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group__title">О приложении</h2>
            <div class="card settings-card">
              <div class="settings-row">
                <span class="settings-row__label">Этап</span>
                <span class="settings-row__value">4 · Google Диск и PWA</span>
              </div>
              <div class="settings-row">
                <span class="settings-row__label">Хранилище</span>
                <span class="settings-row__value">IndexedDB + Google Drive</span>
              </div>
            </div>
          </section>
        </main>

        <input type="file" accept=".json,application/json" data-ref="backup-input" hidden>
      </div>
    `);

    const refs = {
      avatar: element.querySelector('[data-ref="avatar"]'),
      profileName: element.querySelector('[data-ref="profile-name"]'),
      profileStatus: element.querySelector('[data-ref="profile-status"]'),
      driveStatus: element.querySelector('[data-ref="drive-status"]'),
      lastSync: element.querySelector('[data-ref="last-sync"]'),
      driveHint: element.querySelector('[data-ref="drive-hint"]'),
      clientId: element.querySelector('[data-field="client-id"]'),
      currency: element.querySelector('[data-field="currency"]'),
      signButton: element.querySelector('[data-action="google-sign-in"]'),
      syncButton: element.querySelector('[data-action="sync-now"]'),
      backupInput: element.querySelector('[data-ref="backup-input"]'),
    };

    function applySyncState(state) {
      if (!state || destroyed) {
        return;
      }

      refs.driveStatus.textContent = state.label;
      refs.lastSync.textContent = state.lastSyncTime
        ? formatOperationDate(state.lastSyncTime)
        : '—';

      refs.driveHint.textContent = state.hint;
      refs.driveHint.hidden = !['disabled', 'offline', 'signed-out', 'error', 'pending']
        .includes(state.status);

      refs.profileName.textContent = state.profile?.name ?? 'Локальный режим';
      refs.profileStatus.textContent = state.profile
        ? (state.profile.email || 'Google аккаунт')
        : 'Данные хранятся на этом устройстве.';
      renderAvatar(refs.avatar, state.profile);

      refs.signButton.disabled = state.signingIn || !state.configured;
      refs.signButton.dataset.action = state.signedIn ? 'google-sign-out' : 'google-sign-in';
      refs.signButton.className = `button button--wide ${state.signedIn ? 'button--ghost' : 'button--primary'}`;
      refs.signButton.textContent = state.signingIn
        ? 'Вход…'
        : state.signedIn
          ? 'Выйти из Google'
          : 'Войти через Google';

      refs.syncButton.disabled = !state.configured
        || !state.signedIn
        || state.offline
        || state.busy
        || state.signingIn;
      refs.syncButton.textContent = state.busy
        ? 'Синхронизация…'
        : 'Синхронизировать сейчас';

      if (state.lastSyncTime !== lastSyncTime) {
        lastSyncTime = state.lastSyncTime;
        refreshCurrency();
      }
    }

    async function refreshCurrency() {
      try {
        const next = await app.settings.get();
        if (destroyed) {
          return;
        }
        currentCurrency = next.defaultCurrency;
        refs.currency.value = next.defaultCurrency;
      } catch {
        /* Валюта обновится при следующем открытии экрана. */
      }
    }

    const unsubscribe = app.sync
      ? app.sync.subscribe(applySyncState)
      : () => {};

    async function saveClientId() {
      const value = refs.clientId.value.trim();

      if (value && !value.endsWith('apps.googleusercontent.com')) {
        showToast('Client ID обычно заканчивается на .apps.googleusercontent.com', {
          type: 'error',
          duration: 3600,
        });
        return;
      }

      const wasConfigured = Boolean(getClientId());
      setClientId(value);
      refs.clientId.value = value;

      if (value) {
        preloadGoogleIdentity();
      }

      // Данные, созданные до включения Диска, нельзя терять молча: если на
      // устройстве уже есть операции или дополнительные кошельки, помечаем их
      // как ожидающие, чтобы при первом входе спросить о конфликте. Чистый
      // стартовый набор новых устройств загрузит файлы с Диска без вопроса.
      if (value && !wasConfigured && await hasLocalUserData(app)) {
        app.sync?.markChanged();
      }

      showToast(
        value ? 'Google Client ID сохранён.' : 'Google Client ID удалён. Приложение работает локально.',
        { type: 'success' },
      );
    }

    async function startSignIn() {
      const result = await signIn();

      if (!result.ok) {
        showToast(result.message ?? 'Не удалось войти через Google.', { type: 'error' });
        return;
      }

      const syncResult = await app.sync?.syncNow({ manual: true, reason: 'sign-in' });

      if (syncResult?.ok) {
        showToast(
          syncResult.downloaded > 0
            ? 'Вход выполнен. Данные загружены с Google Диска.'
            : 'Вход выполнен. Данные синхронизированы.',
          { type: 'success' },
        );
      } else if (syncResult?.cancelled) {
        showToast('Вход выполнен. Синхронизация отложена.');
      } else if (syncResult) {
        showToast(
          syncResult.error ?? 'Вход выполнен, но синхронизировать данные не удалось.',
          { type: 'error' },
        );
      } else {
        showToast(`Вход выполнен: ${result.profile?.name ?? 'Google аккаунт'}.`, { type: 'success' });
      }
    }

    async function stopSignOut() {
      await signOut();
      showToast('Вы вышли из Google. Данные остались на этом устройстве.');
    }

    async function syncNow() {
      const service = app.sync;

      if (!service || !service.getState().configured) {
        showToast('Сначала укажите Google Client ID.', { type: 'error' });
        refs.clientId.focus();
        return;
      }

      const state = service.getState();
      if (!state.signedIn) {
        showToast('Сначала войдите через Google.', { type: 'error' });
        return;
      }

      if (state.offline) {
        showToast('Нет подключения к интернету. Данные сохранены локально.', { type: 'error' });
        return;
      }

      const result = await service.syncNow({ manual: true, reason: 'manual' });

      if (result.ok) {
        showToast(
          result.downloaded > 0
            ? 'Данные загружены с Google Диска.'
            : 'Синхронизировано с Google Диском.',
          { type: 'success' },
        );
      } else if (result.cancelled) {
        showToast('Синхронизация отменена. Локальные изменения сохранены.');
      } else if (result.reason === 'auth') {
        showToast('Сессия Google истекла. Войдите снова.', { type: 'error' });
      } else if (result.reason === 'offline') {
        showToast('Нет подключения к интернету. Данные сохранены локально.', { type: 'error' });
      } else {
        showToast(result.error ?? 'Не удалось синхронизировать данные.', { type: 'error' });
      }
    }

    async function exportBackup() {
      try {
        const backup = await app.snapshots.exportFullBackup();
        const payload = {
          ...backup,
          settings: userSettings(backup.settings),
        };
        const stamp = new Date().toISOString().slice(0, 10);
        downloadJson(payload, `apbudget-backup-${stamp}.json`);
        showToast('Резервная копия сохранена.', { type: 'success' });
      } catch (error) {
        showToast(error?.message ?? 'Не удалось создать резервную копию.', { type: 'error' });
      }
    }

    async function importBackup(file) {
      let parsed;

      try {
        parsed = JSON.parse(await file.text());
      } catch {
        showToast('Файл не является корректным JSON.', { type: 'error' });
        return;
      }

      try {
        app.snapshots.validateFullBackup(parsed);
      } catch (error) {
        showToast(
          error?.message ?? 'Файл не похож на резервную копию ApBudget.',
          { type: 'error', duration: 4200 },
        );
        return;
      }

      const confirmed = await confirmSheet({
        title: 'Импорт резервной копии',
        message: 'Текущие кошельки, категории, операции и настройки будут заменены данными из файла. Продолжить?',
        confirmLabel: 'Импортировать',
        danger: true,
      });

      if (!confirmed) {
        return;
      }

      try {
        const before = await app.settings.get();
        const metadata = {
          lastSyncTime: before.lastSyncTime,
          driveModifiedTime: before.driveModifiedTime,
          driveSettingsModifiedTime: before.driveSettingsModifiedTime,
          driveDataFileId: before.driveDataFileId,
          driveSettingsFileId: before.driveSettingsFileId,
        };

        await app.snapshots.importFullBackup(parsed);
        await app.settings.setSyncMetadata(metadata);
        app.sync?.markChanged();

        showToast('Данные импортированы.', { type: 'success' });
        navigate('settings', {}, { replace: true });
      } catch (error) {
        showToast(error?.message ?? 'Не удалось импортировать данные.', { type: 'error' });
      }
    }

    refs.currency.addEventListener('change', async () => {
      const nextCurrency = refs.currency.value;

      try {
        await app.settings.update({ defaultCurrency: nextCurrency });
        currentCurrency = nextCurrency;
        showToast('Валюта по умолчанию сохранена.', { type: 'success' });
      } catch (error) {
        refs.currency.value = currentCurrency;
        showToast(error?.message ?? 'Не удалось сохранить валюту.', { type: 'error' });
      }
    });

    refs.backupInput.addEventListener('change', async () => {
      const file = refs.backupInput.files?.[0];
      refs.backupInput.value = '';

      if (file) {
        await importBackup(file);
      }
    });

    element.addEventListener('click', async (event) => {
      const nav = event.target.closest('[data-nav]');
      if (nav) {
        navigate(nav.dataset.nav);
        return;
      }

      const actionTarget = event.target.closest('[data-action]');
      if (!actionTarget) {
        return;
      }

      switch (actionTarget.dataset.action) {
        case 'back':
          back();
          break;
        case 'save-client-id':
          await saveClientId();
          break;
        case 'google-sign-in':
          await startSignIn();
          break;
        case 'google-sign-out':
          await stopSignOut();
          break;
        case 'sync-now':
          await syncNow();
          break;
        case 'export-backup':
          await exportBackup();
          break;
        case 'import-backup':
          refs.backupInput.click();
          break;
        default:
          break;
      }
    });

    return {
      element,
      title: 'Настройки',
      destroy() {
        destroyed = true;
        unsubscribe();
      },
    };
  },
};
