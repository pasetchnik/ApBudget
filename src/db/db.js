import {
  DB_NAME,
  SCHEMA_VERSION,
  STORES,
} from './schema.js';
import {
  DatabaseError,
  ERROR_CODES,
} from '../core/errors.js';

const openPromises = new Map();

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function createIndexes(store, indexes) {
  for (const [name, keyPath, options] of indexes) {
    if (!store.indexNames.contains(name)) {
      store.createIndex(name, keyPath, options);
    }
  }
}

function upgradeSchema(db) {
  if (!db.objectStoreNames.contains(STORES.META)) {
    db.createObjectStore(STORES.META, { keyPath: 'key' });
  }

  if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
    db.createObjectStore(STORES.SETTINGS);
  }

  if (!db.objectStoreNames.contains(STORES.WALLETS)) {
    const store = db.createObjectStore(STORES.WALLETS, { keyPath: 'id' });
    createIndexes(store, [
      ['currency', 'currency', { unique: false }],
      ['createdAt', 'createdAt', { unique: false }],
    ]);
  }

  if (!db.objectStoreNames.contains(STORES.CATEGORIES)) {
    const store = db.createObjectStore(STORES.CATEGORIES, { keyPath: 'id' });
    createIndexes(store, [
      ['dir', 'dir', { unique: false }],
      ['level', 'level', { unique: false }],
      ['parentId', 'parentId', { unique: false }],
      ['lastWalletId', 'lastWalletId', { unique: false }],
      ['createdAt', 'createdAt', { unique: false }],
    ]);
  }

  if (!db.objectStoreNames.contains(STORES.OPERATIONS)) {
    const store = db.createObjectStore(STORES.OPERATIONS, { keyPath: 'id' });
    createIndexes(store, [
      ['datetime', 'datetime', { unique: false }],
      ['walletId', 'walletId', { unique: false }],
      ['categoryId', 'categoryId', { unique: false }],
      ['dir', 'dir', { unique: false }],
      ['transferPairId', 'transferPairId', { unique: false }],
      ['createdAt', 'createdAt', { unique: false }],
      ['by_wallet_datetime', ['walletId', 'datetime'], { unique: false }],
      ['by_category_datetime', ['categoryId', 'datetime'], { unique: false }],
      ['by_datetime_id', ['datetime', 'id'], { unique: false }],
    ]);
  }
}

function openRaw(name) {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new DatabaseError(
        ERROR_CODES.DB_OPEN_FAILED,
        'IndexedDB недоступна в этом браузере.',
      ));
      return;
    }

    let settled = false;
    let request;

    try {
      request = globalThis.indexedDB.open(name, SCHEMA_VERSION);
    } catch (error) {
      reject(new DatabaseError(
        ERROR_CODES.DB_OPEN_FAILED,
        'Не удалось открыть IndexedDB.',
        { cause: error instanceof Error ? error.message : String(error) },
      ));
      return;
    }

    request.onupgradeneeded = () => {
      upgradeSchema(request.result);
    };

    request.onsuccess = () => {
      const db = request.result;

      if (settled) {
        db.close();
        return;
      }

      settled = true;
      db.onversionchange = () => {
        db.close();
        openPromises.delete(name);
      };
      resolve(db);
    };

    request.onerror = () => {
      if (settled) {
        return;
      }
      settled = true;
      reject(new DatabaseError(
        ERROR_CODES.DB_OPEN_FAILED,
        'Не удалось открыть IndexedDB.',
        { cause: request.error?.message ?? 'unknown' },
      ));
    };

    request.onblocked = () => {
      if (settled) {
        return;
      }
      settled = true;
      reject(new DatabaseError(
        ERROR_CODES.DB_BLOCKED,
        'База данных заблокирована другой вкладкой. Закройте старые вкладки приложения.',
      ));
    };
  });
}

export class Database {
  constructor(name, connection) {
    this.name = name;
    this.connection = connection;
  }

  close() {
    try {
      this.connection.close();
    } finally {
      openPromises.delete(this.name);
    }
  }

