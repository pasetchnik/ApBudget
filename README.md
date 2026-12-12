# ApBudget — Stage 1: слой данных

Первая стадия проекта ApBudget: локальная база данных на **IndexedDB** с бизнес-валидацией,
репозиториями, JSON-снимками для будущей синхронизации с Google Drive и браузерными тестами.

Стек: чистые **HTML5, CSS3 и JavaScript ES modules** без фреймворков, сборщиков и зависимостей.
Экранов интерфейса, Google Drive API и Service Worker на этой стадии нет.

## Структура

```
src/
  app.js                      фасад приложения createBudgetApp()
  index.js                    публичные экспорты
  core/
    datetime.js               нормализация дат в UTC ISO
    errors.js                 коды и типы ошибок
    ids.js                    генерация и валидация ID
    money.js                  денежные суммы в минорных единицах
    validation.js             общие валидаторы полей
  db/
    schema.js                 константы, стартовые данные, валюты
    db.js                     обёртка над IndexedDB и транзакциями
    initialize.js             идемпотентная инициализация и seed
  repositories/
    settings.js               настройки приложения
    wallets.js                кошельки и балансы
    categories.js             дерево категорий
    operations.js             обычные операции
    transfers.js              атомарные переводы
    snapshots.js              экспорт/импорт JSON
    snapshot-validation.js    строгая валидация снимков
tests/
  index.html                  страница запуска тестов
  harness.js                  мини-раннер и assert-хелперы
  helpers.js                  общие фикстуры
  *.test.js                   наборы тестов
```

## Быстрый старт

ES modules не работают с `file://`, поэтому нужен локальный HTTP-сервер:

```bash
python -m http.server 8080
```

Откройте `http://localhost:8080/tests/` и нажмите **«Запустить все тесты»**.
Тесты используют отдельную базу `ap_budget_test` и не трогают `ap_budget`.

Подключение слоя данных:

```js
import { createBudgetApp } from './src/index.js';

const app = await createBudgetApp();
const wallets = await app.wallets.list();
```

`createBudgetApp({ dbName, clock })` принимает имя базы (по умолчанию `ap_budget`)
и функцию часов для детерминированных тестов.

## Модель данных

Денежные суммы хранятся как десятичные числа (`amount`), а расчёты выполняются
в целых минорных единицах. Для известных валют точность задана в
`CURRENCY_DECIMALS` (например, RUB/USD/EUR — 2 знака, VND/JPY — 0, KWD — 3).
Любой корректный трёхбуквенный ISO-код принимается, для неизвестного используется 2 знака.

Даты хранятся строками UTC ISO 8601 (`toISOString()`).

| Хранилище  | Содержимое |
|------------|------------|
| `meta`     | версия схемы, версия seed, дата инициализации |
| `settings` | один документ с ключом `app` |
| `wallets`  | кошельки |
| `categories` | дерево категорий (до 3 уровней) |
| `operations` | обычные операции и парные операции переводов |

### Настройки

```js
{
  defaultCurrency: 'RUB',
  lastSyncTime: null,
  driveModifiedTime: null
}
```

`settings.update({ defaultCurrency })` меняет валюту по умолчанию,
`settings.setSyncMetadata({ lastSyncTime, driveModifiedTime })` — служебные метки.
Значение `null` очищает метку.

### Кошельки

```js
{
  id, name, isDefault, currency, amount, createdAt, updatedAt
}
```

- При первом запуске создаётся кошелёк `wallet-default` («Кошелек», RUB, 0).
- `amount` рассчитывается только из операций; прямое изменение запрещено.
- Валюту можно менять, пока у кошелька нет операций.
- Последний кошелёк удалить нельзя; кошелёк с операциями — тоже.
- Удаление кошелька по умолчанию требует `newDefaultWalletId`.
- Снять статус default без назначения нового нельзя; назначение нового default
  автоматически снимает старый.

### Категории

```js
{
  id, name, parentId, level, dir, color, pic,
  lastWalletId, isSystem, createdAt, updatedAt
}
```

- `level` вычисляется по родителю, максимум 3 уровня (`0..2`).
- `dir` (`'+'` или `'-'`) задаётся у корневой категории и наследуется детьми;
  после создания не меняется.
- Одинаковые названия разрешены.
- Перемещение проверяет циклы и пересчитывает уровни всех потомков.
- Нельзя удалить категорию с детьми или операциями.
- `lastWalletId` — подсказка последнего использованного кошелька.

