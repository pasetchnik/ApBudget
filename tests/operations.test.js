import {
  assertEqual,
  assertRejects,
  test,
} from './harness.js';
import { ERROR_CODES } from '../src/index.js';
import { seedCategory, withApp } from './helpers.js';

test('Операции: изменение, перенос между кошельками и удаление', async () => {
  await withApp(async (app) => {
    const walletA = (await app.wallets.list())[0];
    const walletB = await app.wallets.create({ name: 'Второй' });
    const expense = await seedCategory(app, 'Продукты');
    const income = await seedCategory(app, 'Зарплата');

    const expenseOperation = await app.operations.create({
      walletId: walletA.id,
      categoryId: expense.id,
      dir: '-',
      amount: 100,
      datetime: '2026-06-01T10:00:00Z',
    });
    await app.operations.create({
      walletId: walletA.id,
      categoryId: income.id,
      dir: '+',
      amount: 30,
      datetime: '2026-06-02T10:00:00Z',
    });

    assertEqual((await app.wallets.get(walletA.id)).amount, -70);

    const updatedAmount = await app.operations.update(expenseOperation.id, {
      amount: 40,
    });
    assertEqual(updatedAmount.amount, 40);
    assertEqual((await app.wallets.get(walletA.id)).amount, -10);

    const moved = await app.operations.update(expenseOperation.id, {
      walletId: walletB.id,
    });
    assertEqual(moved.walletId, walletB.id);
    assertEqual((await app.wallets.get(walletA.id)).amount, 30);
    assertEqual((await app.wallets.get(walletB.id)).amount, -40);
    assertEqual((await app.categories.get(expense.id)).lastWalletId, walletB.id);

    const redated = await app.operations.update(expenseOperation.id, {
      datetime: '2026-06-03T10:00:00+03:00',
      name: '  Кино  ',
    });
    assertEqual(redated.datetime, '2026-06-03T07:00:00.000Z');
    assertEqual(redated.name, 'Кино');
    assertEqual((await app.wallets.get(walletB.id)).amount, -40);

    const deleted = await app.operations.delete(expenseOperation.id);
    assertEqual(deleted.id, expenseOperation.id);
    assertEqual((await app.wallets.get(walletB.id)).amount, 0);
    assertEqual((await app.wallets.get(walletA.id)).amount, 30);
    assertEqual(await app.operations.get(expenseOperation.id), null);

    const filtered = await app.operations.list({
      walletId: walletA.id,
      from: '2026-06-02T00:00:00Z',
      to: '2026-06-02T23:59:59Z',
    });
    assertEqual(filtered.length, 1);
    assertEqual(filtered[0].categoryId, income.id);

    await assertRejects(
      () => app.operations.update(expenseOperation.id, { amount: 10 }),
      ERROR_CODES.OPERATION_NOT_FOUND,
    );
    await assertRejects(
      () => app.operations.delete(expenseOperation.id),
      ERROR_CODES.OPERATION_NOT_FOUND,
    );
    await assertRejects(
      () => app.operations.create({
        walletId: walletA.id,
        categoryId: expense.id,
        dir: '-',
        amount: 10,
        transferPairId: 'pair-1',
      }),
      ERROR_CODES.OPERATION_TRANSFER_PAIR_FORBIDDEN,
    );
    await assertRejects(
      () => app.operations.create({
        walletId: walletA.id,
        categoryId: expense.id,
        dir: '-',
        amount: 10,
        unknown: true,
      }),
      ERROR_CODES.UNKNOWN_FIELD,
    );
    await assertRejects(
      () => app.operations.create({
        walletId: walletA.id,
        categoryId: expense.id,
        dir: '-',
        amount: 10,
        datetime: 'not-a-date',
      }),
      ERROR_CODES.INVALID_DATETIME,
    );
    await assertRejects(
      () => app.operations.create({
        walletId: walletA.id,
        categoryId: expense.id,
        dir: '-',
        amount: 10,
        comment: 'x'.repeat(1001),
      }),
      ERROR_CODES.TEXT_TOO_LONG,
    );
    await assertRejects(
      () => app.operations.create({
        walletId: walletA.id,
        categoryId: expense.id,
        dir: '-',
        amount: 1_000_000_000_001,
      }),
      ERROR_CODES.AMOUNT_TOO_LARGE,
    );

    // Отрицательный начальный остаток.
    const openingOut = await app.operations.createOpeningBalance({
      walletId: walletA.id,
      amount: 20,
      dir: '-',
    });
    assertEqual(openingOut.categoryId, 'sys-cat-opening-out');
    assertEqual((await app.wallets.get(walletA.id)).amount, 10);
  });
});
