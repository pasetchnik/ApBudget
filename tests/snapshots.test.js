import {
  assertDeepEqual,
  assertEqual,
  assertRejects,
  test,
} from './harness.js';
import {
  APP_NAME,
  ERROR_CODES,
  SYSTEM_CATEGORY_IDS,
} from '../src/index.js';
import { withApp } from './helpers.js';

test('Настройки: валюта и метаданные синхронизации', async () => {
  await withApp(async (app) => {
    await app.settings.update({ defaultCurrency: 'usd' });
    assertEqual((await app.settings.get()).defaultCurrency, 'USD');

    const synced = await app.settings.setSyncMetadata({
      lastSyncTime: '2026-05-01T10:00:00+03:00',
      driveModifiedTime: '2026-05-02T10:00:00Z',
      driveSettingsModifiedTime: '2026-05-02T11:00:00Z',
      hasPendingChanges: true,
      driveDataFileId: 'data-file-id',
      driveSettingsFileId: 'settings-file-id',
    });
    assertEqual(synced.lastSyncTime, '2026-05-01T07:00:00.000Z');
    assertEqual(synced.driveModifiedTime, '2026-05-02T10:00:00.000Z');
    assertEqual(synced.driveSettingsModifiedTime, '2026-05-02T11:00:00.000Z');
    assertEqual(synced.hasPendingChanges, true);
    assertEqual(synced.driveDataFileId, 'data-file-id');
    assertEqual(synced.driveSettingsFileId, 'settings-file-id');

    const cleared = await app.settings.setSyncMetadata({
      lastSyncTime: null,
      hasPendingChanges: false,
      driveDataFileId: null,
    });
    assertEqual(cleared.lastSyncTime, null);
    assertEqual(cleared.driveModifiedTime, '2026-05-02T10:00:00.000Z');
    assertEqual(cleared.hasPendingChanges, false);
    assertEqual(cleared.driveDataFileId, null);
    assertEqual(cleared.driveSettingsFileId, 'settings-file-id');

    await assertRejects(
      () => app.settings.setSyncMetadata({ hasPendingChanges: 'yes' }),
      ERROR_CODES.INVALID_BOOLEAN,
    );
    await assertRejects(
      () => app.settings.setSyncMetadata({ driveDataFileId: 42 }),
      ERROR_CODES.VALIDATION_ERROR,
    );

    await assertRejects(
      () => app.settings.update({ lastSyncTime: '2026-01-01T00:00:00Z' }),
      ERROR_CODES.UNKNOWN_FIELD,
    );
    await assertRejects(
      () => app.settings.update({ defaultCurrency: 'R' }),
      ERROR_CODES.INVALID_CURRENCY,
    );
    await assertRejects(
      () => app.settings.setSyncMetadata({ lastSyncTime: 'not-a-date' }),
      ERROR_CODES.INVALID_DATETIME,
    );
  });
});

test('Снимки: экспорт, импорт и строгая валидация', async () => {
  await withApp(async (app) => {
    await app.settings.update({ defaultCurrency: 'USD' });

    const settingsSnapshot = await app.snapshots.exportSettings();
    assertEqual(settingsSnapshot.app, APP_NAME);
    assertEqual(settingsSnapshot.settings.defaultCurrency, 'USD');

    await app.settings.update({ defaultCurrency: 'EUR' });
    await app.snapshots.importSettings(settingsSnapshot);
    assertEqual((await app.settings.get()).defaultCurrency, 'USD');

    await assertRejects(
      () => app.snapshots.importSettings({
        ...settingsSnapshot,
        schemaVersion: 99,
      }),
      ERROR_CODES.SNAPSHOT_VERSION_UNSUPPORTED,
    );
    await assertRejects(
      () => app.snapshots.importSettings({
        ...settingsSnapshot,
        app: 'Other',
      }),
      ERROR_CODES.SNAPSHOT_APP_MISMATCH,
    );
    await assertRejects(
      () => app.snapshots.importSettings({
        ...settingsSnapshot,
        settings: { ...settingsSnapshot.settings, defaultCurrency: 'R' },
      }),
      ERROR_CODES.INVALID_CURRENCY,
    );
    assertEqual((await app.settings.get()).defaultCurrency, 'USD');

    const data = await app.snapshots.exportData();
    const normalized = app.snapshots.validateDataSnapshot(data);
    assertEqual(normalized.wallets.length, 1);
    assertEqual(normalized.categories.length, 9);
    assertEqual(normalized.operations.length, 0);

    const duplicate = structuredClone(data);
    duplicate.wallets.push({ ...duplicate.wallets[0] });
    await assertRejects(
      () => app.snapshots.importData(duplicate),
      ERROR_CODES.SNAPSHOT_DUPLICATE_ID,
    );

    const noDefaults = structuredClone(data);
    noDefaults.wallets[0].isDefault = false;
    await assertRejects(
      () => app.snapshots.importData(noDefaults),
      ERROR_CODES.SNAPSHOT_DEFAULT_WALLET,
    );

    const badReference = structuredClone(data);
    badReference.categories.push({
      ...badReference.categories[0],
      id: 'user-category-1',
      name: 'Своя',
      isSystem: false,
    });
    badReference.operations.push({
      id: 'operation-1',
      datetime: '2026-05-01T10:00:00.000Z',
      dir: '-',
      categoryId: 'missing-category',
      walletId: badReference.wallets[0].id,
      amount: 10,
    });
    await assertRejects(
      () => app.snapshots.importData(badReference),
      ERROR_CODES.SNAPSHOT_REFERENCE,
    );

    const missingSystem = structuredClone(data);
    missingSystem.categories = missingSystem.categories.filter(
      (category) => category.id !== SYSTEM_CATEGORY_IDS.TRANSFER_IN,
    );
    await assertRejects(
      () => app.snapshots.importData(missingSystem),
      ERROR_CODES.SNAPSHOT_SYSTEM_CATEGORIES,
    );

    const brokenPair = structuredClone(data);
    brokenPair.wallets.push({
      ...brokenPair.wallets[0],
      id: 'wallet-second',
      name: 'Второй',
      isDefault: false,
    });
    brokenPair.operations.push({
      id: 'operation-1',
      datetime: '2026-05-01T10:00:00.000Z',
      dir: '-',
      categoryId: SYSTEM_CATEGORY_IDS.TRANSFER_OUT,
      walletId: brokenPair.wallets[0].id,
      amount: 10,
      transferPairId: 'transfer-1',
    });
    await assertRejects(
      () => app.snapshots.importData(brokenPair),
      ERROR_CODES.SNAPSHOT_TRANSFER_PAIR,
    );

    // Неудачные импорты не изменили базу.
    const current = await app.snapshots.exportData();
    assertDeepEqual(
      current.categories.map((item) => item.id).sort(),
      data.categories.map((item) => item.id).sort(),
    );
    assertEqual(current.operations.length, 0);
    assertEqual(current.wallets.length, 1);
  });
});
