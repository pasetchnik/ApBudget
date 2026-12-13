import {
  APP_NAME,
  DEFAULT_CURRENCY,
  LIMITS,
  MAX_CATEGORY_LEVEL,
  SCHEMA_VERSION,
  SYSTEM_CATEGORY_DEFS,
  SYSTEM_CATEGORY_IDS,
  isTransferCategoryId,
} from '../db/schema.js';
import {
  ERROR_CODES,
  ValidationError,
} from '../core/errors.js';
import { validateId } from '../core/ids.js';
import { normalizeDatetime } from '../core/datetime.js';
import {
  compareAmounts,
  fromMinorUnits,
  normalizeCurrency,
  normalizePositiveAmount,
  toMinorUnits,
} from '../core/money.js';
import {
  assertPlainObject,
  normalizeBoolean,
  normalizeColor,
  normalizeDir,
  normalizeLevel,
  normalizeOptionalIdField,
  normalizeOptionalString,
  normalizePic,
  normalizeRequiredString,
} from '../core/validation.js';

function assertSnapshotEnvelope(snapshot, field = 'snapshot') {
  assertPlainObject(snapshot, {
    field,
    code: ERROR_CODES.SNAPSHOT_INVALID,
    message: 'Снимок должен быть объектом.',
  });

  if (snapshot.schemaVersion !== SCHEMA_VERSION) {
    throw new ValidationError(
      ERROR_CODES.SNAPSHOT_VERSION_UNSUPPORTED,
      `Поддерживается только schemaVersion = ${SCHEMA_VERSION}.`,
      { field: `${field}.schemaVersion`, received: snapshot.schemaVersion },
    );
  }

  if (snapshot.app !== APP_NAME) {
    throw new ValidationError(
      ERROR_CODES.SNAPSHOT_APP_MISMATCH,
      `Снимок должен принадлежать приложению ${APP_NAME}.`,
      { field: `${field}.app`, received: snapshot.app },
    );
  }
}

function assertArray(value, field) {
  if (!Array.isArray(value)) {
    throw new ValidationError(
      ERROR_CODES.SNAPSHOT_INVALID,
      `Поле ${field} должно быть массивом.`,
      { field },
    );
  }
}

function normalizeTimestamp(value, field, now) {
  if (value === undefined || value === null || value === '') {
    return now;
  }
  return normalizeDatetime(value, { field });
}

function assertUniqueIds(items, field) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.id)) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_DUPLICATE_ID,
        `Дублирующийся идентификатор в ${field}: ${item.id}.`,
        { field, id: item.id },
      );
    }
    seen.add(item.id);
  }
}

function normalizeWallet(raw, index, now) {
  const field = `wallets[${index}]`;
  assertPlainObject(raw, {
    field,
    code: ERROR_CODES.SNAPSHOT_INVALID,
    message: `Элемент ${field} должен быть объектом.`,
  });

  const id = validateId(raw.id, `${field}.id`);
  const name = normalizeRequiredString(raw.name, {
    field: `${field}.name`,
    label: 'Название кошелька',
    max: LIMITS.walletName,
  });
  const isDefault = normalizeBoolean(raw.isDefault, {
    field: `${field}.isDefault`,
    label: 'isDefault',
  });
  const currency = normalizeCurrency(raw.currency, {
    field: `${field}.currency`,
  });
  const providedMinor = toMinorUnits(raw.amount, currency, {
    field: `${field}.amount`,
  });

  return {
    wallet: {
      id,
      name,
      isDefault,
      currency,
      amount: fromMinorUnits(providedMinor, currency),
      createdAt: normalizeTimestamp(raw.createdAt, `${field}.createdAt`, now),
      updatedAt: normalizeTimestamp(raw.updatedAt, `${field}.updatedAt`, now),
    },
    providedMinor,
  };
}

