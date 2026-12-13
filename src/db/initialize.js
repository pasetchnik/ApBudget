import {
  DEFAULT_CURRENCY,
  DEFAULT_WALLET_ID,
  META_KEYS,
  SCHEMA_VERSION,
  SEED_USER_CATEGORIES,
  SETTINGS_KEY,
  STORES,
  SYSTEM_CATEGORY_DEFS,
} from './schema.js';
import { newId } from '../core/ids.js';

function createSettings() {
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

function createDefaultWallet(now) {
  return {
    id: DEFAULT_WALLET_ID,
    name: 'Кошелек',
    isDefault: true,
    currency: DEFAULT_CURRENCY,
    amount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

function createCategoryFromDefinition(definition, now, { id, isSystem }) {
  return {
    id: id ?? newId(),
    name: definition.name,
    parentId: null,
    level: 0,
    dir: definition.dir,
    color: definition.color,
    pic: definition.pic,
    lastWalletId: null,
    isSystem,
    createdAt: now,
    updatedAt: now,
  };
}

async function ensureSystemCategories(tx, now) {
  for (const definition of SYSTEM_CATEGORY_DEFS) {
    const existing = await tx.get(STORES.CATEGORIES, definition.id);
    if (!existing) {
      await tx.put(
        STORES.CATEGORIES,
        createCategoryFromDefinition(definition, now, {
          id: definition.id,
          isSystem: true,
        }),
      );
    }
  }
}

async function seedUserCategories(tx, now) {
  for (const definition of SEED_USER_CATEGORIES) {
    await tx.put(
      STORES.CATEGORIES,
      createCategoryFromDefinition(definition, now, { isSystem: false }),
    );
  }
}

/**
 * Идемпотентная инициализация. Создаёт настройки, стартовый кошелёк
 * и стартовые категории только при первом запуске.
 */
export async function initializeDatabase(database, { nowIso }) {
  const now = nowIso();

  return database.run(
    [STORES.META, STORES.SETTINGS, STORES.WALLETS, STORES.CATEGORIES],
    'readwrite',
    async (tx) => {
      const seedRecord = await tx.get(STORES.META, META_KEYS.SEED_VERSION);
      if (seedRecord && Number(seedRecord.value) >= SCHEMA_VERSION) {
        return { seeded: false };
      }

      const initializedAt = await tx.get(STORES.META, META_KEYS.INITIALIZED_AT);
      const settings = await tx.get(STORES.SETTINGS, SETTINGS_KEY);
      if (!settings) {
        await tx.put(STORES.SETTINGS, createSettings(), SETTINGS_KEY);
      }

      const walletCount = await tx.count(STORES.WALLETS);
      if (walletCount === 0) {
        await tx.put(STORES.WALLETS, createDefaultWallet(now));
      }

      const categoryCount = await tx.count(STORES.CATEGORIES);
      if (categoryCount === 0) {
        for (const definition of SYSTEM_CATEGORY_DEFS) {
          await tx.put(
            STORES.CATEGORIES,
            createCategoryFromDefinition(definition, now, {
              id: definition.id,
              isSystem: true,
            }),
          );
        }
        await seedUserCategories(tx, now);
      } else {
        await ensureSystemCategories(tx, now);
      }

      await tx.put(STORES.META, {
        key: META_KEYS.SCHEMA_VERSION,
        value: SCHEMA_VERSION,
      });
      await tx.put(STORES.META, {
        key: META_KEYS.SEED_VERSION,
        value: SCHEMA_VERSION,
      });
      await tx.put(STORES.META, {
        key: META_KEYS.INITIALIZED_AT,
        value: initializedAt?.value ?? now,
      });

      return {
        seeded: true,
        walletCount: Math.max(walletCount, 1),
        categoryCount: categoryCount === 0
          ? SYSTEM_CATEGORY_DEFS.length + SEED_USER_CATEGORIES.length
          : categoryCount,
      };
    },
  );
}
