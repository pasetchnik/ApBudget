/**
 * Конфигурация интеграции с Google Drive.
 *
 * GOOGLE_CLIENT_ID можно оставить пустым и указать позже прямо в приложении:
 * «Настройки» → «Google Drive» → поле Client ID. Значение из поля сохраняется
 * в localStorage и имеет приоритет над константой ниже.
 *
 * Где взять Client ID:
 * 1. https://console.cloud.google.com/ → создайте проект.
 * 2. APIs & Services → Library → включите Google Drive API.
 * 3. APIs & Services → OAuth consent screen → External → добавьте себя
 *    в Test users (или опубликуйте приложение).
 * 4. APIs & Services → Credentials → Create credentials → OAuth client ID →
 *    тип «Web application».
 * 5. Authorized JavaScript origins: http://localhost:8080, адрес GitHub Pages
 *    и/или Cloudflare Pages. Redirect URI не нужен (Token Client).
 * 6. Скопируйте Client ID вида 1234567890-abc123.apps.googleusercontent.com.
 */
export const GOOGLE_CLIENT_ID = '';

/** Доступ только к файлам, которые создало само приложение. */
export const GOOGLE_OAUTH_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export const GOOGLE_CLIENT_ID_STORAGE_KEY = 'ap_budget_google_client_id';

export const DRIVE_DATA_FILE_NAME = 'ap_budget_data.json';
export const DRIVE_SETTINGS_FILE_NAME = 'ap_budget_settings.json';

/** Задержка фоновой отправки после локальных изменений. */
export const SYNC_DEBOUNCE_MS = 4000;

/** Автоматическая синхронизация при открытии приложения. */
export const SYNC_STARTUP_DELAY_MS = 1200;
