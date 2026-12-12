import {
  assertDeepEqual,
  assertEqual,
  assertRejects,
  test,
} from './harness.js';
import {
  DEFAULT_WALLET_ID,
  ERROR_CODES,
  SYSTEM_CATEGORY_IDS,
} from '../src/index.js';
import { seedCategory, withApp } from './helpers.js';

test('Инициализация: настройки, кошелёк и стартовые категории', async () => {
  await withApp(async (app) => {
    const settings = await app.settings.get();
    assertEqual(settings.defaultCurrency, 'RUB');
    assertEqual(settings.lastSyncTime, null);
    assertEqual(settings.driveModifiedTime, null);

    const wallets = await app.wallets.list();
    assertEqual(wallets.length, 1);
    assertEqual(wallets[0].id, DEFAULT_WALLET_ID);
    assertEqual(wallets[0].name, 'Кошелек');
    assertEqual(wallets[0].isDefault, true);
    assertEqual(wallets[0].currency, 'RUB');
    assertEqual(wallets[0].amount, 0);

    const categories = await app.categories.list();
    assertEqual(categories.length, 9);
    assertEqual(categories.filter((item) => item.isSystem).length, 4);
    assertEqual(categories.filter((item) => !item.isSystem).length, 5);

    const byId = new Map(categories.map((item) => [item.id, item]));
    assertEqual(byId.get(SYSTEM_CATEGORY_IDS.TRANSFER_OUT).dir, '-');
    assertEqual(byId.get(SYSTEM_CATEGORY_IDS.TRANSFER_IN).dir, '+');
    assertEqual(byId.get(SYSTEM_CATEGORY_IDS.OPENING_OUT).name, 'Начальный остаток');
    assertEqual(byId.get(SYSTEM_CATEGORY_IDS.OPENING_IN).dir, '+');

    const expenseNames = categories
      .filter((item) => !item.isSystem && item.dir === '-')
      .map((item) => item.name)
      .sort();
    const incomeNames = categories
      .filter((item) => !item.isSystem && item.dir === '+')
      .map((item) => item.name);

    assertDeepEqual(expenseNames, ['Жилье', 'Платежи', 'Продукты', 'Транспорт']);
    assertDeepEqual(incomeNames, ['Зарплата']);

    for (const category of categories) {
      assertEqual(category.parentId, null);
      assertEqual(category.level, 0);
      assertEqual(category.lastWalletId, null);
    }
  });
});

