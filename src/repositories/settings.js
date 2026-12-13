import {
  DEFAULT_CURRENCY,
  SETTINGS_KEY,
  STORES,
} from '../db/schema.js';
import {
  ERROR_CODES,
  NotFoundError,
  ValidationError,
} from '../core/errors.js';
import { normalizeCurrency } from '../core/money.js';
import { normalizeDatetime } from '../core/datetime.js';
import {
  assertCreateShape,
  normalizeBoolean,
} from '../core/validation.js';

const SYNC_METADATA_KEYS = [
  'lastSyncTime',
  'driveModifiedTime',
  'driveSettingsModifiedTime',
  'hasPendingChanges',
  'driveDataFileId',
  'driveSettingsFileId',
];

function defaultSettings() {
  return {
    defaultCurrency: DEFAULT_CURRENCY,
    lastSyncTime: null,
    driveModifiedTime: null,
    driveSettingsModifiedTime: null,
    hasPendingChanges: false,
    driveDataFileId: null,
    driveSettingsFileId: null,
  };
}

function normalizeDriveFileId(value, field) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== 'string') {
    throw new ValidationError(
      ERROR_CODES.VALIDATION_ERROR,
      'Идентификатор файла Google Диска должен быть строкой.',
      { field },
    );
  }

  const id = value.trim();
  if (id.length === 0 || id.length > 256) {
    throw new ValidationError(
      ERROR_CODES.VALIDATION_ERROR,
      'Некорректный идентификатор файла Google Диска.',
      { field },
    );
  }

  return id;
}

function normalizeSettings(raw) {
  return {
    ...defaultSettings(),
    ...raw,
    hasPendingChanges: raw.hasPendingChanges === true,
    driveDataFileId: raw.driveDataFileId ?? null,
    driveSettingsFileId: raw.driveSettingsFileId ?? null,
    driveSettingsModifiedTime: raw.driveSettingsModifiedTime ?? null,
  };
}

export function createSettingsRepository(database) {
  return {
    async get() {
      return database.run([STORES.SETTINGS], 'readonly', async (tx) => {
        const settings = await tx.get(STORES.SETTINGS, SETTINGS_KEY);
        return settings ? normalizeSettings(settings) : defaultSettings();
      });
    },

    async update(patch) {
      assertCreateShape(patch, ['defaultCurrency'], { entityName: 'настроек' });

      if (patch.defaultCurrency === undefined) {
        return this.get();
      }

      const defaultCurrency = normalizeCurrency(patch.defaultCurrency, {
        field: 'defaultCurrency',
      });

      return database.run([STORES.SETTINGS], 'readwrite', async (tx) => {
        const current = await tx.get(STORES.SETTINGS, SETTINGS_KEY);
        if (!current) {
          throw new NotFoundError(
            ERROR_CODES.SETTINGS_INVALID,
            'Настройки не найдены. Переинициализируйте базу данных.',
          );
        }

        const updated = {
          ...current,
          defaultCurrency,
        };
        await tx.put(STORES.SETTINGS, updated, SETTINGS_KEY);
        return updated;
      });
    },

    async setSyncMetadata(patch) {
      assertCreateShape(patch, SYNC_METADATA_KEYS, {
        entityName: 'метаданных синхронизации',
      });

      const definedKeys = Object.keys(patch).filter((key) => patch[key] !== undefined);
      if (definedKeys.length === 0) {
        return this.get();
      }

      return database.run([STORES.SETTINGS], 'readwrite', async (tx) => {
        const current = await tx.get(STORES.SETTINGS, SETTINGS_KEY);
        if (!current) {
          throw new NotFoundError(
            ERROR_CODES.SETTINGS_INVALID,
            'Настройки не найдены. Переинициализируйте базу данных.',
          );
        }

        const updated = normalizeSettings(current);

        if (patch.lastSyncTime !== undefined) {
          updated.lastSyncTime = patch.lastSyncTime === null
            ? null
            : normalizeDatetime(patch.lastSyncTime, { field: 'lastSyncTime' });
        }

        if (patch.driveModifiedTime !== undefined) {
          updated.driveModifiedTime = patch.driveModifiedTime === null
            ? null
            : normalizeDatetime(patch.driveModifiedTime, { field: 'driveModifiedTime' });
        }

        if (patch.driveSettingsModifiedTime !== undefined) {
          updated.driveSettingsModifiedTime = patch.driveSettingsModifiedTime === null
            ? null
            : normalizeDatetime(patch.driveSettingsModifiedTime, {
              field: 'driveSettingsModifiedTime',
            });
        }

        if (patch.hasPendingChanges !== undefined) {
          updated.hasPendingChanges = normalizeBoolean(patch.hasPendingChanges, {
            field: 'hasPendingChanges',
            label: 'hasPendingChanges',
          });
        }

        if (patch.driveDataFileId !== undefined) {
          updated.driveDataFileId = normalizeDriveFileId(
            patch.driveDataFileId,
            'driveDataFileId',
          );
        }

        if (patch.driveSettingsFileId !== undefined) {
          updated.driveSettingsFileId = normalizeDriveFileId(
            patch.driveSettingsFileId,
            'driveSettingsFileId',
          );
        }

        await tx.put(STORES.SETTINGS, updated, SETTINGS_KEY);
        return updated;
      });
    },
  };
}
