import { getTests, runTests } from './harness.js';
import { deleteDatabase } from '../src/index.js';
import { TEST_DB_NAME } from '../src/db/schema.js';
import './db.test.js';
import './operations.test.js';
import './categories.test.js';
import './wallets.test.js';
import './transfers.test.js';
import './snapshots.test.js';

const runButton = document.querySelector('#run');
const resetButton = document.querySelector('#reset');
const summary = document.querySelector('#summary');
const summaryText = document.querySelector('#summary-text');
const resultsList = document.querySelector('#results');

function setSummary(kind, title, text) {
  summary.className = `summary${kind ? ` ${kind}` : ''}`;
  summaryText.textContent = text;
  summary.querySelector('strong').textContent = title;
}

function renderResults(results) {
  resultsList.replaceChildren();

  for (const result of results) {
    const item = document.createElement('li');
    item.className = `result ${result.ok ? 'ok' : 'fail'}`;

    const head = document.createElement('div');
    head.className = 'result-head';

    const name = document.createElement('span');
    name.className = 'result-name';
    name.textContent = `${result.ok ? '✓' : '✕'} ${result.name}`;

    const meta = document.createElement('span');
    meta.className = 'result-meta';
    meta.textContent = `${Math.round(result.duration)} мс`;

    head.append(name, meta);
    item.append(head);

    if (!result.ok && result.error) {
      const error = document.createElement('pre');
      error.className = 'error';
      error.textContent = result.error.stack ?? String(result.error);
      item.append(error);
    }

    resultsList.append(item);
  }
}

let running = false;

runButton.addEventListener('click', async () => {
  if (running) {
    return;
  }

  running = true;
  runButton.disabled = true;
  resetButton.disabled = true;
  resultsList.replaceChildren();
  setSummary('', 'Выполняется…', `0 из ${getTests().length}`);

  try {
    const results = await runTests({
      onUpdate({ results: currentResults, current, total }) {
        renderResults(currentResults);
        const passed = currentResults.filter((result) => result.ok).length;
        const failed = currentResults.length - passed;
        setSummary(
          failed > 0 ? 'fail' : '',
          failed > 0 ? 'Есть ошибки' : 'Выполняется…',
          `${current} из ${total}; успешно: ${passed}, ошибок: ${failed}`,
        );
      },
    });

    const passed = results.filter((result) => result.ok).length;
    const failed = results.length - passed;

    setSummary(
      failed > 0 ? 'fail' : 'ok',
      failed > 0 ? `Провалено: ${failed}` : 'Все тесты прошли',
      `Всего: ${results.length}; успешно: ${passed}; ошибок: ${failed}`,
    );
  } catch (error) {
    setSummary('fail', 'Тестовый раннер упал', String(error?.message ?? error));
    console.error(error);
  } finally {
    running = false;
    runButton.disabled = false;
    resetButton.disabled = false;
  }
});

resetButton.addEventListener('click', async () => {
  if (running) {
    return;
  }

  resetButton.disabled = true;

  try {
    await deleteDatabase(TEST_DB_NAME);
    resultsList.replaceChildren();
    setSummary('', 'Тестовая БД удалена', 'Следующий запуск создаст её заново.');
  } catch (error) {
    setSummary('fail', 'Не удалось удалить БД', String(error?.message ?? error));
  } finally {
    resetButton.disabled = false;
  }
});

setSummary('', 'Готово к запуску', `Зарегистрировано тестов: ${getTests().length}.`);
