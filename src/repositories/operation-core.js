import {
  LIMITS,
  STORES,
  SYSTEM_CATEGORY_IDS,
  isTransferCategoryId,
} from '../db/schema.js';
import {
  ConflictError,
  ERROR_CODES,
  IntegrityError,
  NotFoundError,
} from '../core/errors.js';
import { validateId } from '../core/ids.js';
import {
  addAmounts,
  normalizePositiveAmount,
} from '../core/money.js';
import {
  normalizeDatetimeField,
  normalizeDir,
  normalizeOptionalString,
} from '../core/validation.js';

export async function getWalletOrThrow(tx, walletId) {
  const id = validateId(walletId, 'walletId');
  const wallet = await tx.get(STORES.WALLETS, id);
  if (!wallet) {
    throw new NotFoundError(
      ERROR_CODES.WALLET_NOT_FOUND,
      'Кошелёк не найден.',
      { walletId: id },
    );
  }
  return wallet;
}

export async function getCategoryOrThrow(tx, categoryId) {
  const id = validateId(categoryId, 'categoryId');
  const category = await tx.get(STORES.CATEGORIES, id);
  if (!category) {
    throw new NotFoundError(
      ERROR_CODES.CATEGORY_NOT_FOUND,
      'Категория не найдена.',
      { categoryId: id },
    );
  }
  return category;
}

export function assertCategoryAllowedForOperation(category) {
  if (isTransferCategoryId(category.id)) {
    throw new ConflictError(
      ERROR_CODES.OPERATION_TRANSFER_USE_TRANSFER_API,
      'Операции перевода создаются только через API переводов.',
      { categoryId: category.id },
    );
  }
}

export function normalizeOperationFields({
  input,
  category,
  wallet,
  now,
  defaultDatetime,
}) {
  const dir = normalizeDir(input.dir);
  if (dir !== category.dir) {
    throw new ConflictError(
      ERROR_CODES.OPERATION_DIR_MISMATCH,
      'Направление операции не совпадает с направлением категории.',
      { dir, categoryDir: category.dir, categoryId: category.id },
    );
  }

  const amount = normalizePositiveAmount(input.amount, wallet.currency, {
    field: 'amount',
  });
  const datetime = normalizeDatetimeField(input.datetime, {
    field: 'datetime',
    fallback: defaultDatetime ?? now,
  });
  const name = normalizeOptionalString(input.name, {
    field: 'name',
    label: 'Название операции',
    max: LIMITS.operationName,
  });
  const comment = normalizeOptionalString(input.comment, {
    field: 'comment',
    label: 'Комментарий',
    max: LIMITS.comment,
  });

  return { dir, amount, datetime, name, comment };
}

export async function changeWalletBalance(tx, wallet, delta, now) {
  const amount = addAmounts(wallet.amount, delta, wallet.currency);
  const updated = {
    ...wallet,
    amount,
    updatedAt: now,
  };
  await tx.put(STORES.WALLETS, updated);
  return updated;
}

export async function applyOperationDelta(tx, wallet, dir, amount, now) {
  const delta = dir === '+' ? amount : -amount;
  return changeWalletBalance(tx, wallet, delta, now);
}

export async function revertOperationDelta(tx, wallet, operation, now) {
  const oppositeDir = operation.dir === '+' ? '-' : '+';
  return applyOperationDelta(tx, wallet, oppositeDir, operation.amount, now);
}

export async function touchCategoryLastWallet(tx, category, walletId, now) {
  if (category.lastWalletId === walletId) {
    return category;
  }

  const updated = {
    ...category,
    lastWalletId: walletId,
    updatedAt: now,
  };
  await tx.put(STORES.CATEGORIES, updated);
  return updated;
}

export async function getTransferCategories(tx) {
  const [outCategory, inCategory] = await Promise.all([
    tx.get(STORES.CATEGORIES, SYSTEM_CATEGORY_IDS.TRANSFER_OUT),
    tx.get(STORES.CATEGORIES, SYSTEM_CATEGORY_IDS.TRANSFER_IN),
  ]);

  if (
    !outCategory
    || !inCategory
    || outCategory.dir !== '-'
    || inCategory.dir !== '+'
    || !outCategory.isSystem
    || !inCategory.isSystem
  ) {
    throw new IntegrityError(
      ERROR_CODES.SYSTEM_CATEGORY_MISSING,
      'Системные категории «Перевод» не найдены или повреждены.',
    );
  }

  return {
    outCategory,
    inCategory,
  };
}