Системные категории имеют фиксированные ID и не редактируются и не удаляются:

| ID | Название | Направление |
|----|----------|-------------|
| `sys-cat-transfer-out` | Перевод | `-` |
| `sys-cat-transfer-in` | Перевод | `+` |
| `sys-cat-opening-out` | Начальный остаток | `-` |
| `sys-cat-opening-in` | Начальный остаток | `+` |

«Начальный остаток» представлен двумя категориями, потому что у категории
только одно направление. Пользовательские категории создаются только через
`categories.create()`; системные ID и `isSystem` задать нельзя.

Стартовые пользовательские категории: «Продукты», «Транспорт», «Жилье», «Платежи»
(расходы) и «Зарплата» (доход).

### Операции

```js
{
  id, datetime, dir, categoryId, walletId, amount,
  name, comment, transferPairId?, createdAt, updatedAt
}
```

- `amount` строго положительный, направление задаёт `dir` и должно совпадать с `dir` категории.
- Изменение и удаление операции пересчитывают баланс кошелька.
- Обычные операции не могут ссылаться на категории «Перевод» и не могут иметь `transferPairId`.

```js
const operation = await app.operations.create({
  walletId,
  categoryId,
  dir: '-',
  amount: 120.5,
  datetime: '2026-05-01T10:00:00Z',
  name: 'Обед',
  comment: '',
});

await app.operations.createOpeningBalance({
  walletId,
  amount: 1000,
  dir: '+',
});
```

### Переводы

Перевод создаёт две связанные операции с общим `transferPairId` в одной транзакции.

```js
const transfer = await app.transfers.create({
  fromWalletId,
  toWalletId,
  amountFrom: 300,
  amountTo: 3.5, // обязательно, если валюты различаются
  datetime: '2026-05-01T10:00:00Z',
  name: 'Обмен',
  comment: '',
});

await app.transfers.update(transfer.transferPairId, { amountFrom: 250, amountTo: 3 });
await app.transfers.delete(transfer.transferPairId);
```

- Кошельки списания и зачисления должны различаться.
- Для одной валюты суммы обязаны совпадать; для разных валют суммы независимы.
- Обе операции имеют одинаковые `datetime`, `name` и `comment`.
- `transfers.get()` возвращает `null`, если пара не найдена.

## Снимки JSON

Три формата для будущих файлов Google Drive:

```js
// Только данные
await app.snapshots.exportData();

// Только настройки
await app.snapshots.exportSettings();

// Полный бэкап (настройки + данные)
await app.snapshots.exportFullBackup();
```

Каждый документ содержит `schemaVersion`, `app: "ApBudget"` и `exportedAt`.
Импорт:

```js
await app.snapshots.importData(snapshot);
await app.snapshots.importSettings(snapshot);
await app.snapshots.importFullBackup(snapshot);
```

Импорт строго валидирует документ до записи и выполняется в одной транзакции:
версия схемы и приложение, уникальность ID, ссылочная целостность, дерево категорий,
наличие системных категорий, целостность пар переводов. ID сохраняются.
Балансы кошельков всегда пересчитываются из операций; при расхождении
`amount` исправляется, а количество исправлений возвращается в `adjustedBalances`.

Проверить документ без записи:

```js
app.snapshots.validateDataSnapshot(snapshot);
app.snapshots.validateSettingsSnapshot(snapshot);
app.snapshots.validateFullBackup(snapshot);
```

## Ошибки

Все ошибки домена имеют поле `code` (`ERROR_CODES` в `src/core/errors.js`)
и типы `ValidationError`, `NotFoundError`, `ConflictError`, `IntegrityError`,
`DatabaseError`. Пример обработки:

```js
import { isAppError, ERROR_CODES } from './src/index.js';

try {
  await app.wallets.delete(walletId);
} catch (error) {
  if (isAppError(error) && error.code === ERROR_CODES.WALLET_DEFAULT_REQUIRED) {
    // запросить новый кошелёк по умолчанию
  }
  throw error;
}
```

## Ограничения стадии

- Нет UI, экранов и роутинга.
- Нет Google Drive API, OAuth и Service Worker.
- Нет миграций схемы: `SCHEMA_VERSION = 1`, несовместимые версии снимков отклоняются.
