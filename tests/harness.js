const tests = [];

export function test(name, fn) {
  tests.push({ name, fn });
}

export function getTests() {
  return [...tests];
}

function format(value) {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (value === undefined) {
    return 'undefined';
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function assert(condition, message = 'Ожидалось истинное значение.') {
  if (!condition) {
    throw new Error(message);
  }
}

export function assertEqual(actual, expected, message = 'Значения не совпадают.') {
  if (!Object.is(actual, expected)) {
    throw new Error(`${message}\nОжидалось: ${format(expected)}\nПолучено: ${format(actual)}`);
  }
}

export function assertNotEqual(actual, expected, message = 'Значения не должны совпадать.') {
  if (Object.is(actual, expected)) {
    throw new Error(`${message}\nЗначение: ${format(actual)}`);
  }
}

export function assertDeepEqual(actual, expected, message = 'Объекты не совпадают.') {
  const actualText = JSON.stringify(actual);
  const expectedText = JSON.stringify(expected);
  if (actualText !== expectedText) {
    throw new Error(`${message}\nОжидалось: ${expectedText}\nПолучено: ${actualText}`);
  }
}

export async function assertRejects(fn, expectedCode, message = 'Ожидалась ошибка.') {
  try {
    await fn();
  } catch (error) {
    if (expectedCode !== undefined && error?.code !== expectedCode) {
      throw new Error(
        `${message}\nОжидался код: ${expectedCode}\nПолучен: ${error?.code ?? 'none'} — ${error?.message ?? error}`,
      );
    }
    return error;
  }

  throw new Error(`${message}\nОжидался код: ${expectedCode ?? 'любой'}, но ошибки не было.`);
}

export async function runTests({ onUpdate } = {}) {
  const results = [];

  for (let index = 0; index < tests.length; index += 1) {
    const item = tests[index];
    const startedAt = performance.now();

    try {
      await item.fn();
      results.push({
        name: item.name,
        ok: true,
        duration: performance.now() - startedAt,
      });
    } catch (error) {
      results.push({
        name: item.name,
        ok: false,
        duration: performance.now() - startedAt,
        error,
      });
    }

    onUpdate?.({
      results: [...results],
      current: index + 1,
      total: tests.length,
    });
  }

  return results;
}
