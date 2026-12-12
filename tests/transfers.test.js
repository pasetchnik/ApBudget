import {
  assertEqual,
  assertRejects,
  test,
} from './harness.js';
import { ERROR_CODES } from '../src/index.js';
import { withApp } from './helpers.js';

test('Переводы: разные валюты, изменение и удаление', async () => {
  await withApp(async (app) => {
    const rubWallet = (await app.wallets.list())[0];
    const rubWallet2 = await app.wallets.create({
      name: 'Рубли 2',
      currency: 'RUB',
    });
    const usdWallet = await app.wallets.create({
      name: 'Доллары',
      currency: 'USD',
    });

    await app.operations.createOpeningBalance({
      walletId: rubWallet.id,
      amount: 1000,
      dir: '+',
    });
    assertEqual((await app.wallets.get(rubWallet.id)).amount, 1000);

    await assertRejects(
      () => app.transfers.create({
        fromWalletId: rubWallet.id,
        toWalletId: rubWallet2.id,
        amountFrom: 100,
        amountTo: 90,
      }),
      ERROR_CODES.TRANSFER_AMOUNT_MISMATCH,
    );
    await assertRejects(
      () => app.transfers.create({
        fromWalletId: rubWallet.id,
        toWalletId: usdWallet.id,
        amountFrom: 100,
      }),
      ERROR_CODES.TRANSFER_AMOUNT_TO_REQUIRED,
    );
    await assertRejects(
      () => app.transfers.create({
        fromWalletId: rubWallet.id,
        toWalletId: usdWallet.id,
        amountFrom: 100,
        amountTo: 1.001,
      }),
      ERROR_CODES.AMOUNT_PRECISION,
    );
    await assertRejects(
      () => app.transfers.create({
        fromWalletId: rubWallet.id,
        toWalletId: usdWallet.id,
        amountFrom: 100,
        amountTo: 1,
        extra: true,
      }),
      ERROR_CODES.UNKNOWN_FIELD,
    );

    const transfer = await app.transfers.create({
      fromWalletId: rubWallet.id,
      toWalletId: usdWallet.id,
      amountFrom: 300,
      amountTo: 3.5,
      datetime: '2026-04-01T10:00:00Z',
      name: '  Обмен  ',
    });

    assertEqual(transfer.fromOperation.amount, 300);
    assertEqual(transfer.toOperation.amount, 3.5);
    assertEqual(transfer.fromOperation.name, 'Обмен');
    assertEqual(transfer.toOperation.name, 'Обмен');
    assertEqual((await app.wallets.get(rubWallet.id)).amount, 700);
    assertEqual((await app.wallets.get(usdWallet.id)).amount, 3.5);

    const updated = await app.transfers.update(transfer.transferPairId, {
      amountFrom: 200,
      amountTo: 2.5,
      comment: 'Курс',
    });
    assertEqual(updated.fromOperation.amount, 200);
    assertEqual(updated.toOperation.amount, 2.5);
    assertEqual(updated.toOperation.comment, 'Курс');
    assertEqual((await app.wallets.get(rubWallet.id)).amount, 800);
    assertEqual((await app.wallets.get(usdWallet.id)).amount, 2.5);

    await assertRejects(
      () => app.transfers.update(transfer.transferPairId, {
        toWalletId: rubWallet.id,
        amountTo: 1,
      }),
      ERROR_CODES.TRANSFER_SAME_WALLET,
    );

    // Смена кошелька зачисления на другую валюту требует amountTo.
    const eurWallet = await app.wallets.create({
      name: 'Евро',
      currency: 'EUR',
    });
    await assertRejects(
      () => app.transfers.update(transfer.transferPairId, {
        toWalletId: eurWallet.id,
      }),
      ERROR_CODES.TRANSFER_AMOUNT_TO_REQUIRED,
    );

    const rebased = await app.transfers.update(transfer.transferPairId, {
      toWalletId: eurWallet.id,
      amountTo: 2.1,
    });
    assertEqual(rebased.toOperation.walletId, eurWallet.id);
    assertEqual((await app.wallets.get(rubWallet.id)).amount, 800);
    assertEqual((await app.wallets.get(usdWallet.id)).amount, 0);
    assertEqual((await app.wallets.get(eurWallet.id)).amount, 2.1);

    // Изменение одной даты применяется к обеим операциям пары.
    const redated = await app.transfers.update(transfer.transferPairId, {
      datetime: '2026-04-02T10:00:00Z',
    });
    assertEqual(redated.fromOperation.datetime, '2026-04-02T10:00:00.000Z');
    assertEqual(redated.toOperation.datetime, '2026-04-02T10:00:00.000Z');

    const pair = await app.transfers.get(transfer.transferPairId);
    assertEqual(pair.fromOperation.datetime, redated.fromOperation.datetime);
    assertEqual(pair.toOperation.datetime, redated.toOperation.datetime);

    const deleted = await app.transfers.delete(transfer.transferPairId);
    assertEqual(deleted.transferPairId, transfer.transferPairId);
    assertEqual((await app.wallets.get(rubWallet.id)).amount, 1000);
    assertEqual((await app.wallets.get(eurWallet.id)).amount, 0);
    assertEqual(
      (await app.operations.list({ transferPairId: transfer.transferPairId })).length,
      0,
    );
    assertEqual(await app.transfers.get(transfer.transferPairId), null);
    await assertRejects(
      () => app.transfers.delete(transfer.transferPairId),
      ERROR_CODES.TRANSFER_PAIR_INCOMPLETE,
    );
  });
});