test('Операции и перевод обновляют балансы и lastWalletId', async () => {
  await withApp(async (app) => {
    const wallet = (await app.wallets.list())[0];
    const expense = await seedCategory(app, 'Продукты');
    const income = await seedCategory(app, 'Зарплата');

    const expenseOperation = await app.operations.create({
      walletId: wallet.id,
      categoryId: expense.id,
      dir: '-',
      amount: 100,
      datetime: '2026-01-10T10:00:00Z',
      name: '  Обед  ',
      comment: '  тест  ',
    });

    assertEqual(expenseOperation.name, 'Обед');
    assertEqual(expenseOperation.comment, 'тест');
    assertEqual((await app.wallets.get(wallet.id)).amount, -100);
    assertEqual((await app.categories.get(expense.id)).lastWalletId, wallet.id);

    await app.operations.create({
      walletId: wallet.id,
      categoryId: income.id,
      dir: '+',
      amount: 500,
      datetime: '2026-01-11T10:00:00Z',
    });
    assertEqual((await app.wallets.get(wallet.id)).amount, 400);

    const secondWallet = await app.wallets.create({
      name: 'Второй кошелёк',
      currency: 'RUB',
    });
    const transfer = await app.transfers.create({
      fromWalletId: wallet.id,
      toWalletId: secondWallet.id,
      amountFrom: 150,
      datetime: '2026-01-12T10:00:00Z',
      name: 'Перевод',
    });

    assertEqual(transfer.fromOperation.dir, '-');
    assertEqual(transfer.fromOperation.categoryId, SYSTEM_CATEGORY_IDS.TRANSFER_OUT);
    assertEqual(transfer.toOperation.dir, '+');
    assertEqual(transfer.toOperation.categoryId, SYSTEM_CATEGORY_IDS.TRANSFER_IN);
    assertEqual(transfer.fromOperation.amount, 150);
    assertEqual(transfer.toOperation.amount, 150);
    assertEqual(transfer.fromOperation.transferPairId, transfer.transferPairId);
    assertEqual(transfer.toOperation.transferPairId, transfer.transferPairId);
    assertEqual((await app.wallets.get(wallet.id)).amount, 250);
    assertEqual((await app.wallets.get(secondWallet.id)).amount, 150);

    const pair = await app.transfers.get(transfer.transferPairId);
    assertEqual(pair.transferPairId, transfer.transferPairId);
    assertEqual(
      (await app.operations.list()).length,
      4,
      'Должны быть две обычные операции и две операции перевода',
    );

    await assertRejects(
      () => app.operations.create({
        walletId: wallet.id,
        categoryId: SYSTEM_CATEGORY_IDS.TRANSFER_OUT,
        dir: '-',
        amount: 10,
      }),
      ERROR_CODES.OPERATION_TRANSFER_USE_TRANSFER_API,
    );

    await assertRejects(
      () => app.operations.update(transfer.fromOperation.id, { amount: 200 }),
      ERROR_CODES.OPERATION_TRANSFER_USE_TRANSFER_API,
    );

    await assertRejects(
      () => app.transfers.create({
        fromWalletId: wallet.id,
        toWalletId: wallet.id,
        amountFrom: 10,
      }),
      ERROR_CODES.TRANSFER_SAME_WALLET,
    );
  });
});

test('Кошельки: default, удаление, валюта и lastWalletId', async () => {
  await withApp(async (app) => {
    const defaultWallet = (await app.wallets.list())[0];

    await assertRejects(
      () => app.wallets.delete(defaultWallet.id),
      ERROR_CODES.WALLET_LAST,
    );

    const secondWallet = await app.wallets.create({ name: 'Второй' });

    await assertRejects(
      () => app.wallets.update(secondWallet.id, { amount: 5 }),
      ERROR_CODES.WALLET_AMOUNT_READONLY,
    );
    await assertRejects(
      () => app.wallets.update(defaultWallet.id, { isDefault: false }),
      ERROR_CODES.WALLET_DEFAULT_IMMUTABLE,
    );

    const thirdWallet = await app.wallets.create({
      name: 'Третий',
      isDefault: true,
    });

    let wallets = await app.wallets.list();
    assertEqual(wallets.filter((wallet) => wallet.isDefault).length, 1);
    assertEqual(wallets.find((wallet) => wallet.isDefault).id, thirdWallet.id);

    const deleted = await app.wallets.delete(thirdWallet.id, {
      newDefaultWalletId: defaultWallet.id,
    });
    assertEqual(deleted.newDefaultWalletId, defaultWallet.id);

    wallets = await app.wallets.list();
    assertEqual(wallets.length, 2);
    assertEqual(wallets.find((wallet) => wallet.isDefault).id, defaultWallet.id);

    const category = await seedCategory(app, 'Продукты');
    await app.categories.update(category.id, {
      lastWalletId: secondWallet.id,
    });
    await app.wallets.delete(secondWallet.id);
    assertEqual((await app.categories.get(category.id)).lastWalletId, null);

    const fourthWallet = await app.wallets.create({ name: 'Четвёртый' });
    await app.operations.create({
      walletId: defaultWallet.id,
      categoryId: category.id,
      dir: '-',
      amount: 10,
    });

    await assertRejects(
      () => app.wallets.delete(defaultWallet.id, {
        newDefaultWalletId: fourthWallet.id,
      }),
      ERROR_CODES.WALLET_HAS_OPERATIONS,
    );
  });
});

