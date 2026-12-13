import { createBudgetApp } from '../src/index.js';
import { createRouter } from './ui/router.js';
import { showToast } from './ui/toast.js';
import { elementFromHtml, escapeHtml } from './ui/dom.js';
import { showDriveConflict } from './ui/drive-conflict.js';
import { createDriveSync } from './services/driveSync.js';
import home from './ui/screens/home.js';
import operation from './ui/screens/operation.js';
import settings from './ui/screens/settings.js';
import categories from './ui/screens/categories.js';
import wallets from './ui/screens/wallets.js';
import transfer from './ui/screens/transfer.js';
import allOperations from './ui/screens/all-operations.js';
import reports from './ui/screens/reports.js';

const screens = {
  home,
  operation,
  settings,
  categories,
  wallets,
  transfer,
  'all-operations': allOperations,
  reports,
};

/** Мутации справочников и операций помечают данные как ожидающие отправки. */
function trackMutations(app, sync) {
  const targets = [
    ['operations', ['create', 'createOpeningBalance', 'update', 'delete']],
    ['wallets', ['create', 'update', 'delete', 'setDefault']],
    ['categories', ['create', 'update', 'delete']],
    ['transfers', ['create', 'update', 'delete']],
    ['settings', ['update']],
  ];

  for (const [entity, methods] of targets) {
    const repository = app[entity];
    for (const method of methods) {
      if (typeof repository[method] !== 'function') {
        continue;
      }

      const original = repository[method].bind(repository);
      repository[method] = async (...args) => {
        const result = await original(...args);
        if (!sync.isInternal()) {
          sync.markChanged();
        }
        return result;
      };
    }
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    return;
  }

  if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
    return;
  }

  navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then((registration) => {
      // Проверяем обновление при каждом запуске, минуя HTTP-кэш браузера.
      registration.update().catch(() => {});
    })
    .catch(() => {
      /* Офлайн-режим браузера не поддерживает SW или регистрация недоступна. */
    });
}

function showBootError(root, error) {
  const message = error?.message ?? String(error);
  const element = elementFromHtml(`
    <div class="boot">
      <p class="boot__title">ApBudget</p>
      <p class="boot__text">Не удалось открыть базу данных.</p>
      <p class="boot__error">${escapeHtml(message)}</p>
      <button type="button" class="button button--primary">Повторить</button>
    </div>
  `);

  element.querySelector('button')?.addEventListener('click', () => {
    window.location.reload();
  });

  root.replaceChildren(element);
}

async function bootstrap() {
  const root = document.getElementById('app');

  if (!root) {
    return;
  }

  try {
    const app = await createBudgetApp();
    const sync = createDriveSync({ app, onConflict: showDriveConflict });

    app.sync = sync;
    trackMutations(app, sync);

    root.classList.remove('boot');
    const router = createRouter({
      root,
      screens,
      app,
      toast: showToast,
    });
    router.start();

    await sync.init();
    registerServiceWorker();
  } catch (error) {
    console.error(error);
    showBootError(root, error);
  }
}

bootstrap();
