import { elementFromHtml, html, raw } from './dom.js';
import { icons } from './icons.js';

const openSheets = [];

/**
 * Нижний лист. content и footer — готовая разметка (строка).
 */
export function openSheet({
  title,
  subtitle = '',
  content = '',
  footer = '',
  flush = false,
  onClose,
  className = '',
} = {}) {
  const root = elementFromHtml(html`
    <div class="sheet-backdrop">
      <section class="sheet ${className}" role="dialog" aria-modal="true" aria-label="${title}">
        <header class="sheet__head">
          <div>
            <h2>${title}</h2>
            ${subtitle ? raw(html`<p>${subtitle}</p>`) : ''}
          </div>
          <button type="button" class="icon-button sheet-close" data-sheet-close aria-label="Закрыть">
            ${raw(icons.close)}
          </button>
        </header>
        <div class="sheet__body${flush ? ' is-flush' : ''}">${raw(content)}</div>
        ${footer ? raw(html`<footer class="sheet__footer">${raw(footer)}</footer>`) : ''}
      </section>
    </div>
  `);

  const body = root.querySelector('.sheet__body');
  const footerNode = root.querySelector('.sheet__footer');
  const entry = {};
  let closed = false;

  function close() {
    if (closed) {
      return;
    }
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    root.remove();

    const index = openSheets.indexOf(entry);
    if (index !== -1) {
      openSheets.splice(index, 1);
    }
    if (openSheets.length === 0) {
      document.body.classList.remove('has-sheet');
    }

    onClose?.();
  }

  function onKeyDown(event) {
    if (
      event.key === 'Escape'
      && !closed
      && openSheets[openSheets.length - 1] === entry
    ) {
      event.preventDefault();
      close();
    }
  }

  root.addEventListener('click', (event) => {
    if (event.target === root) {
      close();
    }
  });

  root.querySelector('[data-sheet-close]')?.addEventListener('click', close);
  openSheets.push(entry);
  document.addEventListener('keydown', onKeyDown);
  document.body.classList.add('has-sheet');
  document.body.append(root);

  const focusTarget = root.querySelector('[autofocus]')
    ?? root.querySelector('input, select, textarea, button:not([data-sheet-close])');

  if (focusTarget) {
    requestAnimationFrame(() => {
      focusTarget.focus({ preventScroll: true });
    });
  }

  return {
    root,
    body,
    footer: footerNode,
    close,
  };
}

export function showSheetError(sheet, message) {
  let node = sheet.root.querySelector('.form-error[data-sheet-error]');

  if (!node) {
    node = document.createElement('p');
    node.className = 'form-error';
    node.dataset.sheetError = '1';
    sheet.body.append(node);
  }

  node.textContent = message;
  node.hidden = false;
  node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

export function clearSheetError(sheet) {
  const node = sheet.root.querySelector('.form-error[data-sheet-error]');
  if (node) {
    node.hidden = true;
  }
}

export function confirmSheet({
  title,
  message,
  confirmLabel = 'Удалить',
  cancelLabel = 'Отмена',
  danger = true,
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let sheet = null;

    function finish(value) {
      if (settled) {
        return;
      }
      settled = true;
      resolve(value);
      sheet?.close();
    }

    sheet = openSheet({
      title,
      content: html`<p class="muted">${message}</p>`,
      footer: html`
        <button type="button" class="button button--ghost" data-cancel>${cancelLabel}</button>
        <button type="button" class="button ${danger ? 'button--danger' : 'button--primary'}" data-confirm>${confirmLabel}</button>
      `,
      onClose: () => finish(false),
    });

    sheet.footer.querySelector('[data-cancel]').addEventListener('click', () => finish(false));
    sheet.footer.querySelector('[data-confirm]').addEventListener('click', () => finish(true));
  });
}
