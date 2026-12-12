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
import { assertCreateShape } from '../core/validation.js';

function defaultSettings() {
  return {
    defaultCurrency: DEFAULT_CURRENCY,
    lastSyncTime: null,
    driveModifiedTime: null,
  };
}

export function createSettingsRepository(database) {
  return {
    async get() {
      return database.run([STORES.SETTINGS], 'readonly', async (tx) => {
        const settings = await tx.get(STORES.SETTINGS, SETTINGS_KEY);
        return settings ?? defaultSettings();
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
      assertCreateShape(
        patch,
        ['lastSyncTime', 'driveModifiedTime'],
        { entityName: 'метаданных синхронизации' },
      );

      if (patch.lastSyncTime === undefined && patch.driveModifiedTime === undefined) {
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

        const updated = { ...current };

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

        await tx.put(STORES.SETTINGS, updated, SETTINGS_KEY);
        return updated;
      });
    },
  };
}
