import { elementFromHtml, html, raw } from '../dom.js';
import { BACK_BUTTON, icons } from '../icons.js';
import { buildCategoryRows, categoryParentOptions } from '../data.js';
import {
  confirmSheet,
  openSheet,
  showSheetError,
} from '../sheet.js';
import { showToast } from '../toast.js';
import { operationDraft } from '../operation-draft.js';
import {
  DEFAULT_CATEGORY_COLOR,
  DEFAULT_CATEGORY_PIC,
  LIMITS,
  MAX_CATEGORY_LEVEL,
} from '../../../src/db/schema.js';

const COLORS = [
  '#4CAF50',
  '#2196F3',
  '#FF9800',
  '#9C27B0',
  '#009688',
  '#F44336',
  '#3F51B5',
  '#795548',
  '#607D8B',
  '#E91E63',
  '#8BC34A',
  '#FFC107',
];

const EMOJI = [
  '🛒', '🚌', '🏠', '💳', '💼', '🍔',
  '☕', '🎁', '🏥', '🎬', '✈️', '📚',
  '⛽', '👕', '🐾', '💡', '📱', '🏋️',
  '🎵', '🧾', '💰', '🎓', '🚗', '🍽️',
];

export default {
  async render({ app, params, navigate, back }) {
    const dir = params.dir === '+' ? '+' : '-';
    let categories = await app.categories.list();

    const element = elementFromHtml(html`
      <div class="screen">
        <header class="topbar topbar--bordered">
          ${raw(BACK_BUTTON)}
          <div class="topbar__title">Категории</div>
          <button type="button" class="icon-button" data-action="add-category" aria-label="Добавить категорию">
            ${raw(icons.plus)}
          </button>
        </header>

        <main class="screen__body">
          <div class="segmented tabs" role="group" aria-label="Направление категорий">
            <button type="button" class="segmented__option${dir === '-' ? ' is-active' : ''}" data-tab="-">Расходы</button>
            <button type="button" class="segmented__option${dir === '+' ? ' is-active' : ''}" data-tab="+">Доходы</button>
          </div>

          <div data-ref="list"></div>

          <p class="hint-card">
            Категории можно вкладывать друг в друга: до ${MAX_CATEGORY_LEVEL + 1} уровней.
            Системные категории скрыты из справочника.
          </p>
        </main>
      </div>
    `);

    const listSlot = element.querySelector('[data-ref="list"]');

    function listMarkup() {
      const rows = buildCategoryRows(categories, { dir });

      if (rows.length === 0) {
        return html`
          <div class="card empty">
            <span class="empty__icon">🗂️</span>
            <span class="empty__title">Категорий пока нет</span>
            <p>Добавьте первую категорию для этого направления.</p>
            <button type="button" class="button button--primary" data-action="add-category">Добавить категорию</button>
          </div>
        `;
      }

      return html`
        <div class="card cat-list">
          ${raw(rows.map(({ category, depth }) => html`
            <button type="button" class="cat-row" style="--indent:${Math.min(depth, 3) * 20}px" data-cat-id="${category.id}">
              <span class="cat-chip" style="--c:${category.color}">${category.pic}</span>
              <span class="cat-row__main">
                <span class="cat-row__name">${category.name}</span>
                <span class="cat-row__meta">${category.level === 0 ? 'Корневая категория' : `Уровень ${category.level + 1}`}</span>
              </span>
              ${raw(icons.chevronRight)}
            </button>
          `).join(''))}
        </div>
      `;
    }

    function renderList() {
      listSlot.innerHTML = listMarkup();
    }

    function parentOptionsMarkup(category) {
      const options = categoryParentOptions(categories, {
        dir,
        excludeId: category?.id ?? null,
        maxLevel: MAX_CATEGORY_LEVEL,
      });

      return [
        `<option value=""${!category?.parentId ? ' selected' : ''}>Корневая категория</option>`,
        ...options.map(({ category: item, depth }) => html`
          <option value="${item.id}"${category?.parentId === item.id ? raw(' selected') : ''}>
            ${'— '.repeat(depth)}${item.name}
          </option>
        `),
      ].join('');
    }

    function openCategorySheet(category = null) {
      const isEdit = Boolean(category);
      let color = category?.color ?? DEFAULT_CATEGORY_COLOR;
      let pic = category?.pic ?? DEFAULT_CATEGORY_PIC;
      const colors = COLORS.includes(color) ? COLORS : [...COLORS, color];

      const content = html`
        <form data-form="category" novalidate>
          <div class="stack">
            <div class="sheet-preview">
              <span class="cat-chip" data-ref="preview-chip" style="--c:${color}">${pic}</span>
              <span class="sheet-preview__name" data-ref="preview-name">${category?.name ?? 'Новая категория'}</span>
            </div>

            <label class="field">
              <span class="field__label">Название</span>
              <input
                class="input"
                type="text"
                name="name"
                maxlength="${LIMITS.categoryName}"
                autocomplete="off"
                placeholder="Например, Кафе"
                value="${category?.name ?? ''}"
                autofocus
              >
            </label>

            <label class="field">
              <span class="field__label">Родительская категория</span>
              <select class="input" name="parent">
                ${raw(parentOptionsMarkup(category))}
              </select>
            </label>

            <div class="field">
              <span class="field__label">Цвет</span>
              <div class="swatches">
                ${raw(colors.map((item) => html`
                  <button
                    type="button"
                    class="swatch${item === color ? ' is-active' : ''}"
                    style="--c:${item}"
                    data-color="${item}"
                    aria-label="Цвет ${item}"
                  ></button>
                `).join(''))}
              </div>
            </div>

            <div class="field">
              <span class="field__label">Иконка</span>
              <input
                class="input"
                type="text"
                name="pic"
                maxlength="${LIMITS.pic}"
                autocomplete="off"
                value="${pic}"
              >
              <div class="emoji-grid">
                ${raw(EMOJI.map((item) => html`
                  <button
                    type="button"
                    class="emoji-option${item === pic ? ' is-active' : ''}"
                    data-emoji="${item}"
                    aria-label="Иконка ${item}"
                  >${item}</button>
                `).join(''))}
              </div>
            </div>
          </div>
        </form>
      `;

      const footer = isEdit
        ? html`
            <button type="button" class="button button--danger-ghost" data-delete>Удалить</button>
            <button type="button" class="button button--primary" data-save>Сохранить</button>
          `
        : html`
            <button type="button" class="button button--ghost" data-cancel>Отмена</button>
            <button type="button" class="button button--primary" data-save>Добавить</button>
          `;

      const sheet = openSheet({
        title: isEdit ? 'Изменить категорию' : 'Новая категория',
        subtitle: dir === '-' ? 'Расходы' : 'Доходы',
        content,
        footer,
      });

      const form = sheet.body.querySelector('[data-form="category"]');
      const nameInput = form.elements.name;
      const parentSelect = form.elements.parent;
      const picInput = form.elements.pic;
      const previewChip = sheet.body.querySelector('[data-ref="preview-chip"]');
      const previewName = sheet.body.querySelector('[data-ref="preview-name"]');
      const saveButton = sheet.footer.querySelector('[data-save]');

      function syncPreview() {
        previewChip.style.setProperty('--c', color);
        previewChip.textContent = pic || DEFAULT_CATEGORY_PIC;
        previewName.textContent = nameInput.value.trim() || 'Новая категория';
      }

      nameInput.addEventListener('input', syncPreview);

      picInput.addEventListener('input', () => {
        pic = picInput.value.trim();
        syncPreview();
      });

      sheet.root.addEventListener('click', (event) => {
        const colorButton = event.target.closest('[data-color]');
        if (colorButton) {
          color = colorButton.dataset.color;
          sheet.root.querySelectorAll('[data-color]').forEach((button) => {
            button.classList.toggle('is-active', button.dataset.color === color);
          });
          syncPreview();
          return;
        }

        const emojiButton = event.target.closest('[data-emoji]');
        if (emojiButton) {
          pic = emojiButton.dataset.emoji;
          picInput.value = pic;
          sheet.root.querySelectorAll('[data-emoji]').forEach((button) => {
            button.classList.toggle('is-active', button.dataset.emoji === pic);
          });
          syncPreview();
        }
      });

      async function saveCategory() {
        if (saveButton.disabled) {
          return;
        }

        const name = nameInput.value.trim();
        const parentId = parentSelect.value || null;
        const picValue = picInput.value.trim() || DEFAULT_CATEGORY_PIC;
        const payload = {
          name,
          parentId,
          color,
          pic: picValue,
        };

        saveButton.disabled = true;

        try {
          let saved;
          if (isEdit) {
            saved = await app.categories.update(category.id, payload);
          } else {
            saved = await app.categories.create({ ...payload, dir });
          }

          categories = await app.categories.list();
          renderList();
          sheet.close();
          showToast(isEdit ? 'Категория обновлена.' : 'Категория создана.', { type: 'success' });

          if (!isEdit && params.return === 'operation') {
            operationDraft.setPendingCategory(saved.id);
            back();
          }
        } catch (error) {
          showSheetError(sheet, error?.message ?? 'Не удалось сохранить категорию.');
        } finally {
          saveButton.disabled = false;
        }
      }

      saveButton.addEventListener('click', saveCategory);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        saveCategory();
      });

      sheet.footer.querySelector('[data-cancel]')?.addEventListener('click', () => sheet.close());

      sheet.footer.querySelector('[data-delete]')?.addEventListener('click', async () => {
        const confirmed = await confirmSheet({
          title: 'Удалить категорию?',
          message: 'Если по категории есть операции или у неё есть дочерние категории, удаление будет отклонено.',
          confirmLabel: 'Удалить',
        });

        if (!confirmed) {
          return;
        }

        try {
          await app.categories.delete(category.id);
          categories = await app.categories.list();
          renderList();
          sheet.close();
          showToast('Категория удалена.', { type: 'success' });
        } catch (error) {
          showSheetError(sheet, error?.message ?? 'Не удалось удалить категорию.');
        }
      });

      return sheet;
    }

    element.addEventListener('click', (event) => {
      const action = event.target.closest('[data-action="back"]');
      if (action) {
        back();
        return;
      }

      const addButton = event.target.closest('[data-action="add-category"]');
      if (addButton) {
        openCategorySheet();
        return;
      }

      const tab = event.target.closest('[data-tab]');
      if (tab) {
        if (tab.dataset.tab === dir) {
          return;
        }
        const nextParams = { dir: tab.dataset.tab };
        if (params.return) {
          nextParams.return = params.return;
        }
        navigate('categories', nextParams, { replace: true });
        return;
      }

      const categoryRow = event.target.closest('[data-cat-id]');
      if (categoryRow) {
        const category = categories.find((item) => item.id === categoryRow.dataset.catId);
        if (category) {
          openCategorySheet(category);
        }
      }
    });

    renderList();

    if (params.new === '1') {
      setTimeout(() => openCategorySheet(), 0);
    }

    return { element, title: 'Категории' };
  },
};
