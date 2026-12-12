import { DB_NAME } from './db/schema.js';
import { openDatabase } from './db/db.js';
import { initializeDatabase } from './db/initialize.js';
import { normalizeDatetime } from './core/datetime.js';
import { createSettingsRepository } from './repositories/settings.js';
import { createWalletsRepository } from './repositories/wallets.js';
import { createCategoriesRepository } from './repositories/categories.js';
import { createOperationsRepository } from './repositories/operations.js';
import { createTransfersRepository } from './repositories/transfers.js';
import { createSnapshotRepository } from './repositories/snapshots.js';

/**
 * Создаёт экземпляр приложения поверх указанной IndexedDB.
 * Для тестов достаточно передать dbName: TEST_DB_NAME.
 */
export async function createBudgetApp({
  dbName = DB_NAME,
  clock = () => new Date(),
} = {}) {
  const database = await openDatabase(dbName);

  const nowIso = () => normalizeDatetime(clock(), { field: 'clock' });

  try {
    await initializeDatabase(database, { nowIso });
  } catch (error) {
    database.close();
    throw error;
  }

  return {
    db: database,
    settings: createSettingsRepository(database),
    wallets: createWalletsRepository(database, { nowIso }),
    categories: createCategoriesRepository(database, { nowIso }),
    operations: createOperationsRepository(database, { nowIso }),
    transfers: createTransfersRepository(database, { nowIso }),
    snapshots: createSnapshotRepository(database, { nowIso }),
    close() {
      database.close();
    },
  };
}
