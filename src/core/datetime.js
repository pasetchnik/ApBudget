import { ERROR_CODES, ValidationError } from './errors.js';

/**
 * Приводит дату/время к UTC ISO-строке.
 * Строки без часового пояса интерпретируются браузером как локальное время.
 */
export function normalizeDatetime(value, { field = 'datetime', fallback } = {}) {
  let candidate = value;

  if (candidate === null || candidate === undefined || candidate === '') {
    if (fallback !== undefined) {
      candidate = fallback;
    } else {
      throw new ValidationError(
        ERROR_CODES.INVALID_DATETIME,
        'Дата и время обязательны.',
        { field },
      );
    }
  }

  let date;
  if (candidate instanceof Date) {
    date = new Date(candidate.getTime());
  } else if (typeof candidate === 'string') {
    date = new Date(candidate);
  } else {
    throw new ValidationError(
      ERROR_CODES.INVALID_DATETIME,
      'Дата и время должны быть строкой ISO 8601 или Date.',
      { field },
    );
  }

  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(
      ERROR_CODES.INVALID_DATETIME,
      'Некорректная дата и время.',
      { field },
    );
  }

  return date.toISOString();
}

export function nowIso(clock = () => new Date()) {
  return normalizeDatetime(clock(), { field: 'now' });
}

export function isValidDatetime(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
}
