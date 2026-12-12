import { elementFromHtml, html, raw } from '../dom.js';
import { BACK_BUTTON, CHEVRON, icons } from '../icons.js';
import { formatMoney, parseAmountInput, toLocalInput } from '../format.js';
import { categoryPickerRows } from '../data.js';
import { confirmSheet, openSheet, showSheetError } from '../sheet.js';
import { showToast } from '../toast.js';
import { operationDraft } from '../operation-draft.js';
import { isTransferCategoryId } from '../../../src/db/schema.js';

function emptyScreen() {
  return { element: elementFromHtml('<div class="screen"></div>') };
}

export default {
  async render({ app, params, navigate, back }) {
    const isEdit = Boolean(params.id);
    let operation = null;

    if (isEdit) {
      operation = await app.operations.get(params.id);

      if (!operation) {
        showToast('Операция не найдена.', { type: 'error' });
        navigate('home', {}, { replace: true });
        return emptyScreen();
      }

      if (operation.transferPairId) {
        navigate('transfer', {
          pairId: operation.transferPairId,
          from: params.from ?? 'home',
        }, { replace: true });
        return emptyScreen();
      }
    }

    const [settings, wallets, categories] = await Promise.all([
      app.settings.get(),
      app.wallets.list(),
      app.categories.list(),
    ]);

    const categoriesById = new Map(categories.map((category) => [category.id, category]));
    const defaultWallet = wallets.find((wallet) => wallet.isDefault) ?? wallets[0] ?? null;
    const availableCategories = categories.filter(
      (category) => !isTransferCategoryId(category.id),
    );

    function categoriesForDir(nextDir) {
      return availableCategories
        .filter((category) => category.dir === nextDir)
        .sort((left, right) => (
          Number(left.isSystem) - Number(right.isSystem)
          || left.name.localeCompare(right.name, 'ru')
        ));
    }

    const draft = !isEdit ? operationDraft.get() : null;
    const pendingCategoryId = isEdit ? null : operationDraft.takePendingCategory();
    const pendingCategory = pendingCategoryId
      ? categoriesById.get(pendingCategoryId) ?? null
      : null;

    let state;

    if (isEdit) {
      state = {
        dir: operation.dir,
        categoryId: operation.categoryId,
        walletId: operation.walletId,
        walletTouched: true,
        amount: String(operation.amount),
        datetime: toLocalInput(operation.datetime),
        name: operation.name,
        comment: operation.comment,
      };
    } else {
      const draftDir = draft?.dir === '+' || draft?.dir === '-' ? draft.dir : null;
      const dir = pendingCategory?.dir ?? draftDir ?? '-';
      const dirCategories = categoriesForDir(dir);
      let categoryId = pendingCategoryId
        ?? params.categoryId
        ?? draft?.categoryId
        ?? dirCategories[0]?.id
        ?? null;

      if (!categoriesById.has(categoryId) || categoriesById.get(categoryId).dir !== dir) {
        categoryId = dirCategories[0]?.id ?? null;
      }

      const category = categoriesById.get(categoryId);
      const lastWalletId = category?.lastWalletId;
      let walletId = draft?.walletId ?? null;

      if (
        !draft?.walletTouched
        || !wallets.some((wallet) => wallet.id === walletId)
      ) {
        walletId = lastWalletId && wallets.some((wallet) => wallet.id === lastWalletId)
          ? lastWalletId
          : defaultWallet?.id ?? null;
      }

      state = {
        dir,
        categoryId,
        walletId,
        walletTouched: Boolean(draft?.walletTouched),
        amount: draft?.amount ?? '',
        datetime: draft?.datetime ?? toLocalInput(),
        name: draft?.name ?? '',
        comment: draft?.comment ?? '',
      };
    }

    function currentCategory() {
      return categoriesById.get(state.categoryId) ?? null;
    }

    function currentWallet() {
      return wallets.find((wallet) => wallet.id === state.walletId) ?? defaultWallet ?? null;
    }

    function categoryButtonMarkup() {
      const category = currentCategory();

      if (!category) {
        return html`
          <span class="cat-chip">📁</span>
          <span class="select-button__text select-button__hint">Выберите категорию</span>
          ${raw(CHEVRON)}
        `;
      }

      return html`
        <span class="cat-chip" style="--c:${category.color}">${category.pic}</span>
        <span class="select-button__text">${category.name}</span>
        ${raw(CHEVRON)}
      `;
    }

    function walletOptions() {
      return wallets.map((wallet) => html`
        <option value="${wallet.id}"${wallet.id === state.walletId ? raw(' selected') : ''}>
          ${wallet.name} · ${wallet.currency} (${formatMoney(wallet.amount, wallet.currency)})
        </option>
      `).join('');
    }

    const title = isEdit ? 'Операция' : 'Новая операция';

    const element = elementFromHtml(html`
      <div class="screen screen--form">
        <header class="topbar topbar--bordered">
          ${raw(BACK_BUTTON)}
          <div class="topbar__title">${title}</div>
          <span></span>
        </header>

        <main class="screen__body form-body">
          <div class="segmented" role="group" aria-label="Тип операции">
            <button type="button" class="segmented__option${state.dir === '-' ? ' is-active' : ''}" data-dir="-">Расход</button>
            <button type="button" class="segmented__option${state.dir === '+' ? ' is-active' : ''}" data-dir="+">Доход</button>
          </div>

          <div class="field">
            <span class="field__label">Категория</span>
            <div class="field__row">
              <button type="button" class="select-button" data-action="pick-category">
                <span class="select-button__inner" data-ref="category">${raw(categoryButtonMarkup())}</span>
              </button>
              <button type="button" class="square-button" data-action="new-category" aria-label="Создать категорию">
                ${raw(icons.plus)}
              </button>
            </div>
          </div>

          <label class="field">
            <span class="field__label">Кошелёк</span>
            <select class="input" data-field="wallet">
              ${raw(walletOptions())}
            </select>
          </label>

          <label class="field">
            <span class="field__label">Наименование</span>
            <input
              class="input"
              type="text"
              data-field="name"
              maxlength="200"
              autocomplete="off"
              placeholder="${currentCategory()?.name ?? 'Наименование'}"
              value="${state.name}"
            >
          </label>

          <div class="field">
            <span class="field__label">Сумма</span>
            <div class="amount-row">
              <input
                class="input input--amount"
                type="text"
                inputmode="decimal"
                data-field="amount"
                autocomplete="off"
                placeholder="0,00"
                value="${state.amount}"
                autofocus
              >
              <span class="amount-currency" data-ref="currency">${currentWallet()?.currency ?? settings.defaultCurrency}</span>
            </div>
          </div>

          <label class="field">
            <span class="field__label">Дата и время</span>
            <input class="input" type="datetime-local" data-field="datetime" value="${state.datetime}">
          </label>

          <label class="field">
            <span class="field__label">Примечание</span>
            <textarea class="input input--area" data-field="comment" maxlength="1000" placeholder="Необязательно">${state.comment}</textarea>
          </label>

          <p class="form-error" data-ref="error" hidden></p>
        </main>

        <footer class="form-footer">
          <button type="button" class="button button--primary button--wide" data-action="save">
            Сохранить
          </button>
          ${isEdit ? raw(html`
            <button type="button" class="button button--danger-ghost button--wide" data-action="delete">
              Удалить операцию
            </button>
          `) : ''}
        </footer>
      </div>
    `);

    const refs = {
      category: element.querySelector('[data-ref="category"]'),
      wallet: element.querySelector('[data-field="wallet"]'),
      name: element.querySelector('[data-field="name"]'),
      amount: element.querySelector('[data-field="amount"]'),
      datetime: element.querySelector('[data-field="datetime"]'),
      comment: element.querySelector('[data-field="comment"]'),
      currency: element.querySelector('[data-ref="currency"]'),
      error: element.querySelector('[data-ref="error"]'),
      save: element.querySelector('[data-action="save"]'),
    };

    function updateStateFromForm() {
      state.amount = refs.amount.value;
      state.name = refs.name.value;
      state.datetime = refs.datetime.value;
      state.comment = refs.comment.value;
    }

    function persistDraft() {
      if (isEdit) {
        return;
      }
      operationDraft.set({
        dir: state.dir,
        categoryId: state.categoryId,
        walletId: state.walletId,
        walletTouched: state.walletTouched,
        amount: state.amount,
        datetime: state.datetime,
        name: state.name,
        comment: state.comment,
      });
    }

    function syncCategoryUi() {
      const category = currentCategory();
      refs.category.innerHTML = categoryButtonMarkup();
      refs.name.placeholder = category?.name ?? 'Наименование';
    }

    function syncWalletUi() {
      const wallet = currentWallet();
      if (wallet) {
        state.walletId = wallet.id;
        refs.wallet.value = wallet.id;
        refs.currency.textContent = wallet.currency;
      }
    }

    function applyDefaultWalletForCategory() {
      if (state.walletTouched) {
        return;
      }

      const category = currentCategory();
      const lastWalletId = category?.lastWalletId;
      const nextWalletId = lastWalletId && wallets.some((wallet) => wallet.id === lastWalletId)
        ? lastWalletId
        : defaultWallet?.id ?? null;

      if (nextWalletId) {
        state.walletId = nextWalletId;
        syncWalletUi();
      }
    }

    function showFormError(message) {
      refs.error.textContent = message;
      refs.error.hidden = false;
      refs.error.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    function clearFormError() {
      refs.error.hidden = true;
    }

    function setDir(nextDir) {
      if (state.dir === nextDir) {
        return;
      }

      updateStateFromForm();
      state.dir = nextDir;

      const candidates = categoriesForDir(nextDir);
      if (!candidates.some((category) => category.id === state.categoryId)) {
        state.categoryId = candidates[0]?.id ?? null;
      }

      element.querySelectorAll('[data-dir]').forEach((button) => {
        button.classList.toggle('is-active', button.dataset.dir === nextDir);
      });

      syncCategoryUi();
      applyDefaultWalletForCategory();
      persistDraft();
      clearFormError();
    }

    function selectCategory(categoryId) {
      const category = categoriesById.get(categoryId);
      if (!category) {
        return;
      }

      updateStateFromForm();
      state.categoryId = categoryId;
      syncCategoryUi();
      applyDefaultWalletForCategory();
      persistDraft();
      clearFormError();
    }

    function openCategoryPicker() {
      updateStateFromForm();
      persistDraft();

      const rows = categoryPickerRows(categories, state.dir)
        .filter(({ category }) => !isTransferCategoryId(category.id));

      const content = rows.length > 0
        ? html`<div class="cat-list">
            ${raw(rows.map(({ category, depth }) => html`
              <button
                type="button"
                class="cat-row${depth > 0 ? ' cat-row--child' : ''}"
                style="--indent:${Math.min(depth, 3) * 20}px"
                data-category-id="${category.id}"
              >
                <span class="cat-chip" style="--c:${category.color}">${category.pic}</span>
                <span class="cat-row__main">
                  <span class="cat-row__name">${category.name}</span>
                  <span class="cat-row__meta">${category.isSystem ? 'Системная категория' : 'Уровень ' + (category.level + 1)}</span>
                </span>
                ${category.id === state.categoryId ? raw(icons.check) : ''}
              </button>
            `).join(''))}
          </div>`
        : html`
            <div class="empty">
              <span class="empty__icon">🗂️</span>
              <span class="empty__title">В этом направлении пока нет категорий</span>
              <p>Создайте категорию через кнопку «+» рядом с полем категории.</p>
            </div>
          `;

      const sheet = openSheet({
        title: 'Категория',
        subtitle: state.dir === '-' ? 'Расходы' : 'Доходы',
        content,
        flush: rows.length > 0,
      });

      sheet.root.addEventListener('click', (event) => {
        const option = event.target.closest('[data-category-id]');
        if (!option) {
          return;
        }
        selectCategory(option.dataset.categoryId);
        sheet.close();
      });
    }

    async function save() {
      if (refs.save.disabled) {
        return;
      }

      updateStateFromForm();
      const category = currentCategory();
      const wallet = currentWallet();
      const amount = parseAmountInput(state.amount);

      if (!category) {
        showFormError('Выберите категорию.');
        return;
      }
      if (!wallet) {
        showFormError('Выберите кошелёк.');
        return;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        showFormError('Введите сумму больше нуля.');
        refs.amount.focus();
        return;
      }

      const payload = {
        dir: state.dir,
        categoryId: category.id,
        walletId: wallet.id,
        amount,
        datetime: state.datetime || toLocalInput(),
        name: state.name.trim(),
        comment: state.comment.trim(),
      };

      refs.save.disabled = true;
      clearFormError();

      try {
        if (isEdit) {
          await app.operations.update(operation.id, payload);
        } else {
          await app.operations.create(payload);
        }

        operationDraft.clear();
        showToast(isEdit ? 'Операция обновлена.' : 'Операция добавлена.', { type: 'success' });
        navigate('home', {}, { replace: true });
      } catch (error) {
        showFormError(error?.message ?? 'Не удалось сохранить операцию.');
      } finally {
        refs.save.disabled = false;
      }
    }

    async function remove() {
      const confirmed = await confirmSheet({
        title: 'Удалить операцию?',
        message: 'Баланс кошелька будет пересчитан, действие нельзя отменить.',
        confirmLabel: 'Удалить',
      });

      if (!confirmed) {
        return;
      }

      try {
        await app.operations.delete(operation.id);
        operationDraft.clear();
        showToast('Операция удалена.', { type: 'success' });
        navigate('home', {}, { replace: true });
      } catch (error) {
        showFormError(error?.message ?? 'Не удалось удалить операцию.');
      }
    }

    element.addEventListener('click', async (event) => {
      const dirButton = event.target.closest('[data-dir]');
      if (dirButton) {
        setDir(dirButton.dataset.dir);
        return;
      }

      const actionTarget = event.target.closest('[data-action]');
      if (!actionTarget) {
        return;
      }

      switch (actionTarget.dataset.action) {
        case 'back':
          if (!isEdit) {
            operationDraft.clear();
          }
          back();
          break;
        case 'pick-category':
          openCategoryPicker();
          break;
        case 'new-category':
          updateStateFromForm();
          persistDraft();
          navigate('categories', {
            dir: state.dir,
            return: 'operation',
            new: '1',
          });
          break;
        case 'save':
          await save();
          break;
        case 'delete':
          await remove();
          break;
        default:
          break;
      }
    });

    element.addEventListener('input', (event) => {
      if (event.target.matches('[data-field]')) {
        updateStateFromForm();
        persistDraft();
        clearFormError();
      }
    });

    refs.wallet.addEventListener('change', () => {
      updateStateFromForm();
      state.walletId = refs.wallet.value;
      state.walletTouched = true;
      syncWalletUi();
      persistDraft();
    });

    requestAnimationFrame(() => {
      refs.amount.focus({ preventScroll: false });
    });

    return { element, title };
  },
};
