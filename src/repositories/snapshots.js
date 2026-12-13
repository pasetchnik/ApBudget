import {
  APP_NAME,
  DEFAULT_CURRENCY,
  SCHEMA_VERSION,
  SETTINGS_KEY,
  STORES,
} from '../db/schema.js';
import {
  normalizeDataSnapshot,
  normalizeFullBackup,
  normalizeSettingsSnapshot,
} from './snapshot-validation.js';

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

function sortWallets(wallets) {
  return [...wallets].sort((left, right) => (
    left.createdAt.localeCompare(right.createdAt)
    || left.id.localeCompare(right.id)
  ));
}

function sortCategories(categories) {
  return [...categories].sort((left, right) => (
    left.level - right.level
    || left.createdAt.localeCompare(right.createdAt)
    || left.id.localeCompare(right.id)
  ));
}

function sortOperations(operations) {
  return [...operations].sort((left, right) => (
    left.datetime.localeCompare(right.datetime)
    || left.id.localeCompare(right.id)
  ));
}

async function readData(tx) {
  const [wallets, categories, operations] = await Promise.all([
    tx.getAll(STORES.WALLETS),
    tx.getAll(STORES.CATEGORIES),
    tx.getAll(STORES.OPERATIONS),
  ]);

  return {
    wallets: sortWallets(wallets),
    categories: sortCategories(categories),
    operations: sortOperations(operations),
  };
}

async function writeData(tx, data) {
  await tx.clear(STORES.OPERATIONS);
  await tx.clear(STORES.CATEGORIES);
  await tx.clear(STORES.WALLETS);

  for (const wallet of data.wallets) {
    await tx.put(STORES.WALLETS, wallet);
  }
  for (const category of data.categories) {
    await tx.put(STORES.CATEGORIES, category);
  }
  for (const operation of data.operations) {
    await tx.put(STORES.OPERATIONS, operation);
  }
}

function summarize(data) {
  return {
    wallets: data.wallets.length,
    categories: data.categories.length,
    operations: data.operations.length,
    adjustedBalances: data.adjustedBalances ?? 0,
  };
}

export function createSnapshotRepository(database, { nowIso }) {
  return {
    async exportData() {
      return database.run(
        [STORES.WALLETS, STORES.CATEGORIES, STORES.OPERATIONS],
        'readonly',
        async (tx) => {
          const data = await readData(tx);
          return {
            schemaVersion: SCHEMA_VERSION,
            app: APP_NAME,
            exportedAt: nowIso(),
            ...data,
          };
        },
      );
    },

    async exportSettings() {
      return database.run([STORES.SETTINGS], 'readonly', async (tx) => {
        const settings = await tx.get(STORES.SETTINGS, SETTINGS_KEY);
        return {
          schemaVersion: SCHEMA_VERSION,
          app: APP_NAME,
          exportedAt: nowIso(),
          settings: settings ?? defaultSettings(),
        };
      });
    },

    async exportFullBackup() {
      return database.run(
        [STORES.SETTINGS, STORES.WALLETS, STORES.CATEGORIES, STORES.OPERATIONS],
        'readonly',
        async (tx) => {
          const [settings, data] = await Promise.all([
            tx.get(STORES.SETTINGS, SETTINGS_KEY),
            readData(tx),
          ]);

          return {
            schemaVersion: SCHEMA_VERSION,
            app: APP_NAME,
            exportedAt: nowIso(),
            settings: settings ?? defaultSettings(),
            ...data,
          };
        },
      );
    },

    validateDataSnapshot(snapshot) {
      return normalizeDataSnapshot(snapshot, { nowIso });
    },

    validateSettingsSnapshot(snapshot) {
      return normalizeSettingsSnapshot(snapshot);
    },

    validateFullBackup(snapshot) {
      return normalizeFullBackup(snapshot, { nowIso });
    },

    async importData(snapshot) {
      const data = normalizeDataSnapshot(snapshot, { nowIso });

      return database.run(
        [STORES.WALLETS, STORES.CATEGORIES, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          await writeData(tx, data);
          return { imported: summarize(data) };
        },
      );
    },

    async importSettings(snapshot) {
      const settings = normalizeSettingsSnapshot(snapshot);

      return database.run([STORES.SETTINGS], 'readwrite', async (tx) => {
        await tx.put(STORES.SETTINGS, settings, SETTINGS_KEY);
        return { settings };
      });
    },

    async importFullBackup(snapshot) {
      const { data, settings } = normalizeFullBackup(snapshot, { nowIso });

      return database.run(
        [STORES.SETTINGS, STORES.WALLETS, STORES.CATEGORIES, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          await tx.put(STORES.SETTINGS, settings, SETTINGS_KEY);
          await writeData(tx, data);
          return {
            imported: summarize(data),
            settings,
          };
        },
      );
    },
  };
}
