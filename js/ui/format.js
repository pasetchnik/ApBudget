import { getCurrencyDecimals } from '../../src/core/money.js';

const dateTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
});

const shortDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
});

const monthFormatter = new Intl.DateTimeFormat('ru-RU', {
  month: 'long',
});

const longDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
});

const longDateWithYearFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const monthShortFormatter = new Intl.DateTimeFormat('ru-RU', {
  month: 'short',
});

const monthYearFormatter = new Intl.DateTimeFormat('ru-RU', {
  month: 'short',
  year: 'numeric',
});

export function formatMoney(value, currency, { compact = false } = {}) {
  const amount = Number(value);
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const code = currency || 'RUB';
  const decimals = getCurrencyDecimals(code);

  try {
    const options = compact
      ? {
        style: 'currency',
        currency: code,
        currencyDisplay: 'symbol',
        notation: 'compact',
        maximumFractionDigits: 1,
      }
      : {
        style: 'currency',
        currency: code,
        currencyDisplay: 'symbol',
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      };

    return new Intl.NumberFormat('ru-RU', options).format(safeAmount);
  } catch {
    const fallback = Math.abs(safeAmount).toFixed(decimals);
    return `${safeAmount < 0 ? '-' : ''}${fallback} ${code}`;
  }
}

export function formatAbsoluteMoney(value, currency, options) {
  return formatMoney(Math.abs(Number(value) || 0), currency, options);
}

export function formatSignedMoney(value, currency) {
  const amount = Number(value) || 0;
  const sign = amount > 0 ? '+' : amount < 0 ? '−' : '';
  return `${sign}${formatAbsoluteMoney(amount, currency)}`;
}

export function formatOperationDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayDiff = Math.round((startOfToday - startOfDate) / 86_400_000);
  const time = dateTimeFormatter.format(date);

  if (dayDiff === 0) {
    return `Сегодня, ${time}`;
  }
  if (dayDiff === 1) {
    return `Вчера, ${time}`;
  }
  return `${shortDateFormatter.format(date)}, ${time}`;
}

export function formatMonthLabel(date = new Date()) {
  return `${monthFormatter.format(date)} ${date.getFullYear()}`;
}

export function formatTime(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dateTimeFormatter.format(date);
}

/** Заголовок группы дат в списке операций. */
export function formatDateHeading(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayDiff = Math.round((startOfToday - startOfDate) / 86_400_000);

  if (dayDiff === 0) {
    return 'Сегодня';
  }
  if (dayDiff === 1) {
    return 'Вчера';
  }

  return date.getFullYear() === now.getFullYear()
    ? longDateFormatter.format(date)
    : longDateWithYearFormatter.format(date);
}

/** Короткая подпись даты для оси X столбиков. */
export function formatBarDate(date) {
  return monthShortFormatter.format(date);
}

/** Полная дата выбранного столбца. */
export function formatFullDate(date) {
  return date.getFullYear() === new Date().getFullYear()
    ? longDateFormatter.format(date)
    : longDateWithYearFormatter.format(date);
}

export function formatMonthBucket(date) {
  return monthYearFormatter.format(date);
}

export function formatDateRange(range) {
  const from = range.fromDate;
  const to = range.toDate;

  if (from.getTime() === to.getTime()) {
    return formatFullDate(from);
  }

  return `${longDateFormatter.format(from)} — ${formatFullDate(to)}`;
}

export function monthRange(date = new Date()) {
  const from = new Date(date.getFullYear(), date.getMonth(), 1);
  const next = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  const to = new Date(next.getTime() - 1);
  return {
    from: from.toISOString(),
    to: to.toISOString(),
  };
}

/** Значение для <input type="datetime-local"> в локальной зоне. */
export function toLocalInput(iso) {
  const date = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const pad = (value) => String(value).padStart(2, '0');
  return `${safe.getFullYear()}-${pad(safe.getMonth() + 1)}-${pad(safe.getDate())}T${pad(safe.getHours())}:${pad(safe.getMinutes())}`;
}

/** Преобразует "12,5" или "12.5" в число. */
export function parseAmountInput(value) {
  const text = String(value ?? '')
    .replace(/[\s\u00A0\u202F]/g, '')
    .replace(',', '.');
  if (!text) {
    return Number.NaN;
  }
  return Number(text);
}

export function formatPercent(value) {
  const number = Number(value) || 0;
  return `${number < 10 && number > 0 ? number.toFixed(1) : Math.round(number)}%`;
}

export function pluralize(number, one, few, many) {
  const mod10 = number % 10;
  const mod100 = number % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return one;
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return few;
  }
  return many;
}
