import { fromMinorUnits, toMinorUnits } from '../../src/core/money.js';
import { rootCategory } from './analytics.js';
import { formatOperationDate } from './format.js';

export function indexById(items) {
  return new Map(items.map((item) => [item.id, item]));
}

/** Дерево категорий в порядке обхода с отступами. */
export function buildCategoryRows(categories, { dir, includeSystem = false } = {}) {
  const filtered = categories.filter((category) => (
    (dir === undefined || category.dir === dir)
    && (includeSystem || !category.isSystem)
  ));
  const byParent = new Map();

  for (const category of filtered) {
    const key = category.parentId ?? null;
    const list = byParent.get(key) ?? [];
    list.push(category);
    byParent.set(key, list);
  }

  for (const list of byParent.values()) {
    list.sort((left, right) => left.name.localeCompare(right.name, 'ru'));
  }

  const rows = [];
  const visited = new Set();

  function walk(parentId, depth) {
    for (const category of byParent.get(parentId) ?? []) {
      if (visited.has(category.id)) {
        continue;
      }
      visited.add(category.id);
      rows.push({ category, depth });
      walk(category.id, depth + 1);
    }
  }

  walk(null, 0);

  // На случай повреждённого дерева: показываем осиротевшие категории.
  for (const category of filtered) {
    if (!visited.has(category.id)) {
      rows.push({ category, depth: 0 });
    }
  }

  return rows;
}

export function collectDescendantIds(categories, categoryId) {
  const result = new Set();
  const stack = [categoryId];

  while (stack.length > 0) {
    const current = stack.pop();
    for (const category of categories) {
      if (category.parentId === current && !result.has(category.id)) {
        result.add(category.id);
        stack.push(category.id);
      }
    }
  }

  return result;
}

export function categoryParentOptions(categories, {
  dir,
  excludeId = null,
  maxLevel = 2,
} = {}) {
  const excluded = excludeId ? collectDescendantIds(categories, excludeId) : new Set();

  return buildCategoryRows(categories, { dir, includeSystem: false })
    .filter(({ category }) => (
      category.level < maxLevel
      && category.id !== excludeId
      && !excluded.has(category.id)
    ));
}

export function categoryPickerRows(categories, dir) {
  return buildCategoryRows(categories, { includeSystem: true })
    .filter(({ category }) => category.dir === dir);
}

function collectTransferGroups(operations) {
  const groups = new Map();
  for (const operation of operations) {
    if (!operation.transferPairId) {
      continue;
    }
    const group = groups.get(operation.transferPairId) ?? [];
    group.push(operation);
    groups.set(operation.transferPairId, group);
  }
  return groups;
}

/**
 * Плоский список для ленты: переводы схлопываются в одну строку.
 */
export function toFeedItems(operations, {
  walletsById,
  categoriesById,
  limit,
} = {}) {
  const transferGroups = collectTransferGroups(operations);
  const seenPairs = new Set();
  const items = [];

  for (const operation of operations) {
    const wallet = walletsById?.get(operation.walletId);
    let item = null;

    if (operation.transferPairId) {
      if (seenPairs.has(operation.transferPairId)) {
        continue;
      }
      seenPairs.add(operation.transferPairId);

      const group = transferGroups.get(operation.transferPairId) ?? [operation];
      const outOperation = group.find((entry) => entry.dir === '-') ?? operation;
      const inOperation = group.find((entry) => entry.dir === '+') ?? null;
      const fromWallet = walletsById?.get(outOperation.walletId);
      const toWallet = inOperation ? walletsById?.get(inOperation.walletId) : null;

      item = {
        kind: 'transfer',
        id: operation.transferPairId,
        pairId: operation.transferPairId,
        dir: '-',
        amount: outOperation.amount,
        currency: fromWallet?.currency ?? wallet?.currency ?? 'RUB',
        icon: '🔁',
        color: '#607D8B',
        name: outOperation.name || 'Перевод',
        subtitle: `${fromWallet?.name ?? 'Кошелёк'} → ${toWallet?.name ?? 'Кошелёк'} · ${formatOperationDate(outOperation.datetime)}`,
        datetime: outOperation.datetime,
        walletName: `${fromWallet?.name ?? 'Кошелёк'} → ${toWallet?.name ?? 'Кошелёк'}`,
        walletIds: [outOperation.walletId, inOperation?.walletId].filter(Boolean),
      };
    } else {
      const category = categoriesById?.get(operation.categoryId);
      item = {
        kind: 'operation',
        id: operation.id,
        opId: operation.id,
        dir: operation.dir,
        amount: operation.amount,
        currency: wallet?.currency ?? 'RUB',
        icon: category?.pic || '📁',
        color: category?.color || '#607D8B',
        name: operation.name || category?.name || 'Операция',
        subtitle: `${wallet?.name ?? 'Кошелёк'} · ${formatOperationDate(operation.datetime)}`,
        datetime: operation.datetime,
        walletName: wallet?.name ?? 'Кошелёк',
        categoryId: operation.categoryId,
        walletId: operation.walletId,
        walletIds: [operation.walletId],
        comment: operation.comment,
      };
    }

    items.push(item);

    if (limit !== undefined && items.length >= limit) {
      break;
    }
  }

  return items;
}

/**
 * Расходы за период в одной валюте, сгруппированные по категориям.
 * Системные категории (переводы и начальный остаток) не считаются расходом.
 */
export function summarizeExpenses(operations, {
  categoriesById,
  walletsById,
  currency,
  maxSlices = 4,
} = {}) {
  const totals = new Map();
  let totalMinor = 0;

  for (const operation of operations) {
    if (operation.dir !== '-') {
      continue;
    }

    const wallet = walletsById?.get(operation.walletId);
    if (!wallet || wallet.currency !== currency) {
      continue;
    }

    const category = categoriesById?.get(operation.categoryId);
    if (!category || category.isSystem) {
      continue;
    }

    let minor;
    try {
      minor = toMinorUnits(operation.amount, currency, { field: 'amount' });
    } catch {
      continue;
    }

    totalMinor += minor;
    const root = rootCategory(category, categoriesById);
    const entry = totals.get(root.id) ?? {
      category: root,
      name: root.name,
      color: root.color,
      minor: 0,
    };
    entry.minor += minor;
    totals.set(root.id, entry);
  }

  const total = fromMinorUnits(totalMinor, currency);
  const sorted = [...totals.values()].sort((left, right) => right.minor - left.minor);

  let items = sorted;
  if (sorted.length > maxSlices) {
    const head = sorted.slice(0, maxSlices);
    const rest = sorted.slice(maxSlices);
    const restMinor = rest.reduce((sum, entry) => sum + entry.minor, 0);
    head.push({
      category: null,
      name: 'Другое',
      color: '#8B93A7',
      minor: restMinor,
    });
    items = head;
  }

  return {
    total,
    totalMinor,
    items: items.map((entry) => ({
      category: entry.category,
      name: entry.name,
      color: entry.color,
      amount: fromMinorUnits(entry.minor, currency),
      percent: totalMinor > 0 ? (entry.minor / totalMinor) * 100 : 0,
    })),
  };
}
