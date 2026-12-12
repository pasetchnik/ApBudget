import { assert } from './harness.js';
import {
  createBudgetApp,
  deleteDatabase,
  TEST_DB_NAME,
} from '../src/index.js';

export function makeClock(start = Date.UTC(2026, 0, 1, 12, 0, 0)) {
  let time = start;
  return () => {
    const date = new Date(time);
    time += 1000;
    return date;
  };
}

/** Каждый тест получает чистую тестовую БД и свой детерминированный clock. */
export async function withApp(fn) {
  await deleteDatabase(TEST_DB_NAME);
  const app = await createBudgetApp({
    dbName: TEST_DB_NAME,
    clock: makeClock(),
  });

  try {
    await fn(app);
  } finally {
    app.close();
  }
}

export async function seedCategory(app, name, dir) {
  const categories = await app.categories.list();
  const category = categories.find((item) => (
    item.name === name && (dir === undefined || item.dir === dir)
  ));
  assert(category, `Категория ${name} не найдена`);
  return category;
}
