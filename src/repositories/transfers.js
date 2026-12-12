import {
  LIMITS,
  STORES,
  SYSTEM_CATEGORY_IDS,
} from '../db/schema.js';
import {
  ConflictError,
  ERROR_CODES,
  IntegrityError,
  NotFoundError,
  ValidationError,
} from '../core/errors.js';
import { newId, validateId } from '../core/ids.js';
import {
  compareAmounts,
  normalizePositiveAmount,
} from '../core/money.js';
import {
  assertCreateShape,
  normalizeDatetimeField,
  normalizeOptionalString,
} from '../core/validation.js';
import {
  applyOperationDelta,
  getTransferCategories,
  getWalletOrThrow,
  revertOperationDelta,
  touchCategoryLastWallet,
} from './operation-core.js';

const TRANSFER_FIELDS = [
  'fromWalletId',
  'toWalletId',
  'amountFrom',
  'amountTo',
  'datetime',
  'name',
  'comment',
];

function buildTransferPair(transferPairId, operations) {
  if (operations.length !== 2) {
    throw new IntegrityError(
      ERROR_CODES.TRANSFER_PAIR_INCOMPLETE,
      'Пара перевода должна состоять ровно из двух операций.',
      { transferPairId, count: operations.length },
    );
  }

  const fromOperation = operations.find(
    (operation) => operation.dir === '-'
      && operation.categoryId === SYSTEM_CATEGORY_IDS.TRANSFER_OUT,
  );
  const toOperation = operations.find(
    (operation) => operation.dir === '+'
      && operation.categoryId === SYSTEM_CATEGORY_IDS.TRANSFER_IN,
  );

  if (!fromOperation || !toOperation) {
    throw new IntegrityError(
      ERROR_CODES.TRANSFER_PAIR_INCOMPLETE,
      'В паре перевода отсутствует списание или зачисление.',
      { transferPairId },
    );
  }

  if (fromOperation.walletId === toOperation.walletId) {
    throw new IntegrityError(
      ERROR_CODES.TRANSFER_SAME_WALLET,
      'Пара перевода ссылается на один и тот же кошелёк.',
      { transferPairId },
    );
  }

  if (fromOperation.datetime !== toOperation.datetime) {
    throw new IntegrityError(
      ERROR_CODES.TRANSFER_PAIR_INCOMPLETE,
      'У операций перевода должны совпадать дата и время.',
      { transferPairId },
    );
  }

  return {
    transferPairId,
    fromOperation,
    toOperation,
  };
}

async function getTransferPairFromTx(tx, transferPairId) {
  const pairId = validateId(transferPairId, 'transferPairId');
  const operations = await tx.getAllByIndex(
    STORES.OPERATIONS,
    'transferPairId',
    pairId,
  );
  return buildTransferPair(pairId, operations);
}

function normalizeTransferName(value) {
  return normalizeOptionalString(value, {
    field: 'name',
    label: 'Название перевода',
    max: LIMITS.operationName,
  });
}

function normalizeTransferComment(value) {
  return normalizeOptionalString(value, {
    field: 'comment',
    label: 'Комментарий',
    max: LIMITS.comment,
  });
}

