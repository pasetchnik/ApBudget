import {
  LIMITS,
  MAX_CATEGORY_LEVEL,
  STORES,
} from '../db/schema.js';
import {
  ConflictError,
  ERROR_CODES,
  IntegrityError,
  NotFoundError,
  ValidationError,
} from '../core/errors.js';
import { newId, validateId } from '../core/ids.js';
import {
  assertCreateShape,
  assertPatchShape,
  normalizeBoolean,
  normalizeColor,
  normalizeDir,
  normalizeLevel,
  normalizeOptionalIdField,
  normalizePic,
  normalizeRequiredString,
} from '../core/validation.js';

function normalizeCategoryName(value) {
  return normalizeRequiredString(value, {
    field: 'name',
    label: 'Название категории',
    max: LIMITS.categoryName,
  });
}

function sortCategories(categories) {
  return [...categories].sort((left, right) => (
    left.level - right.level
    || left.createdAt.localeCompare(right.createdAt)
    || left.id.localeCompare(right.id)
  ));
}

function childrenByParent(categories) {
  const map = new Map();
  for (const category of categories) {
    if (category.parentId === null) {
      continue;
    }
    const list = map.get(category.parentId) ?? [];
    list.push(category);
    map.set(category.parentId, list);
  }
  return map;
}

function collectDescendants(categories, rootId) {
  const map = childrenByParent(categories);
  const result = [];
  const seen = new Set();
  const stack = [...(map.get(rootId) ?? [])];

  while (stack.length > 0) {
    const category = stack.pop();
    if (seen.has(category.id)) {
      throw new IntegrityError(
        ERROR_CODES.CATEGORY_CYCLE,
        'В дереве категорий обнаружен цикл.',
        { categoryId: category.id },
      );
    }
    seen.add(category.id);
    result.push(category);
    stack.push(...(map.get(category.id) ?? []));
  }

  return result;
}

function assertNoCycle(categoriesById, categoryId, newParentId) {
  const seen = new Set();
  let current = newParentId;

  while (current !== null && current !== undefined) {
    if (current === categoryId) {
      throw new ConflictError(
        ERROR_CODES.CATEGORY_CYCLE,
        'Нельзя переместить категорию внутрь её собственного поддерева.',
        { categoryId, parentId: newParentId },
      );
    }

    if (seen.has(current)) {
      throw new IntegrityError(
        ERROR_CODES.CATEGORY_CYCLE,
        'В дереве категорий обнаружен цикл.',
        { categoryId: current },
      );
    }
    seen.add(current);

    const parent = categoriesById.get(current);
    if (!parent) {
      throw new IntegrityError(
        ERROR_CODES.DATA_INTEGRITY,
        'Категория ссылается на несуществующего родителя.',
        { categoryId: current },
      );
    }
    current = parent.parentId;
  }
}

async function ensureWalletExists(tx, walletId) {
  if (walletId === null) {
    return;
  }
  const wallet = await tx.get(STORES.WALLETS, walletId);
  if (!wallet) {
    throw new NotFoundError(
      ERROR_CODES.WALLET_NOT_FOUND,
      'Кошелёк для lastWalletId не найден.',
      { walletId },
    );
  }
}

