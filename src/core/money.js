import {
  CURRENCY_DECIMALS,
  CURRENCY_SYMBOLS,
  MAX_AMOUNT,
} from '../db/schema.js';
import {
  ERROR_CODES,
  ValidationError,
} from './errors.js';

const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export function normalizeCurrency(value, { field = 'currency', fallback } = {}) {
  let candidate = value;

  if (candidate === null || candidate === undefined || candidate === '') {
    if (fallback !== undefined) {
      candidate = fallback;
    } else {
      throw new ValidationError(
        ERROR_CODES.INVALID_CURRENCY,
        'Валюта обязательна.',
        { field },
      );
    }
  }

  if (typeof candidate !== 'string') {
    throw new ValidationError(
      ERROR_CODES.INVALID_CURRENCY,
      'Код валюты должен быть строкой из трёх латинских букв.',
      { field },
    );
  }

  const currency = candidate.trim().toUpperCase();
  if (!CURRENCY_PATTERN.test(currency)) {
    throw new ValidationError(
      ERROR_CODES.INVALID_CURRENCY,
      'Код валюты должен состоять из трёх латинских букв, например RUB.',
      { field },
    );
  }

  return currency;
}

export function getCurrencyDecimals(currency) {
  return CURRENCY_DECIMALS[currency] ?? 2;
}

export function getCurrencySymbol(currency) {
  return CURRENCY_SYMBOLS[currency] ?? currency;
}

function expandExponential(value) {
  const text = String(value);
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(text);
  if (!match) {
    return text;
  }

  const [, sign, integerPart, fractionPart = '', exponentText] = match;
  const exponent = Number(exponentText);
  const digits = `${integerPart}${fractionPart}`;
  const point = integerPart.length + exponent;

  if (point <= 0) {
    return `${sign}0.${'0'.repeat(-point)}${digits}`;
  }
  if (point >= digits.length) {
    return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  }
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

function countDecimalPlaces(value) {
  const text = expandExponential(Math.abs(value));
  const dot = text.indexOf('.');
  if (dot === -1) {
    return 0;
  }
  return text.slice(dot + 1).replace(/0+$/, '').length;
}

/**
 * Переводит десятичную сумму в целые минорные единицы валюты.
 * Лишние знаки после запятой не округляются молча, а отклоняются.
 */
export function toMinorUnits(value, currency, { field = 'amount' } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ValidationError(
      ERROR_CODES.INVALID_AMOUNT,
      'Сумма должна быть конечным числом.',
      { field },
    );
  }

  if (Math.abs(value) > MAX_AMOUNT) {
    throw new ValidationError(
      ERROR_CODES.AMOUNT_TOO_LARGE,
      `Сумма не может превышать ${MAX_AMOUNT}.`,
      { field, max: MAX_AMOUNT },
    );
  }

  const decimals = getCurrencyDecimals(currency);
  const actualDecimals = countDecimalPlaces(value);

  if (actualDecimals > decimals) {
    throw new ValidationError(
      ERROR_CODES.AMOUNT_PRECISION,
      `Для валюты ${currency} допустимо не более ${decimals} знаков после запятой.`,
      { field, currency, decimals },
    );
  }

  const factor = 10 ** decimals;
  return Math.round(value * factor);
}

export function fromMinorUnits(minorUnits, currency) {
  const factor = 10 ** getCurrencyDecimals(currency);
  const value = minorUnits / factor;
  return value === 0 ? 0 : value;
}

export function normalizeAmount(value, currency, options = {}) {
  return fromMinorUnits(toMinorUnits(value, currency, options), currency);
}

export function normalizePositiveAmount(value, currency, options = {}) {
  const normalized = normalizeAmount(value, currency, options);
  if (normalized <= 0) {
    throw new ValidationError(
      ERROR_CODES.AMOUNT_NOT_POSITIVE,
      'Сумма операции должна быть больше нуля.',
      { field: options.field ?? 'amount' },
    );
  }
  return normalized;
}

export function addAmounts(left, right, currency) {
  return fromMinorUnits(
    toMinorUnits(left, currency, { field: 'left' })
      + toMinorUnits(right, currency, { field: 'right' }),
    currency,
  );
}

export function subtractAmounts(left, right, currency) {
  return fromMinorUnits(
    toMinorUnits(left, currency, { field: 'left' })
      - toMinorUnits(right, currency, { field: 'right' }),
    currency,
  );
}

export function sumAmounts(values, currency) {
  const total = values.reduce(
    (sum, value) => sum + toMinorUnits(value, currency, { field: 'amount' }),
    0,
  );
  return fromMinorUnits(total, currency);
}

export function compareAmounts(left, right, currency) {
  const leftMinor = toMinorUnits(left, currency, { field: 'left' });
  const rightMinor = toMinorUnits(right, currency, { field: 'right' });
  if (leftMinor === rightMinor) {
    return 0;
  }
  return leftMinor < rightMinor ? -1 : 1;
}
