import {
  LIMITS,
  OPENING_CATEGORY_IDS,
  STORES,
} from '../db/schema.js';
import {
  ConflictError,
  ERROR_CODES,
  NotFoundError,
  ValidationError,
} from '../core/errors.js';
import { newId, validateId } from '../core/ids.js';
import {
  normalizeDir,
  normalizeOptionalString,
  assertCreateShape,
  assertPatchShape,
  normalizeDatetimeField,
} from '../core/validation.js';
import {
  assertCategoryAllowedForOperation,
  applyOperationDelta,
  getCategoryOrThrow,
  getWalletOrThrow,
  normalizeOperationFields,
  revertOperationDelta,
  touchCategoryLastWallet,
} from './operation-core.js';

const CREATE_FIELDS = [
  'datetime',
  'dir',
  'categoryId',
  'walletId',
  'amount',
  'name',
  'comment',
  'transferPairId',
];

const UPDATE_FIELDS = [
  'datetime',
  'dir',
  'categoryId',
  'walletId',
  'amount',
  'name',
  'comment',
  'transferPairId',
];

function sortOperations(operations) {
  return [...operations].sort((left, right) => (
    right.datetime.localeCompare(left.datetime)
    || right.id.localeCompare(left.id)
  ));
}

export function createOperationsRepository(database, { nowIso }) {
  return {
    async list(filters = {}) {
      if (typeof filters !== 'object' || filters === null || Array.isArray(filters)) {
        throw new ValidationError(
          ERROR_CODES.VALIDATION_ERROR,
          'Фильтры операций должны быть объектом.',
          { field: 'filters' },
        );
      }

      const from = filters.from === undefined
        ? undefined
        : normalizeDatetimeField(filters.from, { field: 'from' });
      const to = filters.to === undefined
        ? undefined
        : normalizeDatetimeField(filters.to, { field: 'to' });
      const walletId = filters.walletId === undefined
        ? undefined
        : validateId(filters.walletId, 'walletId');
      const categoryId = filters.categoryId === undefined
        ? undefined
        : validateId(filters.categoryId, 'categoryId');
      const direction = filters.dir === undefined ? undefined : normalizeDir(filters.dir);
      const transferPairId = filters.transferPairId === undefined
        ? undefined
        : validateId(filters.transferPairId, 'transferPairId');

      return database.run([STORES.OPERATIONS], 'readonly', async (tx) => {
        const operations = await tx.getAll(STORES.OPERATIONS);
        const filtered = operations.filter((operation) => (
          (from === undefined || operation.datetime >= from)
          && (to === undefined || operation.datetime <= to)
          && (walletId === undefined || operation.walletId === walletId)
          && (categoryId === undefined || operation.categoryId === categoryId)
          && (direction === undefined || operation.dir === direction)
          && (transferPairId === undefined || operation.transferPairId === transferPairId)
        ));
        return sortOperations(filtered);
      });
    },

    async get(id) {
      const operationId = validateId(id, 'operationId');
      return database.run([STORES.OPERATIONS], 'readonly', async (tx) => {
        return (await tx.get(STORES.OPERATIONS, operationId)) ?? null;
      });
    },

    async create(input) {
      assertCreateShape(input, CREATE_FIELDS, { entityName: 'операции' });

      if (input.transferPairId !== undefined && input.transferPairId !== null) {
        throw new ConflictError(
          ERROR_CODES.OPERATION_TRANSFER_PAIR_FORBIDDEN,
          'Обычная операция не может иметь transferPairId.',
          { field: 'transferPairId' },
        );
      }

      const categoryId = validateId(input.categoryId, 'categoryId');
      const walletId = validateId(input.walletId, 'walletId');

      return database.run(
        [STORES.CATEGORIES, STORES.WALLETS, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const category = await getCategoryOrThrow(tx, categoryId);
          assertCategoryAllowedForOperation(category);
          const wallet = await getWalletOrThrow(tx, walletId);
          const now = nowIso();
          const fields = normalizeOperationFields({
            input,
            category,
            wallet,
            now,
          });

          const operation = {
            id: newId(),
            datetime: fields.datetime,
            dir: fields.dir,
            categoryId: category.id,
            walletId: wallet.id,
            amount: fields.amount,
            name: fields.name,
            comment: fields.comment,
            createdAt: now,
            updatedAt: now,
          };

          await applyOperationDelta(
            tx,
            wallet,
            operation.dir,
            operation.amount,
            now,
          );
          await touchCategoryLastWallet(tx, category, wallet.id, now);
          await tx.put(STORES.OPERATIONS, operation);

          return operation;
        },
      );
    },

    async createOpeningBalance({
      walletId,
      amount,
      dir,
      datetime,
      comment,
    } = {}) {
      const normalizedDir = normalizeDir(dir);
      const categoryId = normalizedDir === '+'
        ? OPENING_CATEGORY_IDS[0]
        : OPENING_CATEGORY_IDS[1];

      return this.create({
        walletId,
        categoryId,
        amount,
        dir: normalizedDir,
        datetime,
        name: 'Начальный остаток',
        comment: normalizeOptionalString(comment, {
          field: 'comment',
          label: 'Комментарий',
          max: LIMITS.comment,
        }),
      });
    },

    async update(id, patch) {
      const operationId = validateId(id, 'operationId');

      return database.run(
        [STORES.CATEGORIES, STORES.WALLETS, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const operation = await tx.get(STORES.OPERATIONS, operationId);
          if (!operation) {
            throw new NotFoundError(
              ERROR_CODES.OPERATION_NOT_FOUND,
              'Операция не найдена.',
              { operationId },
            );
          }

          if (operation.transferPairId) {
            throw new ConflictError(
              ERROR_CODES.OPERATION_TRANSFER_USE_TRANSFER_API,
              'Парные операции перевода изменяются только через API переводов.',
              { operationId, transferPairId: operation.transferPairId },
            );
          }

          const oldCategory = await getCategoryOrThrow(tx, operation.categoryId);
          assertCategoryAllowedForOperation(oldCategory);
          const oldWallet = await getWalletOrThrow(tx, operation.walletId);

          assertPatchShape(operation, patch, UPDATE_FIELDS, {
            entityName: 'операции',
          });

          if (patch.transferPairId !== undefined) {
            throw new ConflictError(
              ERROR_CODES.OPERATION_TRANSFER_PAIR_FORBIDDEN,
              'Поле transferPairId нельзя изменить через обычное редактирование.',
              { field: 'transferPairId' },
            );
          }

          const categoryId = patch.categoryId === undefined
            ? operation.categoryId
            : validateId(patch.categoryId, 'categoryId');
          const walletId = patch.walletId === undefined
            ? operation.walletId
            : validateId(patch.walletId, 'walletId');

          const category = await getCategoryOrThrow(tx, categoryId);
          assertCategoryAllowedForOperation(category);
          const wallet = await getWalletOrThrow(tx, walletId);

          const now = nowIso();
          const fields = normalizeOperationFields({
            input: {
              dir: patch.dir === undefined ? operation.dir : patch.dir,
              amount: patch.amount === undefined ? operation.amount : patch.amount,
              datetime: patch.datetime === undefined ? operation.datetime : patch.datetime,
              name: patch.name === undefined ? operation.name : patch.name,
              comment: patch.comment === undefined ? operation.comment : patch.comment,
            },
            category,
            wallet,
            now,
            defaultDatetime: operation.datetime,
          });

          await revertOperationDelta(tx, oldWallet, operation, now);

          // Перечитываем кошелёк после отката: старый и новый кошелёк
          // могут совпадать, и объект из первого чтения уже устарел.
          const freshWallet = await getWalletOrThrow(tx, wallet.id);
          await applyOperationDelta(
            tx,
            freshWallet,
            fields.dir,
            fields.amount,
            now,
          );
          await touchCategoryLastWallet(tx, category, freshWallet.id, now);

          const updated = {
            ...operation,
            datetime: fields.datetime,
            dir: fields.dir,
            categoryId: category.id,
            walletId: freshWallet.id,
            amount: fields.amount,
            name: fields.name,
            comment: fields.comment,
            updatedAt: now,
          };

          await tx.put(STORES.OPERATIONS, updated);
          return updated;
        },
      );
    },

    async delete(id) {
      const operationId = validateId(id, 'operationId');

      return database.run(
        [STORES.CATEGORIES, STORES.WALLETS, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const operation = await tx.get(STORES.OPERATIONS, operationId);
          if (!operation) {
            throw new NotFoundError(
              ERROR_CODES.OPERATION_NOT_FOUND,
              'Операция не найдена.',
              { operationId },
            );
          }

          if (operation.transferPairId) {
            throw new ConflictError(
              ERROR_CODES.OPERATION_TRANSFER_USE_TRANSFER_API,
              'Парные операции перевода удаляются только через API переводов.',
              { operationId, transferPairId: operation.transferPairId },
            );
          }

          const category = await getCategoryOrThrow(tx, operation.categoryId);
          assertCategoryAllowedForOperation(category);
          const wallet = await getWalletOrThrow(tx, operation.walletId);
          const now = nowIso();

          await revertOperationDelta(tx, wallet, operation, now);
          await tx.delete(STORES.OPERATIONS, operationId);

          return operation;
        },
      );
    },
  };
}