export function createCategoriesRepository(database, { nowIso }) {
  return {
    async list(filters = {}) {
      if (typeof filters !== 'object' || filters === null || Array.isArray(filters)) {
        throw new ValidationError(
          ERROR_CODES.VALIDATION_ERROR,
          'Фильтры категорий должны быть объектом.',
          { field: 'filters' },
        );
      }

      const dir = filters.dir === undefined ? undefined : normalizeDir(filters.dir);
      const level = filters.level === undefined
        ? undefined
        : normalizeLevel(filters.level);
      const isSystem = filters.isSystem === undefined
        ? undefined
        : normalizeBoolean(filters.isSystem, {
          field: 'isSystem',
          label: 'isSystem',
        });
      const parentId = filters.parentId === undefined
        ? undefined
        : normalizeOptionalIdField(filters.parentId, { field: 'parentId' });

      return database.run([STORES.CATEGORIES], 'readonly', async (tx) => {
        const categories = await tx.getAll(STORES.CATEGORIES);
        const filtered = categories.filter((category) => (
          (dir === undefined || category.dir === dir)
          && (level === undefined || category.level === level)
          && (isSystem === undefined || category.isSystem === isSystem)
          && (parentId === undefined || category.parentId === parentId)
        ));
        return sortCategories(filtered);
      });
    },

    async get(id) {
      const categoryId = validateId(id, 'categoryId');
      return database.run([STORES.CATEGORIES], 'readonly', async (tx) => {
        return (await tx.get(STORES.CATEGORIES, categoryId)) ?? null;
      });
    },

    async create(input) {
      assertCreateShape(
        input,
        ['name', 'parentId', 'dir', 'color', 'pic', 'lastWalletId'],
        { entityName: 'категории' },
      );

      const name = normalizeCategoryName(input.name);
      const parentId = normalizeOptionalIdField(input.parentId, {
        field: 'parentId',
      });

      return database.run(
        [STORES.CATEGORIES, STORES.WALLETS],
        'readwrite',
        async (tx) => {
          let level = 0;
          let dir;

          if (parentId === null) {
            dir = normalizeDir(input.dir);
          } else {
            const parent = await tx.get(STORES.CATEGORIES, parentId);
            if (!parent) {
              throw new NotFoundError(
                ERROR_CODES.CATEGORY_NOT_FOUND,
                'Родительская категория не найдена.',
                { parentId },
              );
            }
            if (parent.isSystem) {
              throw new ConflictError(
                ERROR_CODES.CATEGORY_PARENT_SYSTEM,
                'Системная категория не может иметь дочерних категорий.',
                { parentId },
              );
            }
            if (parent.level >= MAX_CATEGORY_LEVEL) {
              throw new ConflictError(
                ERROR_CODES.CATEGORY_MAX_DEPTH,
                `Максимальная вложенность категорий — ${MAX_CATEGORY_LEVEL + 1} уровня.`,
                { parentId, maxLevel: MAX_CATEGORY_LEVEL },
              );
            }

            if (input.dir !== undefined) {
              const requestedDir = normalizeDir(input.dir);
              if (requestedDir !== parent.dir) {
                throw new ConflictError(
                  ERROR_CODES.CATEGORY_DIR_MISMATCH,
                  'Направление дочерней категории должно совпадать с родительской.',
                  { parentId, parentDir: parent.dir, dir: requestedDir },
                );
              }
            }

            dir = parent.dir;
            level = parent.level + 1;
          }

          const color = normalizeColor(input.color, { field: 'color' });
          const pic = normalizePic(input.pic, { field: 'pic' });
          const lastWalletId = normalizeOptionalIdField(input.lastWalletId, {
            field: 'lastWalletId',
          });
          await ensureWalletExists(tx, lastWalletId);

          const now = nowIso();
          const category = {
            id: newId(),
            name,
            parentId,
            level,
            dir,
            color,
            pic,
            lastWalletId,
            isSystem: false,
            createdAt: now,
            updatedAt: now,
          };

          await tx.put(STORES.CATEGORIES, category);
          return category;
        },
      );
    },

    async update(id, patch) {
      const categoryId = validateId(id, 'categoryId');

      return database.run(
        [STORES.CATEGORIES, STORES.WALLETS],
        'readwrite',
        async (tx) => {
          const category = await tx.get(STORES.CATEGORIES, categoryId);
          if (!category) {
            throw new NotFoundError(
              ERROR_CODES.CATEGORY_NOT_FOUND,
              'Категория не найдена.',
              { categoryId },
            );
          }

          if (category.isSystem) {
            throw new ConflictError(
              ERROR_CODES.CATEGORY_SYSTEM,
              'Системную категорию нельзя изменять.',
              { categoryId },
            );
          }

          assertPatchShape(
            category,
            patch,
            ['name', 'parentId', 'color', 'pic', 'lastWalletId', 'dir', 'level', 'isSystem'],
            { entityName: 'категории' },
          );

          if (patch.dir !== undefined) {
            const dir = normalizeDir(patch.dir);
            if (dir !== category.dir) {
              throw new ConflictError(
                ERROR_CODES.CATEGORY_DIR_IMMUTABLE,
                'Направление категории нельзя изменить после создания.',
                { categoryId, dir: category.dir },
              );
            }
          }

          if (patch.level !== undefined && patch.level !== category.level) {
            throw new ConflictError(
              ERROR_CODES.CATEGORY_LEVEL_IMMUTABLE,
              'Уровень категории рассчитывается автоматически.',
              { categoryId, level: category.level },
            );
          }

          if (patch.isSystem !== undefined && patch.isSystem !== category.isSystem) {
            throw new ConflictError(
              ERROR_CODES.CATEGORY_IS_SYSTEM_IMMUTABLE,
              'Признак системной категории нельзя изменить.',
              { categoryId },
            );
          }

          const now = nowIso();
          const updated = { ...category };

          if (patch.name !== undefined) {
            updated.name = normalizeCategoryName(patch.name);
          }

          if (patch.color !== undefined) {
            updated.color = normalizeColor(patch.color, { field: 'color' });
          }

          if (patch.pic !== undefined) {
            updated.pic = normalizePic(patch.pic, { field: 'pic' });
          }

          if (patch.lastWalletId !== undefined) {
            const lastWalletId = normalizeOptionalIdField(patch.lastWalletId, {
              field: 'lastWalletId',
            });
            await ensureWalletExists(tx, lastWalletId);
            updated.lastWalletId = lastWalletId;
          }

          if (patch.parentId !== undefined) {
            const newParentId = normalizeOptionalIdField(patch.parentId, {
              field: 'parentId',
            });

            if (newParentId !== category.parentId) {
              const categories = await tx.getAll(STORES.CATEGORIES);
              const categoriesById = new Map(
                categories.map((item) => [item.id, item]),
              );

              let newLevel = 0;

              if (newParentId !== null) {
                const newParent = categoriesById.get(newParentId);
                if (!newParent) {
                  throw new NotFoundError(
                    ERROR_CODES.CATEGORY_NOT_FOUND,
                    'Новая родительская категория не найдена.',
                    { parentId: newParentId },
                  );
                }
                if (newParent.isSystem) {
                  throw new ConflictError(
                    ERROR_CODES.CATEGORY_PARENT_SYSTEM,
                    'Системная категория не может иметь дочерних категорий.',
                    { parentId: newParentId },
                  );
                }
                if (newParent.dir !== category.dir) {
                  throw new ConflictError(
                    ERROR_CODES.CATEGORY_DIR_MISMATCH,
                    'Направление категории не совпадает с новым родителем.',
                    { parentId: newParentId, dir: category.dir },
                  );
                }

                assertNoCycle(categoriesById, categoryId, newParentId);
                newLevel = newParent.level + 1;
              }

              const descendants = collectDescendants(categories, categoryId);
              const height = descendants.reduce(
                (max, item) => Math.max(max, item.level - category.level),
                0,
              );

              if (newLevel + height > MAX_CATEGORY_LEVEL) {
                throw new ConflictError(
                  ERROR_CODES.CATEGORY_MAX_DEPTH,
                  `Максимальная вложенность категорий — ${MAX_CATEGORY_LEVEL + 1} уровня.`,
                  { categoryId, newLevel, height, maxLevel: MAX_CATEGORY_LEVEL },
                );
              }

              const delta = newLevel - category.level;
              updated.parentId = newParentId;
              updated.level = newLevel;

              for (const descendant of descendants) {
                await tx.put(STORES.CATEGORIES, {
                  ...descendant,
                  level: descendant.level + delta,
                  updatedAt: now,
                });
              }
            }
          }

          updated.updatedAt = now;
          await tx.put(STORES.CATEGORIES, updated);
          return updated;
        },
      );
    },

    async delete(id) {
      const categoryId = validateId(id, 'categoryId');

      return database.run(
        [STORES.CATEGORIES, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const category = await tx.get(STORES.CATEGORIES, categoryId);
          if (!category) {
            throw new NotFoundError(
              ERROR_CODES.CATEGORY_NOT_FOUND,
              'Категория не найдена.',
              { categoryId },
            );
          }

          if (category.isSystem) {
            throw new ConflictError(
              ERROR_CODES.CATEGORY_SYSTEM,
              'Системную категорию нельзя удалить.',
              { categoryId },
            );
          }

          const childCount = await tx.countByIndex(
            STORES.CATEGORIES,
            'parentId',
            categoryId,
          );
          if (childCount > 0) {
            throw new ConflictError(
              ERROR_CODES.CATEGORY_HAS_CHILDREN,
              'Нельзя удалить категорию, у которой есть дочерние категории.',
              { categoryId, childCount },
            );
          }

          const operationCount = await tx.countByIndex(
            STORES.OPERATIONS,
            'categoryId',
            categoryId,
          );
          if (operationCount > 0) {
            throw new ConflictError(
              ERROR_CODES.CATEGORY_HAS_OPERATIONS,
              'Нельзя удалить категорию, по которой есть операции.',
              { categoryId, operationCount },
            );
          }

          await tx.delete(STORES.CATEGORIES, categoryId);
          return category;
        },
      );
    },
  };
}