function normalizeCategory(raw, index, now) {
  const field = `categories[${index}]`;
  assertPlainObject(raw, {
    field,
    code: ERROR_CODES.SNAPSHOT_INVALID,
    message: `Элемент ${field} должен быть объектом.`,
  });

  return {
    id: validateId(raw.id, `${field}.id`),
    name: normalizeRequiredString(raw.name, {
      field: `${field}.name`,
      label: 'Название категории',
      max: LIMITS.categoryName,
    }),
    parentId: normalizeOptionalIdField(raw.parentId, {
      field: `${field}.parentId`,
    }),
    level: normalizeLevel(raw.level, { field: `${field}.level` }),
    dir: normalizeDir(raw.dir, { field: `${field}.dir` }),
    color: normalizeColor(raw.color, { field: `${field}.color` }),
    pic: normalizePic(raw.pic, { field: `${field}.pic` }),
    lastWalletId: normalizeOptionalIdField(raw.lastWalletId, {
      field: `${field}.lastWalletId`,
    }),
    isSystem: normalizeBoolean(raw.isSystem, {
      field: `${field}.isSystem`,
      label: 'isSystem',
    }),
    createdAt: normalizeTimestamp(raw.createdAt, `${field}.createdAt`, now),
    updatedAt: normalizeTimestamp(raw.updatedAt, `${field}.updatedAt`, now),
  };
}

function normalizeOperation(raw, index, now) {
  const field = `operations[${index}]`;
  assertPlainObject(raw, {
    field,
    code: ERROR_CODES.SNAPSHOT_INVALID,
    message: `Элемент ${field} должен быть объектом.`,
  });

  const transferPairId = raw.transferPairId === undefined || raw.transferPairId === null
    ? null
    : validateId(raw.transferPairId, `${field}.transferPairId`);

  const operation = {
    id: validateId(raw.id, `${field}.id`),
    datetime: normalizeDatetime(raw.datetime, { field: `${field}.datetime` }),
    dir: normalizeDir(raw.dir, { field: `${field}.dir` }),
    categoryId: validateId(raw.categoryId, `${field}.categoryId`),
    walletId: validateId(raw.walletId, `${field}.walletId`),
    amount: raw.amount,
    name: normalizeOptionalString(raw.name, {
      field: `${field}.name`,
      label: 'Название операции',
      max: LIMITS.operationName,
    }),
    comment: normalizeOptionalString(raw.comment, {
      field: `${field}.comment`,
      label: 'Комментарий',
      max: LIMITS.comment,
    }),
    createdAt: normalizeTimestamp(raw.createdAt, `${field}.createdAt`, now),
    updatedAt: normalizeTimestamp(raw.updatedAt, `${field}.updatedAt`, now),
  };

  if (transferPairId !== null) {
    operation.transferPairId = transferPairId;
  }

  return operation;
}

function validateSystemCategories(categoriesById) {
  const definitionsById = new Map(
    SYSTEM_CATEGORY_DEFS.map((definition) => [definition.id, definition]),
  );

  for (const definition of SYSTEM_CATEGORY_DEFS) {
    const category = categoriesById.get(definition.id);
    if (!category) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_SYSTEM_CATEGORIES,
        `В снимке отсутствует системная категория ${definition.name} (${definition.dir}).`,
        { categoryId: definition.id },
      );
    }

    if (
      !category.isSystem
      || category.name !== definition.name
      || category.dir !== definition.dir
      || category.parentId !== null
      || category.level !== 0
    ) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_SYSTEM_CATEGORIES,
        `Системная категория ${definition.id} повреждена.`,
        { categoryId: definition.id },
      );
    }
  }

  for (const category of categoriesById.values()) {
    if (category.isSystem && !definitionsById.has(category.id)) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_SYSTEM_CATEGORIES,
        'В снимке есть неизвестная системная категория.',
        { categoryId: category.id },
      );
    }

    if (!category.isSystem && definitionsById.has(category.id)) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_SYSTEM_CATEGORIES,
        'Фиксированный ID системной категории занят пользовательской категорией.',
        { categoryId: category.id },
      );
    }
  }
}

