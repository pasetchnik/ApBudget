import { elementFromHtml, escapeHtml } from './dom.js';

let container = null;

function ensureContainer() {
  if (container && document.body.contains(container)) {
    return container;
  }

  container = document.createElement('div');
  container.id = 'toasts';
  document.body.append(container);
  return container;
}

/**
 * Короткое уведомление. Показывается одно за раз, без бесконечных анимаций.
 */
export function showToast(message, { type = 'info', duration = 2800 } = {}) {
  const host = ensureContainer();

  while (host.children.length >= 1) {
    host.firstElementChild?.remove();
  }

  const tone = type === 'error' || type === 'success' ? ` toast--${type}` : '';
  const node = elementFromHtml(
    `<div class="toast${tone}" role="status">${escapeHtml(message)}</div>`,
  );

  host.append(node);

  const hideTimer = setTimeout(() => {
    node.classList.add('is-hiding');
    setTimeout(() => node.remove(), 180);
  }, Math.max(1200, duration));

  node.addEventListener('click', () => {
    clearTimeout(hideTimer);
    node.remove();
  });

  return node;
}