test('Валидация операций и начальный остаток', async () => {
  await withApp(async (app) => {
    const wallet = (await app.wallets.list())[0];
    const expense = await seedCategory(app, 'Продукты');
    const income = await seedCategory(app, 'Зарплата');

    await assertRejects(
      () => app.operations.create({
        walletId: wallet.id,
        categoryId: income.id,
        dir: '-',
        amount: 10,
      }),
      ERROR_CODES.OPERATION_DIR_MISMATCH,
    );
    await assertRejects(
      () => app.operations.create({
        walletId: wallet.id,
        categoryId: expense.id,
        dir: '-',
        amount: 0,
      }),
      ERROR_CODES.AMOUNT_NOT_POSITIVE,
    );
    await assertRejects(
      () => app.operations.create({
        walletId: wallet.id,
        categoryId: expense.id,
        dir: '-',
        amount: 10.999,
      }),
      ERROR_CODES.AMOUNT_PRECISION,
    );
    await assertRejects(
      () => app.operations.create({
        walletId: 'missing-wallet',
        categoryId: expense.id,
        dir: '-',
        amount: 10,
      }),
      ERROR_CODES.WALLET_NOT_FOUND,
    );

    const operation = await app.operations.create({
      walletId: wallet.id,
      categoryId: expense.id,
      dir: '-',
      amount: 10,
      datetime: '2026-02-01T10:00:00+03:00',
    });
    assertEqual(operation.datetime, '2026-02-01T07:00:00.000Z');

    const filtered = await app.operations.list({
      walletId: wallet.id,
      dir: '-',
    });
    assertEqual(filtered.length, 1);
    assertEqual(filtered[0].id, operation.id);

    const opening = await app.operations.createOpeningBalance({
      walletId: wallet.id,
      amount: 100,
      dir: '+',
    });
    assertEqual(opening.name, 'Начальный остаток');
    assertEqual(opening.categoryId, SYSTEM_CATEGORY_IDS.OPENING_IN);
    assertEqual((await app.wallets.get(wallet.id)).amount, 90);

    await assertRejects(
      () => app.operations.createOpeningBalance({
        walletId: wallet.id,
        amount: 10,
        dir: 'x',
      }),
      ERROR_CODES.INVALID_DIR,
    );
  });
});

test('Экспорт и импорт данных пересчитывают балансы', async () => {
  await withApp(async (app) => {
    const wallet = (await app.wallets.list())[0];
    const secondWallet = await app.wallets.create({ name: 'Второй' });
    const expense = await seedCategory(app, 'Продукты');

    await app.operations.create({
      walletId: wallet.id,
      categoryId: expense.id,
      dir: '-',
      amount: 100,
      datetime: '2026-03-01T10:00:00Z',
    });
    await app.transfers.create({
      fromWalletId: wallet.id,
      toWalletId: secondWallet.id,
      amountFrom: 50,
      datetime: '2026-03-02T10:00:00Z',
    });

    const snapshot = await app.snapshots.exportData();
    assertEqual(snapshot.schemaVersion, 1);
    assertEqual(snapshot.wallets.length, 2);
    assertEqual(snapshot.operations.length, 3);

    const tampered = structuredClone(snapshot);
    tampered.wallets.find((item) => item.id === wallet.id).amount = 999999;

    const imported = await app.snapshots.importData(tampered);
    assertEqual(imported.imported.wallets, 2);
    assertEqual(imported.imported.operations, 3);
    assertEqual(imported.imported.adjustedBalances, 1);
    assertEqual((await app.wallets.get(wallet.id)).amount, -150);
    assertEqual((await app.wallets.get(secondWallet.id)).amount, 50);
    assertEqual((await app.settings.get()).defaultCurrency, 'RUB');

    const fullBackup = await app.snapshots.exportFullBackup();
    await app.settings.update({ defaultCurrency: 'USD' });
    await app.wallets.create({ name: 'Лишний кошелёк' });

    await app.snapshots.importFullBackup(fullBackup);
    assertEqual((await app.settings.get()).defaultCurrency, 'RUB');
    assertEqual((await app.wallets.list()).length, 2);
  });
});