function validateCategoryTree(categoriesById, walletsById) {
  for (const category of categoriesById.values()) {
    if (category.lastWalletId !== null && !walletsById.has(category.lastWalletId)) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_REFERENCE,
        'Категория ссылается на несуществующий кошелёк.',
        { categoryId: category.id, walletId: category.lastWalletId },
      );
    }

    if (category.parentId === null) {
      if (category.level !== 0) {
        throw new ValidationError(
          ERROR_CODES.SNAPSHOT_INVALID,
          'У корневой категории уровень должен быть 0.',
          { categoryId: category.id, level: category.level },
        );
      }
    } else {
      const parent = categoriesById.get(category.parentId);
      if (!parent) {
        throw new ValidationError(
          ERROR_CODES.SNAPSHOT_REFERENCE,
          'Категория ссылается на несуществующего родителя.',
          { categoryId: category.id, parentId: category.parentId },
        );
      }
      if (parent.isSystem) {
        throw new ValidationError(
          ERROR_CODES.SNAPSHOT_INVALID,
          'Системная категория не может иметь дочерних категорий.',
          { categoryId: category.id, parentId: parent.id },
        );
      }
      if (category.dir !== parent.dir) {
        throw new ValidationError(
          ERROR_CODES.SNAPSHOT_INVALID,
          'Направление дочерней категории не совпадает с родителем.',
          { categoryId: category.id, parentId: parent.id },
        );
      }
      if (category.level !== parent.level + 1) {
        throw new ValidationError(
          ERROR_CODES.SNAPSHOT_INVALID,
          'Уровень категории не соответствует родителю.',
          { categoryId: category.id, level: category.level },
        );
      }
    }

    if (category.level > MAX_CATEGORY_LEVEL) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_INVALID,
        `Максимальный уровень категории — ${MAX_CATEGORY_LEVEL}.`,
        { categoryId: category.id, level: category.level },
      );
    }

    const seen = new Set();
    let current = category;
    while (current.parentId !== null) {
      if (seen.has(current.id)) {
        throw new ValidationError(
          ERROR_CODES.SNAPSHOT_INVALID,
          'В дереве категорий обнаружен цикл.',
          { categoryId: category.id },
        );
      }
      seen.add(current.id);
      const parent = categoriesById.get(current.parentId);
      if (!parent) {
        throw new ValidationError(
          ERROR_CODES.SNAPSHOT_REFERENCE,
          'Категория ссылается на несуществующего родителя.',
          { categoryId: current.id, parentId: current.parentId },
        );
      }
      current = parent;
    }
  }
}