  async run(storeNames, mode, callback) {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    const transaction = this.connection.transaction(names, mode);
    const stores = new Map(names.map((name) => [name, transaction.objectStore(name)]));

    const done = new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(new DatabaseError(
        ERROR_CODES.DB_TRANSACTION_FAILED,
        'Ошибка транзакции IndexedDB.',
        { cause: transaction.error?.message ?? 'unknown' },
      ));
      transaction.onabort = () => reject(new DatabaseError(
        ERROR_CODES.DB_TRANSACTION_FAILED,
        'Транзакция IndexedDB была прервана.',
        { cause: transaction.error?.message ?? 'aborted' },
      ));
    });
    done.catch(() => {});

    const storeFor = (name) => {
      const store = stores.get(name);
      if (!store) {
        throw new DatabaseError(
          ERROR_CODES.DB_TRANSACTION_FAILED,
          `Хранилище ${name} не входит в транзакцию.`,
        );
      }
      return store;
    };

    const tx = {
      get(storeName, key) {
        return requestToPromise(storeFor(storeName).get(key));
      },
      getAll(storeName, query, count) {
        return requestToPromise(storeFor(storeName).getAll(query, count));
      },
      getAllByIndex(storeName, indexName, query, count) {
        return requestToPromise(storeFor(storeName).index(indexName).getAll(query, count));
      },
      count(storeName, query) {
        return requestToPromise(storeFor(storeName).count(query));
      },
      countByIndex(storeName, indexName, query) {
        return requestToPromise(storeFor(storeName).index(indexName).count(query));
      },
      put(storeName, value, key) {
        if (key === undefined) {
          return requestToPromise(storeFor(storeName).put(value));
        }
        return requestToPromise(storeFor(storeName).put(value, key));
      },
      add(storeName, value, key) {
        if (key === undefined) {
          return requestToPromise(storeFor(storeName).add(value));
        }
        return requestToPromise(storeFor(storeName).add(value, key));
      },
      delete(storeName, key) {
        return requestToPromise(storeFor(storeName).delete(key));
      },
      clear(storeName) {
        return requestToPromise(storeFor(storeName).clear());
      },
    };

    try {
      const result = await callback(tx);
      await done;
      return result;
    } catch (error) {
      try {
        transaction.abort();
      } catch {
        // Транзакция уже завершилась.
      }
      try {
        await done;
      } catch {
        // Исходная ошибка важнее ошибки abort.
      }
      throw error;
    }
  }
}

export function openDatabase(name = DB_NAME) {
  const dbName = String(name).trim() || DB_NAME;

  if (!openPromises.has(dbName)) {
    const promise = openRaw(dbName)
      .then((connection) => new Database(dbName, connection))
      .catch((error) => {
        openPromises.delete(dbName);
        throw error;
      });
    openPromises.set(dbName, promise);
  }

  return openPromises.get(dbName);
}

export async function closeDatabase(name = DB_NAME) {
  const dbName = String(name).trim() || DB_NAME;
  const promise = openPromises.get(dbName);

  if (!promise) {
    return;
  }

  openPromises.delete(dbName);

  try {
    const database = await promise;
    database.close();
  } catch {
    // Соединение не было открыто.
  }
}

export async function deleteDatabase(name = DB_NAME) {
  const dbName = String(name).trim() || DB_NAME;
  await closeDatabase(dbName);

  await new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new DatabaseError(
        ERROR_CODES.DB_OPEN_FAILED,
        'IndexedDB недоступна в этом браузере.',
      ));
      return;
    }

    const request = globalThis.indexedDB.deleteDatabase(dbName);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new DatabaseError(
      ERROR_CODES.DB_OPEN_FAILED,
      'Не удалось удалить тестовую базу данных.',
      { cause: request.error?.message ?? 'unknown' },
    ));
    request.onblocked = () => reject(new DatabaseError(
      ERROR_CODES.DB_BLOCKED,
      'Удаление базы данных заблокировано открытой вкладкой.',
    ));
  });
}
