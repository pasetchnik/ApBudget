import {
  DEFAULT_CURRENCY,
  LIMITS,
  SETTINGS_KEY,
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
  fromMinorUnits,
  normalizeCurrency,
  toMinorUnits,
} from '../core/money.js';
import {
  assertCreateShape,
  assertPatchShape,
  normalizeBoolean,
  normalizeRequiredString,
} from '../core/validation.js';

function normalizeWalletName(value) {
  return normalizeRequiredString(value, {
    field: 'name',
    label: 'Название кошелька',
    max: LIMITS.walletName,
  });
}

function sortWallets(wallets) {
  return [...wallets].sort((left, right) => {
    if (left.isDefault !== right.isDefault) {
      return left.isDefault ? -1 : 1;
    }
    return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);
  });
}

export function createWalletsRepository(database, { nowIso }) {
  return {
    async list() {
      return database.run([STORES.WALLETS], 'readonly', async (tx) => {
        return sortWallets(await tx.getAll(STORES.WALLETS));
      });
    },

    async get(id) {
      const walletId = validateId(id, 'walletId');
      return database.run([STORES.WALLETS], 'readonly', async (tx) => {
        return (await tx.get(STORES.WALLETS, walletId)) ?? null;
      });
    },

    async getDefault() {
      return database.run([STORES.WALLETS], 'readonly', async (tx) => {
        const wallets = await tx.getAll(STORES.WALLETS);
        return wallets.find((wallet) => wallet.isDefault) ?? null;
      });
    },

    async create(input) {
      assertCreateShape(input, ['name', 'currency', 'isDefault'], {
        entityName: 'кошелька',
      });

      const name = normalizeWalletName(input.name);
      const requestedDefault = normalizeBoolean(input.isDefault, {
        field: 'isDefault',
        label: 'isDefault',
        fallback: false,
      });

      return database.run(
        [STORES.SETTINGS, STORES.WALLETS],
        'readwrite',
        async (tx) => {
          const settings = await tx.get(STORES.SETTINGS, SETTINGS_KEY);
          const currency = normalizeCurrency(input.currency, {
            field: 'currency',
            fallback: settings?.defaultCurrency ?? DEFAULT_CURRENCY,
          });

          const wallets = await tx.getAll(STORES.WALLETS);
          const isDefault = wallets.length === 0 ? true : requestedDefault;
          const now = nowIso();

          if (isDefault) {
            for (const wallet of wallets) {
              if (wallet.isDefault) {
                await tx.put(STORES.WALLETS, {
                  ...wallet,
                  isDefault: false,
                  updatedAt: now,
                });
              }
            }
          }

          const wallet = {
            id: newId(),
            name,
            isDefault,
            currency,
            amount: 0,
            createdAt: now,
            updatedAt: now,
          };

          await tx.put(STORES.WALLETS, wallet);
          return wallet;
        },
      );
    },

    async update(id, patch) {
      const walletId = validateId(id, 'walletId');

      return database.run(
        [STORES.WALLETS, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const wallet = await tx.get(STORES.WALLETS, walletId);
          if (!wallet) {
            throw new NotFoundError(
              ERROR_CODES.WALLET_NOT_FOUND,
              'Кошелёк не найден.',
              { walletId },
            );
          }

          assertPatchShape(
            wallet,
            patch,
            ['name', 'currency', 'isDefault', 'amount'],
            { entityName: 'кошелька' },
          );

          if (patch.amount !== undefined) {
            throw new ValidationError(
              ERROR_CODES.WALLET_AMOUNT_READONLY,
              'Баланс кошелька рассчитывается автоматически из операций.',
              { field: 'amount' },
            );
          }

          const now = nowIso();
          const updated = { ...wallet };

          if (patch.name !== undefined) {
            updated.name = normalizeWalletName(patch.name);
          }

          if (patch.currency !== undefined) {
            const currency = normalizeCurrency(patch.currency, { field: 'currency' });
            if (currency !== wallet.currency) {
              const operationCount = await tx.countByIndex(
                STORES.OPERATIONS,
                'walletId',
                walletId,
              );
              if (operationCount > 0) {
                throw new ConflictError(
                  ERROR_CODES.WALLET_CURRENCY_LOCKED,
                  'Нельзя изменить валюту кошелька, по которому уже есть операции.',
                  { walletId, operationCount },
                );
              }
              updated.currency = currency;
            }
          }

          if (patch.isDefault !== undefined) {
            const isDefault = normalizeBoolean(patch.isDefault, {
              field: 'isDefault',
              label: 'isDefault',
            });

            if (isDefault && !wallet.isDefault) {
              const wallets = await tx.getAll(STORES.WALLETS);
              for (const item of wallets) {
                if (item.id !== walletId && item.isDefault) {
                  await tx.put(STORES.WALLETS, {
                    ...item,
                    isDefault: false,
                    updatedAt: now,
                  });
                }
              }
              updated.isDefault = true;
            } else if (!isDefault && wallet.isDefault) {
              throw new ConflictError(
                ERROR_CODES.WALLET_DEFAULT_IMMUTABLE,
                'Нельзя снять статус кошелька по умолчанию. Сначала назначьте другой кошелёк.',
                { walletId },
              );
            }
          }

          updated.updatedAt = now;
          await tx.put(STORES.WALLETS, updated);
          return updated;
        },
      );
    },

    async setDefault(id) {
      return this.update(id, { isDefault: true });
    },

    async delete(id, options = {}) {
      const walletId = validateId(id, 'walletId');

      if (typeof options !== 'object' || options === null || Array.isArray(options)) {
        throw new ValidationError(
          ERROR_CODES.VALIDATION_ERROR,
          'Параметры удаления кошелька должны быть объектом.',
          { field: 'options' },
        );
      }

      const newDefaultWalletId = options.newDefaultWalletId === undefined
        ? null
        : validateId(options.newDefaultWalletId, 'newDefaultWalletId');

      return database.run(
        [STORES.WALLETS, STORES.CATEGORIES, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const wallet = await tx.get(STORES.WALLETS, walletId);
          if (!wallet) {
            throw new NotFoundError(
              ERROR_CODES.WALLET_NOT_FOUND,
              'Кошелёк не найден.',
              { walletId },
            );
          }

          const walletCount = await tx.count(STORES.WALLETS);
          if (walletCount <= 1) {
            throw new ConflictError(
              ERROR_CODES.WALLET_LAST,
              'Нельзя удалить последний кошелёк.',
              { walletId },
            );
          }

          const operationCount = await tx.countByIndex(
            STORES.OPERATIONS,
            'walletId',
            walletId,
          );
          if (operationCount > 0) {
            throw new ConflictError(
              ERROR_CODES.WALLET_HAS_OPERATIONS,
              'Нельзя удалить кошелёк, по которому есть операции.',
              { walletId, operationCount },
            );
          }

          const now = nowIso();
          let assignedDefaultId = null;

          if (wallet.isDefault) {
            if (!newDefaultWalletId) {
              throw new ConflictError(
                ERROR_CODES.WALLET_DEFAULT_REQUIRED,
                'Укажите кошелёк, который станет новым по умолчанию.',
                { walletId },
              );
            }

            if (newDefaultWalletId === walletId) {
              throw new NotFoundError(
                ERROR_CODES.WALLET_DEFAULT_NOT_FOUND,
                'Новый кошелёк по умолчанию не найден.',
                { newDefaultWalletId },
              );
            }

            const newDefaultWallet = await tx.get(STORES.WALLETS, newDefaultWalletId);
            if (!newDefaultWallet) {
              throw new NotFoundError(
                ERROR_CODES.WALLET_DEFAULT_NOT_FOUND,
                'Новый кошелёк по умолчанию не найден.',
                { newDefaultWalletId },
              );
            }

            const wallets = await tx.getAll(STORES.WALLETS);
            for (const item of wallets) {
              if (item.id === newDefaultWalletId) {
                await tx.put(STORES.WALLETS, {
                  ...item,
                  isDefault: true,
                  updatedAt: now,
                });
              } else if (item.isDefault) {
                await tx.put(STORES.WALLETS, {
                  ...item,
                  isDefault: false,
                  updatedAt: now,
                });
              }
            }
            assignedDefaultId = newDefaultWalletId;
          }

          await tx.delete(STORES.WALLETS, walletId);

          const categories = await tx.getAllByIndex(
            STORES.CATEGORIES,
            'lastWalletId',
            walletId,
          );
          for (const category of categories) {
            await tx.put(STORES.CATEGORIES, {
              ...category,
              lastWalletId: null,
              updatedAt: now,
            });
          }

          return {
            deleted: wallet,
            newDefaultWalletId: assignedDefaultId,
          };
        },
      );
    },

    async recalculateBalances() {
      return database.run(
        [STORES.WALLETS, STORES.OPERATIONS],
        'readwrite',
        async (tx) => {
          const wallets = await tx.getAll(STORES.WALLETS);
          const operations = await tx.getAll(STORES.OPERATIONS);
          const walletsById = new Map(wallets.map((wallet) => [wallet.id, wallet]));
          const totals = new Map(wallets.map((wallet) => [wallet.id, 0]));

          for (const operation of operations) {
            const wallet = walletsById.get(operation.walletId);
            if (!wallet) {
              throw new IntegrityError(
                ERROR_CODES.DATA_INTEGRITY,
                'Операция ссылается на несуществующий кошелёк.',
                { operationId: operation.id, walletId: operation.walletId },
              );
            }

            const amountMinor = toMinorUnits(operation.amount, wallet.currency, {
              field: 'amount',
            });
            const current = totals.get(wallet.id) ?? 0;
            totals.set(
              wallet.id,
              current + (operation.dir === '+' ? amountMinor : -amountMinor),
            );
          }

          const now = nowIso();
          let updatedCount = 0;
          const updatedWallets = [];

          for (const wallet of wallets) {
            const expected = fromMinorUnits(totals.get(wallet.id) ?? 0, wallet.currency);
            const expectedMinor = toMinorUnits(expected, wallet.currency, {
              field: 'amount',
            });

            let currentMinor;
            try {
              currentMinor = toMinorUnits(wallet.amount, wallet.currency, {
                field: 'amount',
              });
            } catch {
              currentMinor = null;
            }

            if (currentMinor !== expectedMinor) {
              const updated = {
                ...wallet,
                amount: expected,
                updatedAt: now,
              };
              await tx.put(STORES.WALLETS, updated);
              updatedWallets.push(updated);
              updatedCount += 1;
            }
          }

          return {
            updated: updatedCount,
            wallets: updatedWallets,
          };
        },
      );
    },
  };
}