function validateOperations(operations, walletsById, categoriesById) {
  const transferGroups = new Map();

  for (let index = 0; index < operations.length; index += 1) {
    const operation = operations[index];
    const wallet = walletsById.get(operation.walletId);
    if (!wallet) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_REFERENCE,
        'Операция ссылается на несуществующий кошелёк.',
        { operationId: operation.id, walletId: operation.walletId },
      );
    }

    const category = categoriesById.get(operation.categoryId);
    if (!category) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_REFERENCE,
        'Операция ссылается на несуществующую категорию.',
        { operationId: operation.id, categoryId: operation.categoryId },
      );
    }

    if (operation.dir !== category.dir) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_INVALID,
        'Направление операции не совпадает с направлением категории.',
        { operationId: operation.id, dir: operation.dir, categoryDir: category.dir },
      );
    }

    operation.amount = normalizePositiveAmount(operation.amount, wallet.currency, {
      field: `operations[${index}].amount`,
    });

    if (isTransferCategoryId(category.id)) {
      if (!operation.transferPairId) {
        throw new ValidationError(
          ERROR_CODES.SNAPSHOT_TRANSFER_PAIR,
          'Операция системной категории «Перевод» должна иметь transferPairId.',
          { operationId: operation.id },
        );
      }
    } else if (operation.transferPairId) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_TRANSFER_PAIR,
        'Обычная операция не может иметь transferPairId.',
        { operationId: operation.id },
      );
    }

    if (operation.transferPairId) {
      const group = transferGroups.get(operation.transferPairId) ?? [];
      group.push(operation);
      transferGroups.set(operation.transferPairId, group);
    }
  }

  for (const [transferPairId, group] of transferGroups.entries()) {
    if (group.length !== 2) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_TRANSFER_PAIR,
        'Пара перевода должна состоять ровно из двух операций.',
        { transferPairId, count: group.length },
      );
    }

    const fromOperation = group.find(
      (operation) => operation.dir === '-'
        && operation.categoryId === SYSTEM_CATEGORY_IDS.TRANSFER_OUT,
    );
    const toOperation = group.find(
      (operation) => operation.dir === '+'
        && operation.categoryId === SYSTEM_CATEGORY_IDS.TRANSFER_IN,
    );

    if (!fromOperation || !toOperation) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_TRANSFER_PAIR,
        'В паре перевода отсутствует списание или зачисление.',
        { transferPairId },
      );
    }

    if (fromOperation.walletId === toOperation.walletId) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_TRANSFER_PAIR,
        'Пара перевода ссылается на один и тот же кошелёк.',
        { transferPairId },
      );
    }

    if (fromOperation.datetime !== toOperation.datetime) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_TRANSFER_PAIR,
        'У операций перевода должны совпадать дата и время.',
        { transferPairId },
      );
    }

    const fromWallet = walletsById.get(fromOperation.walletId);
    const toWallet = walletsById.get(toOperation.walletId);
    if (
      fromWallet.currency === toWallet.currency
      && compareAmounts(fromOperation.amount, toOperation.amount, fromWallet.currency) !== 0
    ) {
      throw new ValidationError(
        ERROR_CODES.SNAPSHOT_TRANSFER_PAIR,
        'Для перевода в одной валюте суммы должны совпадать.',
        { transferPairId },
      );
    }
  }

  return transferGroups;
}

function normalizeDataSnapshotInternal(snapshot, now) {
  assertSnapshotEnvelope(snapshot);
  assertArray(snapshot.wallets, 'wallets');
  assertArray(snapshot.categories, 'categories');
  assertArray(snapshot.operations, 'operations');

  if (snapshot.wallets.length === 0) {
    throw new ValidationError(
      ERROR_CODES.SNAPSHOT_DEFAULT_WALLET,
      'В снимке должен быть хотя бы один кошелёк.',
    );
  }

  const normalizedWallets = snapshot.wallets.map(
    (raw, index) => normalizeWallet(raw, index, now),
  );
  const wallets = normalizedWallets.map((item) => item.wallet);
  assertUniqueIds(wallets, 'wallets');

  const defaultCount = wallets.filter((wallet) => wallet.isDefault).length;
  if (defaultCount !== 1) {
    throw new ValidationError(
      ERROR_CODES.SNAPSHOT_DEFAULT_WALLET,
      'В снимке должен быть ровно один кошелёк по умолчанию.',
      { defaultCount },
    );
  }

  const walletsById = new Map(wallets.map((wallet) => [wallet.id, wallet]));

  const categories = snapshot.categories.map(
    (raw, index) => normalizeCategory(raw, index, now),
  );
  assertUniqueIds(categories, 'categories');
  const categoriesById = new Map(
    categories.map((category) => [category.id, category]),
  );

  validateSystemCategories(categoriesById);
  validateCategoryTree(categoriesById, walletsById);

  const operations = snapshot.operations.map(
    (raw, index) => normalizeOperation(raw, index, now),
  );
  assertUniqueIds(operations, 'operations');

  validateOperations(operations, walletsById, categoriesById);

  const totals = new Map(wallets.map((wallet) => [wallet.id, 0]));
  for (const operation of operations) {
    const wallet = walletsById.get(operation.walletId);
    const amountMinor = toMinorUnits(operation.amount, wallet.currency, {
      field: `operations[${operation.id}].amount`,
    });
    const current = totals.get(wallet.id) ?? 0;
    totals.set(
      wallet.id,
      current + (operation.dir === '+' ? amountMinor : -amountMinor),
    );
  }

  let adjustedBalances = 0;
  for (const item of normalizedWallets) {
    const wallet = item.wallet;
    const expectedMinor = totals.get(wallet.id) ?? 0;
    const expected = fromMinorUnits(expectedMinor, wallet.currency);

    if (item.providedMinor !== expectedMinor) {
      adjustedBalances += 1;
      wallet.updatedAt = now;
    }
    wallet.amount = expected;
  }

  return {
    wallets,
    categories,
    operations,
    adjustedBalances,
  };
}

