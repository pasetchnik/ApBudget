import { elementFromHtml, html, raw } from '../dom.js';
import { BACK_BUTTON } from '../icons.js';
import { formatMoney, parseAmountInput, toLocalInput } from '../format.js';
import { confirmSheet, showSheetError } from '../sheet.js';
import { showToast } from '../toast.js';

function emptyScreen(title = 'Перевод') {
  return { element: elementFromHtml(`<div class="screen" data-title="${title}"></div>`), title };
}

export default {
  async render({ app, params, navigate, back }) {
    const isEdit = Boolean(params.pairId);

    const wallets = await app.wallets.list();

    let pair = null;

    if (isEdit) {
      pair = await app.transfers.get(params.pairId);

      if (!pair) {
        showToast('Перевод не найден.', { type: 'error' });
        navigate('wallets', {}, { replace: true });
        return emptyScreen();
      }
    }

    if (wallets.length < 2) {
      const element = elementFromHtml(html`
        <div class="screen">
          <header class="topbar topbar--bordered">
            ${raw(BACK_BUTTON)}
            <div class="topbar__title">Перевод</div>
            <span></span>
          </header>
          <main class="screen__body">
            <div class="card stub">
              <span class="stub__icon">${raw('↔')}</span>
              <h2>Нужно минимум два кошелька</h2>
              <p>Добавьте второй кошелёк, чтобы переводить средства между ними.</p>
              <button type="button" class="button button--primary" data-action="back">К кошелькам</button>
            </div>
          </main>
        </div>
      `);

      element.addEventListener('click', (event) => {
        if (event.target.closest('[data-action="back"]')) {
          back();
        }
      });

      return { element, title: 'Перевод' };
    }

    const defaultWallet = wallets.find((wallet) => wallet.isDefault) ?? wallets[0];
    const walletById = (id) => wallets.find((wallet) => wallet.id === id) ?? null;
    const fallbackTarget = wallets.find((wallet) => wallet.id !== defaultWallet.id) ?? wallets[0];

    const state = {
      fromWalletId: pair?.fromOperation.walletId ?? defaultWallet.id,
      toWalletId: pair?.toOperation.walletId ?? fallbackTarget.id,
      amountFrom: pair ? String(pair.fromOperation.amount) : '',
      amountTo: pair ? String(pair.toOperation.amount) : '',
      datetime: pair ? toLocalInput(pair.fromOperation.datetime) : toLocalInput(),
      name: pair?.fromOperation.name ?? '',
      comment: pair?.fromOperation.comment ?? '',
    };

    if (state.fromWalletId === state.toWalletId) {
      state.toWalletId = wallets.find((wallet) => wallet.id !== state.fromWalletId)?.id ?? state.toWalletId;
    }

    const title = isEdit ? 'Перевод' : 'Новый перевод';

    function optionsMarkup() {
      return wallets.map((wallet) => html`
        <option value="${wallet.id}">${wallet.name} · ${wallet.currency} (${formatMoney(wallet.amount, wallet.currency)})</option>
      `).join('');
    }

    const element = elementFromHtml(html`
      <div class="screen screen--form">
        <header class="topbar topbar--bordered">
          ${raw(BACK_BUTTON)}
          <div class="topbar__title">${title}</div>
          <span></span>
        </header>

        <main class="screen__body form-body">
          <form data-form="transfer" novalidate>
            <div class="stack">
              <label class="field">
                <span class="field__label">Списать с</span>
                <select class="input" name="fromWallet">${raw(optionsMarkup())}</select>
              </label>

              <div class="transfer-arrow" aria-hidden="true">${raw('↓')}</div>

              <label class="field">
                <span class="field__label">Зачислить на</span>
                <select class="input" name="toWallet">${raw(optionsMarkup())}</select>
              </label>

              <div class="field">
                <span class="field__label">Сумма списания</span>
                <div class="amount-row">
                  <input
                    class="input input--amount"
                    type="text"
                    inputmode="decimal"
                    name="amountFrom"
                    autocomplete="off"
                    placeholder="0,00"
                    value="${state.amountFrom}"
                    autofocus
                  >
                  <span class="amount-currency" data-ref="fromCurrency"></span>
                </div>
              </div>

              <div class="field" data-ref="amountToField" hidden>
                <span class="field__label">Сумма зачисления</span>
                <div class="amount-row">
                  <input
                    class="input input--amount"
                    type="text"
                    inputmode="decimal"
                    name="amountTo"
                    autocomplete="off"
                    placeholder="0,00"
                    value="${state.amountTo}"
                  >
                  <span class="amount-currency" data-ref="toCurrency"></span>
                </div>
                <span class="field__hint">Валюты кошельков различаются — укажите сумму зачисления.</span>
              </div>

              <label class="field">
                <span class="field__label">Дата и время</span>
                <input class="input" type="datetime-local" name="datetime" value="${state.datetime}">
              </label>

              <label class="field">
                <span class="field__label">Наименование</span>
                <input
                  class="input"
                  type="text"
                  name="name"
                  maxlength="200"
                  autocomplete="off"
                  placeholder="Перевод"
                  value="${state.name}"
                >
              </label>

              <label class="field">
                <span class="field__label">Примечание</span>
                <textarea class="input input--area" name="comment" maxlength="1000" placeholder="Необязательно">${state.comment}</textarea>
              </label>
            </div>
          </form>

          <p class="form-error" data-ref="error" hidden></p>
        </main>

        <footer class="form-footer">
          <button type="button" class="button button--primary button--wide" data-action="save">Сохранить</button>
          ${isEdit ? raw(html`
            <button type="button" class="button button--danger-ghost button--wide" data-action="delete">Удалить перевод</button>
          `) : ''}
        </footer>
      </div>
    `);

    const form = element.querySelector('[data-form="transfer"]');
    const refs = {
      fromWallet: form.elements.fromWallet,
      toWallet: form.elements.toWallet,
      amountFrom: form.elements.amountFrom,
      amountTo: form.elements.amountTo,
      datetime: form.elements.datetime,
      name: form.elements.name,
      comment: form.elements.comment,
      fromCurrency: element.querySelector('[data-ref="fromCurrency"]'),
      toCurrency: element.querySelector('[data-ref="toCurrency"]'),
      amountToField: element.querySelector('[data-ref="amountToField"]'),
      error: element.querySelector('[data-ref="error"]'),
      save: element.querySelector('[data-action="save"]'),
    };

    refs.fromWallet.value = state.fromWalletId;
    refs.toWallet.value = state.toWalletId;

    function updateCurrencyFields() {
      const fromWallet = walletById(refs.fromWallet.value);
      const toWallet = walletById(refs.toWallet.value);
      const different = Boolean(fromWallet && toWallet && fromWallet.currency !== toWallet.currency);

      refs.fromCurrency.textContent = fromWallet?.currency ?? '';
      refs.toCurrency.textContent = toWallet?.currency ?? '';
      refs.amountToField.hidden = !different;

      if (!different) {
        refs.amountTo.value = '';
      }
    }

    function normalizeWallets(changed) {
      let from = refs.fromWallet.value;
      let to = refs.toWallet.value;

      if (from === to) {
        if (changed === 'from') {
          to = wallets.find((wallet) => wallet.id !== from)?.id ?? to;
        } else {
          from = wallets.find((wallet) => wallet.id !== to)?.id ?? from;
        }
      }

      refs.fromWallet.value = from;
      refs.toWallet.value = to;
      updateCurrencyFields();
    }

    function showFormError(message) {
      refs.error.textContent = message;
      refs.error.hidden = false;
      refs.error.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    function destination() {
      return params.from === 'home' ? 'home' : 'wallets';
    }

    async function save() {
      if (refs.save.disabled) {
        return;
      }

      const fromWallet = walletById(refs.fromWallet.value);
      const toWallet = walletById(refs.toWallet.value);
      const amountFrom = parseAmountInput(refs.amountFrom.value);
      const amountTo = parseAmountInput(refs.amountTo.value);
      const different = Boolean(fromWallet && toWallet && fromWallet.currency !== toWallet.currency);

      if (!fromWallet || !toWallet) {
        showFormError('Выберите кошельки.');
        return;
      }
      if (fromWallet.id === toWallet.id) {
        showFormError('Кошельки списания и зачисления должны различаться.');
        return;
      }
      if (!Number.isFinite(amountFrom) || amountFrom <= 0) {
        showFormError('Введите сумму списания больше нуля.');
        refs.amountFrom.focus();
        return;
      }
      if (different && (!Number.isFinite(amountTo) || amountTo <= 0)) {
        showFormError('Введите сумму зачисления больше нуля.');
        refs.amountTo.focus();
        return;
      }

      const payload = {
        fromWalletId: fromWallet.id,
        toWalletId: toWallet.id,
        amountFrom,
        datetime: refs.datetime.value || toLocalInput(),
        name: refs.name.value.trim(),
        comment: refs.comment.value.trim(),
      };

      if (different) {
        payload.amountTo = amountTo;
      }

      refs.save.disabled = true;
      refs.error.hidden = true;

      try {
        if (isEdit) {
          await app.transfers.update(params.pairId, payload);
        } else {
          await app.transfers.create(payload);
        }

        showToast(isEdit ? 'Перевод обновлён.' : 'Перевод создан.', { type: 'success' });
        navigate(destination(), {}, { replace: true });
      } catch (error) {
        showFormError(error?.message ?? 'Не удалось сохранить перевод.');
      } finally {
        refs.save.disabled = false;
      }
    }

    async function remove() {
      const confirmed = await confirmSheet({
        title: 'Удалить перевод?',
        message: 'Обе операции перевода будут удалены, балансы кошельков пересчитаются.',
        confirmLabel: 'Удалить',
      });

      if (!confirmed) {
        return;
      }

      try {
        await app.transfers.delete(params.pairId);
        showToast('Перевод удалён.', { type: 'success' });
        navigate(destination(), {}, { replace: true });
      } catch (error) {
        showFormError(error?.message ?? 'Не удалось удалить перевод.');
      }
    }

    refs.fromWallet.addEventListener('change', () => normalizeWallets('from'));
    refs.toWallet.addEventListener('change', () => normalizeWallets('to'));

    refs.amountFrom.addEventListener('input', () => {
      refs.error.hidden = true;
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      save();
    });

    element.addEventListener('click', async (event) => {
      const action = event.target.closest('[data-action]');
      if (!action) {
        return;
      }

      switch (action.dataset.action) {
        case 'back':
          back();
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

    updateCurrencyFields();

    requestAnimationFrame(() => {
      refs.amountFrom.focus({ preventScroll: false });
    });

    return { element, title: 'Перевод' };
  },
};
