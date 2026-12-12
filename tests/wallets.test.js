import {
  assertEqual,
  assertRejects,
  test,
} from './harness.js';
import { ERROR_CODES, STORES } from '../src/index.js';
import { seedCategory, withApp } from './helpers.js';

test('Валюты кошельков, точность сумм и защита default', async () => {
  await withApp(async (app) => {
    const rubWallet = (await app.wallets.list())[0];
    const expense = await seedCategory(app, 'Продукты');

    await assertRejects(
      () => app.wallets.delete(rubWallet.id, { newDefaultWalletId: rubWallet.id }),
      ERROR_CODES.WALLET_LAST,
    );

    const vndWallet = await app.wallets.create({
      name: 'Донг',
      currency: 'vnd',
    });
    assertEqual(vndWallet.currency, 'VND');

    const vndOperation = await app.operations.create({
      walletId: vndWallet.id,
      categoryId: expense.id,
      dir: '-',
      amount: 1500,
    });
    assertEqual(vndOperation.amount, 1500);
    assertEqual((await app.wallets.get(vndWallet.id)).amount, -1500);

    await assertRejects(
      () => app.operations.create({
        walletId: vndWallet.id,
        categoryId: expense.id,
        dir: '-',
        amount: 10.5,
      }),
      ERROR_CODES.AMOUNT_PRECISION,
    );

    await assertRejects(
      () => app.wallets.update(vndWallet.id, { currency: 'USD' }),
      ERROR_CODES.WALLET_CURRENCY_LOCKED,
    );

    const usdWallet = await app.wallets.create({
      name: 'Доллары',
      currency: 'USD',
    });
    const changed = await app.wallets.update(usdWallet.id, {
      currency: 'EUR',
      name: '  Евро  ',
    });
    assertEqual(changed.currency, 'EUR');
    assertEqual(changed.name, 'Евро');
    assertEqual(changed.amount, 0);

    // Любой трёхбуквенный ISO-код принимается; для неизвестного — 2 знака.
    const customWallet = await app.wallets.create({
      name: 'Экзотика',
      currency: 'xau',
    });
    assertEqual(customWallet.currency, 'XAU');
    await app.operations.create({
      walletId: customWallet.id,
      categoryId: expense.id,
      dir: '-',
      amount: 1.25,
    });
    await assertRejects(
      () => app.operations.create({
        walletId: customWallet.id,
        categoryId: expense.id,
        dir: '-',
        amount: 1.255,
      }),
      ERROR_CODES.AMOUNT_PRECISION,
    );

    // Баланс можно восстановить из операций, даже если он был испорчен.
    await app.db.run([STORES.WALLETS], 'readwrite', async (tx) => {
      const wallet = await tx.get(STORES.WALLETS, customWallet.id);
      await tx.put(STORES.WALLETS, { ...wallet, amount: 999 });
    });
    const recalculated = await app.wallets.recalculateBalances();
    assertEqual(recalculated.updated, 1);
    assertEqual((await app.wallets.get(customWallet.id)).amount, -1.25);

    await assertRejects(
      () => app.wallets.create({ name: 'Плохая', currency: 'RU' }),
      ERROR_CODES.INVALID_CURRENCY,
    );
    await assertRejects(
      () => app.wallets.update(rubWallet.id, { name: '   ' }),
      ERROR_CODES.NAME_REQUIRED,
    );
    await assertRejects(
      () => app.wallets.update(usdWallet.id, { unknown: 1 }),
      ERROR_CODES.UNKNOWN_FIELD,
    );

    // Удаление default требует явного нового default.
    await assertRejects(
      () => app.wallets.delete(rubWallet.id),
      ERROR_CODES.WALLET_DEFAULT_REQUIRED,
    );
    await assertRejects(
      () => app.wallets.delete(rubWallet.id, {
        newDefaultWalletId: 'missing-wallet',
      }),
      ERROR_CODES.WALLET_DEFAULT_NOT_FOUND,
    );

    const deleted = await app.wallets.delete(rubWallet.id, {
      newDefaultWalletId: usdWallet.id,
    });
    assertEqual(deleted.newDefaultWalletId, usdWallet.id);
    assertEqual((await app.wallets.getDefault()).id, usdWallet.id);
    assertEqual((await app.wallets.list()).filter((item) => item.isDefault).length, 1);
  });
});