export function createTransfersRepository(database, { nowIso }) {
  return {
    async get(transferPairId) {
      const pairId = validateId(transferPairId, 'transferPairId');
      return database.run([STORES.OPERATIONS], 'readonly', async (tx) => {
        const operations = await tx.getAllByIndex(
          STORES.OPERATIONS,
          'transferPairId',
          pairId,
        );
        if (operations.length === 0) {
          return null;
        }
        return buildTransferPair(pairId, operations);
      });
    },

    async create(input) {
      assertCreateShape(input, TRANSFER_FIELDS, { entityName: 'перевода' });

      return database.run(
        [STORES.WALLETS, STORES.CATEGORIES, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const fromWallet = await getWalletOrThrow(tx, input.fromWalletId);
          const toWallet = await getWalletOrThrow(tx, input.toWalletId);

          if (fromWallet.id === toWallet.id) {
            throw new ConflictError(
              ERROR_CODES.TRANSFER_SAME_WALLET,
              'Кошельки списания и зачисления должны различаться.',
              { walletId: fromWallet.id },
            );
          }

          const now = nowIso();
          const datetime = normalizeDatetimeField(input.datetime, {
            field: 'datetime',
            fallback: now,
          });
          const amountFrom = normalizePositiveAmount(
            input.amountFrom,
            fromWallet.currency,
            { field: 'amountFrom' },
          );

          const sameCurrency = fromWallet.currency === toWallet.currency;
          let amountTo;

          if (input.amountTo === undefined || input.amountTo === null) {
            if (!sameCurrency) {
              throw new ValidationError(
                ERROR_CODES.TRANSFER_AMOUNT_TO_REQUIRED,
                'Для перевода между разными валютами укажите сумму зачисления.',
                { field: 'amountTo' },
              );
            }
            amountTo = amountFrom;
          } else {
            amountTo = normalizePositiveAmount(
              input.amountTo,
              toWallet.currency,
              { field: 'amountTo' },
            );
          }

          if (
            sameCurrency
            && compareAmounts(amountFrom, amountTo, fromWallet.currency) !== 0
          ) {
            throw new ConflictError(
              ERROR_CODES.TRANSFER_AMOUNT_MISMATCH,
              'Для перевода между кошельками в одной валюте суммы должны совпадать.',
              { amountFrom, amountTo, currency: fromWallet.currency },
            );
          }

          const name = normalizeTransferName(input.name);
          const comment = normalizeTransferComment(input.comment);
          const { outCategory, inCategory } = await getTransferCategories(tx);

          const transferPairId = newId();
          const fromOperation = {
            id: newId(),
            datetime,
            dir: '-',
            categoryId: outCategory.id,
            walletId: fromWallet.id,
            amount: amountFrom,
            name,
            comment,
            transferPairId,
            createdAt: now,
            updatedAt: now,
          };
          const toOperation = {
            id: newId(),
            datetime,
            dir: '+',
            categoryId: inCategory.id,
            walletId: toWallet.id,
            amount: amountTo,
            name,
            comment,
            transferPairId,
            createdAt: now,
            updatedAt: now,
          };

          await applyOperationDelta(tx, fromWallet, '-', amountFrom, now);
          await applyOperationDelta(tx, toWallet, '+', amountTo, now);
          await touchCategoryLastWallet(tx, outCategory, fromWallet.id, now);
          await touchCategoryLastWallet(tx, inCategory, toWallet.id, now);

          await tx.put(STORES.OPERATIONS, fromOperation);
          await tx.put(STORES.OPERATIONS, toOperation);

          return {
            transferPairId,
            fromOperation,
            toOperation,
          };
        },
      );
    },

    async update(transferPairId, patch) {
      const pairId = validateId(transferPairId, 'transferPairId');
      assertCreateShape(patch, TRANSFER_FIELDS, { entityName: 'перевода' });

      return database.run(
        [STORES.WALLETS, STORES.CATEGORIES, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const pair = await getTransferPairFromTx(tx, pairId);

          const fromWalletId = patch.fromWalletId === undefined
            ? pair.fromOperation.walletId
            : patch.fromWalletId;
          const toWalletId = patch.toWalletId === undefined
            ? pair.toOperation.walletId
            : patch.toWalletId;

          const fromWallet = await getWalletOrThrow(tx, fromWalletId);
          const toWallet = await getWalletOrThrow(tx, toWalletId);

          if (fromWallet.id === toWallet.id) {
            throw new ConflictError(
              ERROR_CODES.TRANSFER_SAME_WALLET,
              'Кошельки списания и зачисления должны различаться.',
              { walletId: fromWallet.id },
            );
          }

          const now = nowIso();
          const datetime = normalizeDatetimeField(
            patch.datetime,
            {
              field: 'datetime',
              fallback: pair.fromOperation.datetime,
            },
          );
          const amountFrom = normalizePositiveAmount(
            patch.amountFrom === undefined
              ? pair.fromOperation.amount
              : patch.amountFrom,
            fromWallet.currency,
            { field: 'amountFrom' },
          );

          const sameCurrency = fromWallet.currency === toWallet.currency;
          let amountTo;

          if (patch.amountTo !== undefined) {
            amountTo = normalizePositiveAmount(
              patch.amountTo,
              toWallet.currency,
              { field: 'amountTo' },
            );
          } else if (sameCurrency) {
            amountTo = amountFrom;
          } else if (patch.toWalletId === undefined) {
            amountTo = normalizePositiveAmount(
              pair.toOperation.amount,
              toWallet.currency,
              { field: 'amountTo' },
            );
          } else {
            throw new ValidationError(
              ERROR_CODES.TRANSFER_AMOUNT_TO_REQUIRED,
              'При смене кошелька зачисления в другой валюте укажите сумму зачисления.',
              { field: 'amountTo' },
            );
          }

          if (
            sameCurrency
            && compareAmounts(amountFrom, amountTo, fromWallet.currency) !== 0
          ) {
            throw new ConflictError(
              ERROR_CODES.TRANSFER_AMOUNT_MISMATCH,
              'Для перевода между кошельками в одной валюте суммы должны совпадать.',
              { amountFrom, amountTo, currency: fromWallet.currency },
            );
          }

          const name = patch.name === undefined
            ? undefined
            : normalizeTransferName(patch.name);
          const comment = patch.comment === undefined
            ? undefined
            : normalizeTransferComment(patch.comment);

          const { outCategory, inCategory } = await getTransferCategories(tx);

          const oldFromWallet = await getWalletOrThrow(
            tx,
            pair.fromOperation.walletId,
          );
          const oldToWallet = await getWalletOrThrow(
            tx,
            pair.toOperation.walletId,
          );

          if (oldFromWallet.id === oldToWallet.id) {
            throw new IntegrityError(
              ERROR_CODES.DATA_INTEGRITY,
              'Пара перевода ссылается на один и тот же кошелёк.',
              { transferPairId: pairId },
            );
          }

          await revertOperationDelta(tx, oldFromWallet, pair.fromOperation, now);
          await revertOperationDelta(tx, oldToWallet, pair.toOperation, now);

          // Перечитываем кошельки после отката: новые кошельки могут
          // совпадать со старыми, и их балансы уже изменились.
          const freshFromWallet = await getWalletOrThrow(tx, fromWallet.id);
          const freshToWallet = await getWalletOrThrow(tx, toWallet.id);

          await applyOperationDelta(tx, freshFromWallet, '-', amountFrom, now);
          await applyOperationDelta(tx, freshToWallet, '+', amountTo, now);
          await touchCategoryLastWallet(tx, outCategory, freshFromWallet.id, now);
          await touchCategoryLastWallet(tx, inCategory, freshToWallet.id, now);

          const fromOperation = {
            ...pair.fromOperation,
            datetime,
            dir: '-',
            categoryId: outCategory.id,
            walletId: freshFromWallet.id,
            amount: amountFrom,
            name: name === undefined ? pair.fromOperation.name : name,
            comment: comment === undefined ? pair.fromOperation.comment : comment,
            updatedAt: now,
          };
          const toOperation = {
            ...pair.toOperation,
            datetime,
            dir: '+',
            categoryId: inCategory.id,
            walletId: freshToWallet.id,
            amount: amountTo,
            name: name === undefined ? pair.toOperation.name : name,
            comment: comment === undefined ? pair.toOperation.comment : comment,
            updatedAt: now,
          };

          await tx.put(STORES.OPERATIONS, fromOperation);
          await tx.put(STORES.OPERATIONS, toOperation);

          return {
            transferPairId: pairId,
            fromOperation,
            toOperation,
          };
        },
      );
    },

    async delete(transferPairId) {
      const pairId = validateId(transferPairId, 'transferPairId');

      return database.run(
        [STORES.WALLETS, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const pair = await getTransferPairFromTx(tx, pairId);
          const now = nowIso();

          const fromWallet = await getWalletOrThrow(tx, pair.fromOperation.walletId);
          const toWallet = await getWalletOrThrow(tx, pair.toOperation.walletId);

          if (fromWallet.id === toWallet.id) {
            throw new IntegrityError(
              ERROR_CODES.DATA_INTEGRITY,
              'Пара перевода ссылается на один и тот же кошелёк.',
              { transferPairId: pairId },
            );
          }

          await revertOperationDelta(tx, fromWallet, pair.fromOperation, now);
          await revertOperationDelta(tx, toWallet, pair.toOperation, now);
          await tx.delete(STORES.OPERATIONS, pair.fromOperation.id);
          await tx.delete(STORES.OPERATIONS, pair.toOperation.id);

          return pair;
        },
      );
    },
  };
}
