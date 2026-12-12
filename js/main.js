import { createBudgetApp } from '../src/index.js';
import { createRouter } from './ui/router.js';
import { showToast } from './ui/toast.js';
import { elementFromHtml, escapeHtml } from './ui/dom.js';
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
    root.classList.remove('boot');
    const router = createRouter({
      root,
      screens,
      app,
      toast: showToast,
    });
    router.start();
  } catch (error) {
    console.error(error);
    showBootError(root, error);
  }
}

bootstrap();
