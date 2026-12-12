const DAY_MS = 86_400_000;

function pad(value) {
  return String(value).padStart(2, '0');
}

export function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function endOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

function makeRange(fromDate, toDate) {
  const from = startOfDay(fromDate);
  const to = endOfDay(toDate);

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    fromDate: from,
    toDate: to,
    days: Math.round((startOfDay(to) - from) / DAY_MS) + 1,
  };
}

export function currentMonthRange(now = new Date()) {
  return makeRange(
    new Date(now.getFullYear(), now.getMonth(), 1),
    new Date(now.getFullYear(), now.getMonth() + 1, 0),
  );
}

export function previousMonthRange(now = new Date()) {
  return makeRange(
    new Date(now.getFullYear(), now.getMonth() - 1, 1),
    new Date(now.getFullYear(), now.getMonth(), 0),
  );
}

/** Последние 7 дней, включая сегодняшний. */
export function lastWeekRange(now = new Date()) {
  return makeRange(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6), now);
}

export function currentYearRange(now = new Date()) {
  return makeRange(
    new Date(now.getFullYear(), 0, 1),
    new Date(now.getFullYear(), 11, 31),
  );
}

export function parseDateInput(value) {
  if (!value) {
    return null;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toDateInputValue(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function customRange(fromValue, toValue, now = new Date()) {
  const fromDate = parseDateInput(fromValue)
    ?? new Date(now.getFullYear(), now.getMonth(), 1);
  const toDate = parseDateInput(toValue) ?? now;

  return fromDate <= toDate ? makeRange(fromDate, toDate) : makeRange(toDate, fromDate);
}

export function rangeFor(period, { customFrom, customTo } = {}, now = new Date()) {
  switch (period) {
    case 'previous-month':
      return previousMonthRange(now);
    case 'week':
      return lastWeekRange(now);
    case 'year':
      return currentYearRange(now);
    case 'custom':
      return customRange(customFrom, customTo, now);
    case 'current-month':
    default:
      return currentMonthRange(now);
  }
}

export function isInRange(iso, range) {
  return iso >= range.from && iso <= range.to;
}

export function bucketModeForRange(range) {
  return range.days > 60 ? 'month' : 'day';
}
