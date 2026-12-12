import { fromMinorUnits, toMinorUnits } from '../../src/core/money.js';
import { formatBarDate } from './format.js';

const FALLBACK_COLOR = '#607D8B';
const FALLBACK_ICON = '📁';
const DIRECT_KEY = '__direct__';

function pad(value) {
  return String(value).padStart(2, '0');
}

export function localDayKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function localMonthKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function categoryPath(category, categoriesById) {
  const path = [];
  const visited = new Set();
  let current = category;

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    path.unshift(current);
    current = current.parentId ? categoriesById.get(current.parentId) : null;
  }

  return path;
}

export function rootCategory(category, categoriesById) {
  const path = categoryPath(category, categoriesById);
  return path[0] ?? category;
}

function hasChildren(categoryId, categories) {
  return categories.some((category) => category.parentId === categoryId);
}

function addMinor(map, key, minor) {
  map.set(key, (map.get(key) ?? 0) + minor);
}

/**
 * Итоги по валютам для уже отфильтрованной ленты.
 * Переводы и системные категории не учитываются.
 */
export function summarizeFeedItems(items, { categoriesById } = {}) {
  const totals = new Map();

  for (const item of items) {
    if (item.kind !== 'operation') {
      continue;
    }

    const category = categoriesById?.get(item.categoryId);
    if (!category || category.isSystem) {
      continue;
    }

    let minor;
    try {
      minor = toMinorUnits(item.amount, item.currency, { field: 'amount' });
    } catch {
      continue;
    }

    const entry = totals.get(item.currency) ?? {
      currency: item.currency,
      incomeMinor: 0,
      expenseMinor: 0,
    };

    if (item.dir === '+') {
      entry.incomeMinor += minor;
    } else {
      entry.expenseMinor += minor;
    }

    totals.set(item.currency, entry);
  }

  return [...totals.values()]
    .sort((left, right) => left.currency.localeCompare(right.currency))
    .map((entry) => ({
      ...entry,
      income: fromMinorUnits(entry.incomeMinor, entry.currency),
      expense: fromMinorUnits(entry.expenseMinor, entry.currency),
    }));
}

/**
 * Разбивка доходов или расходов по категориям в одной валюте.
 * Без drillPath группирует по корневым категориям, с ним — по следующему уровню.
 */
export function buildCategoryBreakdown(operations, {
  categories,
  categoriesById,
  walletsById,
  currency,
  dir,
  drillPath = [],
} = {}) {
  const totals = new Map();
  let totalMinor = 0;
  const drillCategory = drillPath.length > 0
    ? categoriesById?.get(drillPath[drillPath.length - 1]) ?? null
    : null;

  for (const operation of operations) {
    if (operation.dir !== dir) {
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

    const path = categoryPath(category, categoriesById);

    if (drillPath.length > 0) {
      const matchesPath = drillPath.every((id, index) => path[index]?.id === id);
      if (!matchesPath) {
        continue;
      }
    }

    let minor;
    try {
      minor = toMinorUnits(operation.amount, currency, { field: 'amount' });
    } catch {
      continue;
    }

    let bucketCategory = null;
    if (drillPath.length === 0) {
      bucketCategory = path[0] ?? category;
    } else {
      bucketCategory = path[drillPath.length] ?? null;
    }

    const key = bucketCategory?.id ?? DIRECT_KEY;
    const entry = totals.get(key) ?? {
      key,
      category: bucketCategory,
      name: bucketCategory?.name ?? 'Без подкатегории',
      color: bucketCategory?.color ?? FALLBACK_COLOR,
      icon: bucketCategory?.pic || FALLBACK_ICON,
      minor: 0,
    };

    entry.minor += minor;
    totalMinor += minor;
    totals.set(key, entry);
  }

  const total = fromMinorUnits(totalMinor, currency);
  const items = [...totals.values()]
    .sort((left, right) => right.minor - left.minor)
    .map((entry) => ({
      ...entry,
      amount: fromMinorUnits(entry.minor, currency),
      percent: totalMinor > 0 ? (entry.minor / totalMinor) * 100 : 0,
      hasChildren: Boolean(entry.category && hasChildren(entry.category.id, categories ?? [])),
      drillable: Boolean(entry.category && hasChildren(entry.category.id, categories ?? [])),
    }));

  return {
    total,
    totalMinor,
    items,
    drillCategory,
  };
}

function createDayBuckets(range) {
  const buckets = [];
  const start = new Date(range.fromDate.getFullYear(), range.fromDate.getMonth(), range.fromDate.getDate());
  const end = new Date(range.toDate.getFullYear(), range.toDate.getMonth(), range.toDate.getDate());

  for (let date = start; date <= end; date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)) {
    const copy = new Date(date);
    buckets.push({
      key: localDayKey(copy),
      date: copy,
      label: String(copy.getDate()),
    });
  }

  return buckets;
}

function createMonthBuckets(range) {
  const buckets = [];
  const start = new Date(range.fromDate.getFullYear(), range.fromDate.getMonth(), 1);
  const end = new Date(range.toDate.getFullYear(), range.toDate.getMonth(), 1);

  for (let date = start; date <= end; date = new Date(date.getFullYear(), date.getMonth() + 1, 1)) {
    const copy = new Date(date);
    buckets.push({
      key: localMonthKey(copy),
      date: copy,
      label: formatBarDate(copy),
    });
  }

  return buckets;
}

/**
 * Суммы по дням или месяцам для столбиковой диаграммы.
 */
export function buildBarBuckets(operations, {
  categoriesById,
  walletsById,
  currency,
  dir,
  range,
  mode,
} = {}) {
  const byKey = new Map();
  const buckets = mode === 'month' ? createMonthBuckets(range) : createDayBuckets(range);

  for (const bucket of buckets) {
    bucket.minor = 0;
    byKey.set(bucket.key, bucket);
  }

  for (const operation of operations) {
    if (operation.dir !== dir) {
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

    const date = new Date(operation.datetime);
    if (Number.isNaN(date.getTime())) {
      continue;
    }

    const bucket = byKey.get(mode === 'month' ? localMonthKey(date) : localDayKey(date));
    if (!bucket) {
      continue;
    }

    try {
      bucket.minor += toMinorUnits(operation.amount, currency, { field: 'amount' });
    } catch {
      // Некорректную сумму пропускаем.
    }
  }

  let totalMinor = 0;

  for (const bucket of buckets) {
    totalMinor += bucket.minor;
    bucket.amount = fromMinorUnits(bucket.minor, currency);
  }

  return {
    buckets,
    totalMinor,
    total: fromMinorUnits(totalMinor, currency),
    mode,
  };
}
