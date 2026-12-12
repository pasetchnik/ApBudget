/**
 * Общие константы схемы ApBudget.
 * Здесь нет работы с IndexedDB — только декларативные данные и лимиты.
 */

export const APP_NAME = 'ApBudget';
export const SCHEMA_VERSION = 1;

export const DB_NAME = 'ap_budget';
export const TEST_DB_NAME = 'ap_budget_test';

export const STORES = Object.freeze({
  META: 'meta',
  SETTINGS: 'settings',
  WALLETS: 'wallets',
  CATEGORIES: 'categories',
  OPERATIONS: 'operations',
});

/** Синглтон настроек хранится с out-of-line ключом. */
export const SETTINGS_KEY = 'app';

export const META_KEYS = Object.freeze({
  SCHEMA_VERSION: 'schemaVersion',
  SEED_VERSION: 'seedVersion',
  INITIALIZED_AT: 'initializedAt',
});

/**
 * Системные категории имеют фиксированные ID, чтобы разные устройства
 * не создавали дубли «Перевод» и «Начальный остаток» при синхронизации.
 */
export const SYSTEM_CATEGORY_IDS = Object.freeze({
  TRANSFER_IN: 'sys-cat-transfer-in',
  TRANSFER_OUT: 'sys-cat-transfer-out',
  OPENING_IN: 'sys-cat-opening-in',
  OPENING_OUT: 'sys-cat-opening-out',
});

export const TRANSFER_CATEGORY_IDS = Object.freeze([
  SYSTEM_CATEGORY_IDS.TRANSFER_IN,
  SYSTEM_CATEGORY_IDS.TRANSFER_OUT,
]);

export const OPENING_CATEGORY_IDS = Object.freeze([
  SYSTEM_CATEGORY_IDS.OPENING_IN,
  SYSTEM_CATEGORY_IDS.OPENING_OUT,
]);

export const DEFAULT_WALLET_ID = 'wallet-default';
export const DEFAULT_CURRENCY = 'RUB';
export const MAX_CATEGORY_LEVEL = 2;
export const MAX_AMOUNT = 1_000_000_000_000;

export const LIMITS = Object.freeze({
  id: 64,
  walletName: 60,
  categoryName: 80,
  operationName: 200,
  comment: 1000,
  pic: 32,
});

export const DEFAULT_CATEGORY_COLOR = '#607D8B';
export const DEFAULT_CATEGORY_PIC = '📁';

/**
 * Количество знаков после запятой для известных валют.
 * Для любого другого валидного ISO-4217 кода используется 2 знака.
 */
export const CURRENCY_DECIMALS = Object.freeze({
  RUB: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  CNY: 2,
  KZT: 2,
  UAH: 2,
  GEL: 2,
  THB: 2,
  TRY: 2,
  VND: 0,
  JPY: 0,
  KRW: 0,
  CLP: 0,
  ISK: 0,
  PYG: 0,
  UGX: 0,
  RWF: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  BIF: 0,
  DJF: 0,
  GNF: 0,
  KMF: 0,
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
});

export const CURRENCY_SYMBOLS = Object.freeze({
  RUB: '₽',
  USD: '$',
  EUR: '€',
  GBP: '£',
  CNY: '¥',
  JPY: '¥',
  KRW: '₩',
  VND: '₫',
  KZT: '₸',
  UAH: '₴',
  GEL: '₾',
  THB: '฿',
  TRY: '₺',
  KWD: 'د.ك',
  BHD: '.د.ب',
  OMR: 'ر.ع.',
});

/** Популярные валюты для будущего выпадающего списка в настройках. */
export const COMMON_CURRENCIES = Object.freeze([
  'RUB',
  'USD',
  'EUR',
  'VND',
  'KZT',
  'UAH',
  'GEL',
  'THB',
  'TRY',
  'CNY',
  'GBP',
  'JPY',
  'KRW',
]);

/**
 * Системные категории. Для «Начального остатка» нужны две записи:
 * одна для положительного, одна для отрицательного остатка, потому что
 * у категории есть только одно направление dir.
 */
export const SYSTEM_CATEGORY_DEFS = Object.freeze([
  {
    id: SYSTEM_CATEGORY_IDS.TRANSFER_OUT,
    name: 'Перевод',
    dir: '-',
    color: '#607D8B',
    pic: '🔁',
    kind: 'transfer',
  },
  {
    id: SYSTEM_CATEGORY_IDS.TRANSFER_IN,
    name: 'Перевод',
    dir: '+',
    color: '#607D8B',
    pic: '🔁',
    kind: 'transfer',
  },
  {
    id: SYSTEM_CATEGORY_IDS.OPENING_OUT,
    name: 'Начальный остаток',
    dir: '-',
    color: '#795548',
    pic: '🏦',
    kind: 'opening',
  },
  {
    id: SYSTEM_CATEGORY_IDS.OPENING_IN,
    name: 'Начальный остаток',
    dir: '+',
    color: '#795548',
    pic: '🏦',
    kind: 'opening',
  },
]);

/** Пользовательские категории, создаваемые при первом запуске. */
export const SEED_USER_CATEGORIES = Object.freeze([
  { name: 'Продукты', dir: '-', color: '#4CAF50', pic: '🛒' },
  { name: 'Транспорт', dir: '-', color: '#2196F3', pic: '🚌' },
  { name: 'Жилье', dir: '-', color: '#FF9800', pic: '🏠' },
  { name: 'Платежи', dir: '-', color: '#9C27B0', pic: '💳' },
  { name: 'Зарплата', dir: '+', color: '#009688', pic: '💼' },
]);

export function isTransferCategoryId(id) {
  return TRANSFER_CATEGORY_IDS.includes(id);
}

export function isOpeningCategoryId(id) {
  return OPENING_CATEGORY_IDS.includes(id);
}

export function isSystemCategoryId(id) {
  return isTransferCategoryId(id) || isOpeningCategoryId(id);
}