export function normalizeDataSnapshot(snapshot, { nowIso }) {
  return normalizeDataSnapshotInternal(snapshot, nowIso());
}

export function normalizeSettingsObject(raw, { field = 'settings' } = {}) {
  assertPlainObject(raw, {
    field,
    code: ERROR_CODES.SNAPSHOT_INVALID,
    message: 'Настройки должны быть объектом.',
  });

  return {
    defaultCurrency: normalizeCurrency(raw.defaultCurrency, {
      field: `${field}.defaultCurrency`,
      fallback: DEFAULT_CURRENCY,
    }),
    lastSyncTime: raw.lastSyncTime === undefined || raw.lastSyncTime === null
      ? null
      : normalizeDatetime(raw.lastSyncTime, { field: `${field}.lastSyncTime` }),
    driveModifiedTime: raw.driveModifiedTime === undefined || raw.driveModifiedTime === null
      ? null
      : normalizeDatetime(raw.driveModifiedTime, { field: `${field}.driveModifiedTime` }),
    driveSettingsModifiedTime: raw.driveSettingsModifiedTime === undefined
      || raw.driveSettingsModifiedTime === null
      ? null
      : normalizeDatetime(raw.driveSettingsModifiedTime, {
        field: `${field}.driveSettingsModifiedTime`,
      }),
    hasPendingChanges: normalizeBoolean(raw.hasPendingChanges, {
      field: `${field}.hasPendingChanges`,
      label: 'hasPendingChanges',
      fallback: false,
    }),
    driveDataFileId: normalizeOptionalDriveFileId(
      raw.driveDataFileId,
      `${field}.driveDataFileId`,
    ),
    driveSettingsFileId: normalizeOptionalDriveFileId(
      raw.driveSettingsFileId,
      `${field}.driveSettingsFileId`,
    ),
  };
}

function normalizeOptionalDriveFileId(value, field) {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== 'string') {
    throw new ValidationError(
      ERROR_CODES.SNAPSHOT_INVALID,
      'Идентификатор файла Google Диска должен быть строкой.',
      { field },
    );
  }

  const id = value.trim();
  if (id.length === 0 || id.length > 256) {
    throw new ValidationError(
      ERROR_CODES.SNAPSHOT_INVALID,
      'Некорректный идентификатор файла Google Диска.',
      { field },
    );
  }

  return id;
}

export function normalizeSettingsSnapshot(snapshot) {
  assertSnapshotEnvelope(snapshot);
  return normalizeSettingsObject(snapshot.settings, { field: 'settings' });
}

export function normalizeFullBackup(snapshot, { nowIso }) {
  assertSnapshotEnvelope(snapshot);
  const now = nowIso();
  const data = normalizeDataSnapshotInternal(snapshot, now);
  const settings = normalizeSettingsObject(snapshot.settings, { field: 'settings' });

  return {
    data,
    settings,
  };
}
