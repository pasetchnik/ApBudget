import {
  assertEqual,
  assertNotEqual,
  assertRejects,
  test,
} from './harness.js';
import {
  ERROR_CODES,
  SYSTEM_CATEGORY_IDS,
} from '../src/index.js';
import { seedCategory, withApp } from './helpers.js';

test('Категории: дерево, уровни, перемещение и запреты', async () => {
  await withApp(async (app) => {
    const wallet = (await app.wallets.list())[0];

    const food = await app.categories.create({ name: 'Еда', dir: '-' });
    assertEqual(food.level, 0);
    assertEqual(food.isSystem, false);
    assertEqual(food.parentId, null);

    // Одинаковые названия разрешены.
    const duplicate = await app.categories.create({ name: 'Еда', dir: '-' });
    assertNotEqual(duplicate.id, food.id);

    const fastFood = await app.categories.create({
      name: 'Фастфуд',
      parentId: food.id,
    });
    assertEqual(fastFood.level, 1);
    assertEqual(fastFood.dir, '-');

    await assertRejects(
      () => app.categories.create({
        name: 'Кофе',
        parentId: food.id,
        dir: '+',
      }),
      ERROR_CODES.CATEGORY_DIR_MISMATCH,
    );

    const coffee = await app.categories.create({
      name: 'Кофе',
      parentId: fastFood.id,
    });
    assertEqual(coffee.level, 2);

    await assertRejects(
      () => app.categories.create({
        name: 'Слишком глубоко',
        parentId: coffee.id,
      }),
      ERROR_CODES.CATEGORY_MAX_DEPTH,
    );

    await assertRejects(
      () => app.categories.create({
        name: 'Дочерняя перевода',
        parentId: SYSTEM_CATEGORY_IDS.TRANSFER_OUT,
        dir: '-',
      }),
      ERROR_CODES.CATEGORY_PARENT_SYSTEM,
    );

    await assertRejects(
      () => app.categories.update(food.id, { dir: '+' }),
      ERROR_CODES.CATEGORY_DIR_IMMUTABLE,
    );
    await assertRejects(
      () => app.categories.update(food.id, { level: 2 }),
      ERROR_CODES.CATEGORY_LEVEL_IMMUTABLE,
    );
    await assertRejects(
      () => app.categories.update(food.id, { isSystem: true }),
      ERROR_CODES.CATEGORY_IS_SYSTEM_IMMUTABLE,
    );

    await assertRejects(
      () => app.categories.update(food.id, { parentId: coffee.id }),
      ERROR_CODES.CATEGORY_CYCLE,
    );

    await assertRejects(
      () => app.categories.delete(food.id),
      ERROR_CODES.CATEGORY_HAS_CHILDREN,
    );

    await assertRejects(
      () => app.categories.delete(SYSTEM_CATEGORY_IDS.TRANSFER_OUT),
      ERROR_CODES.CATEGORY_SYSTEM,
    );
    await assertRejects(
      () => app.categories.update(SYSTEM_CATEGORY_IDS.TRANSFER_IN, { name: 'X' }),
      ERROR_CODES.CATEGORY_SYSTEM,
    );

    await assertRejects(
      () => app.categories.update(food.id, { lastWalletId: 'missing-wallet' }),
      ERROR_CODES.WALLET_NOT_FOUND,
    );
    await assertRejects(
      () => app.categories.update(food.id, {
        lastWalletId: wallet.id,
        unknown: 1,
      }),
      ERROR_CODES.UNKNOWN_FIELD,
    );

    // Перемещение вверх пересчитывает уровни всех потомков.
    const moved = await app.categories.update(fastFood.id, { parentId: null });
    assertEqual(moved.level, 0);
    assertEqual(moved.parentId, null);
    assertEqual((await app.categories.get(coffee.id)).level, 1);
    assertEqual((await app.categories.get(coffee.id)).parentId, fastFood.id);

    // И обратно вниз.
    const movedBack = await app.categories.update(fastFood.id, {
      parentId: food.id,
    });
    assertEqual(movedBack.level, 1);
    assertEqual((await app.categories.get(coffee.id)).level, 2);

    // Удалить категорию с операциями нельзя.
    await app.operations.create({
      walletId: wallet.id,
      categoryId: coffee.id,
      dir: '-',
      amount: 5,
    });
    await assertRejects(
      () => app.categories.delete(coffee.id),
      ERROR_CODES.CATEGORY_HAS_OPERATIONS,
    );

    // Лист без операций удаляется.
    const hobbies = await app.categories.create({ name: 'Хобби', dir: '-' });
    const deleted = await app.categories.delete(hobbies.id);
    assertEqual(deleted.id, hobbies.id);
    assertEqual(await app.categories.get(hobbies.id), null);

    // lastWalletId проставляется операциями и сохраняется при правке.
    const products = await seedCategory(app, 'Продукты');
    await app.operations.create({
      walletId: wallet.id,
      categoryId: products.id,
      dir: '-',
      amount: 7,
    });
    assertEqual((await app.categories.get(products.id)).lastWalletId, wallet.id);
    const renamed = await app.categories.update(products.id, { name: 'Еда и продукты' });
    assertEqual(renamed.name, 'Еда и продукты');
    assertEqual(renamed.lastWalletId, wallet.id);

    const levelTwo = await app.categories.list({ level: 2 });
    assertEqual(levelTwo.length, 1);
    assertEqual(levelTwo[0].id, coffee.id);
    const expenses = await app.categories.list({ dir: '-', isSystem: false });
    assertEqual(expenses.length, 8, '4 стартовых + Еда, Еда, Фастфуд, Кофе');
  });
});
