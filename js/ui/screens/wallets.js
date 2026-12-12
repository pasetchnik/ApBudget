import { elementFromHtml, html, raw } from '../dom.js';
import { BACK_BUTTON, icons } from '../icons.js';
import { formatMoney, parseAmountInput } from '../format.js';
import { confirmSheet, openSheet, showSheetError } from '../sheet.js';
import { showToast } from '../toast.js';
import { COMMON_CURRENCIES } from '../../../src/db/schema.js';
import { getCurrencySymbol } from '../../../src/core/money.js';

function currencyOptions(current) {
  const codes = [...new Set([...COMMON_CURRENCIES, current].filter(Boolean))];

  return codes.map((code) => {
    const symbol = getCurrencySymbol(code);
    const label = symbol && symbol !== code ? `${code} · ${symbol}` : code;
    return html`
      <option value="${code}"${code === current ? raw(' selected') : ''}>${label}</option>
    `;
  }).join('');
}

export default {
  async render({ app, navigate, back }) {
    const [settings, initialWallets] = await Promise.all([
      app.settings.get(),
      app.wallets.list(),
    ]);

    let wallets = initialWallets;

    const element = elementFromHtml(html`
      <div class="screen screen--with-dock">
        <header class="topbar topbar--bordered">
          ${raw(BACK_BUTTON)}
          <div class="topbar__title">Кошельки</div>
          <button type="button" class="icon-button" data-action="add-wallet" aria-label="Добавить кошелёк">
            ${raw(icons.plus)}
          </button>
        </header>

        <main class="screen__body">
          <div data-ref="list"></div>
          <p class="hint-card">
            Баланс кошелька рассчитывается из операций. Начальный баланс нового кошелька
            создаётся операцией «Начальный остаток».
          </p>
        </main>

        <div class="dock">
          <button type="button" class="button button--primary button--wide" data-action="transfer">
            ${raw(icons.transfer)}
            Перевод между кошельками
          </button>
        </div>
      </div>
    `);

    const listSlot = element.querySelector('[data-ref="list"]');

    function listMarkup() {
      if (wallets.length === 0) {
        return html`
          <div class="card empty">
            <span class="empty__icon">👛</span>
            <span class="empty__title">Кошельков нет</span>
            <p>Добавьте кошелёк, чтобы учитывать операции.</p>
            <button type="button" class="button button--primary" data-action="add-wallet">Добавить кошелёк</button>
          </div>
        `;
      }

      return html`
        <div class="card wallet-list">
          ${raw(wallets.map((wallet) => html`
            <button type="button" class="wallet-row" data-wallet-id="${wallet.id}">
              <span class="wallet-row__icon">${raw(icons.wallet)}</span>
              <span class="wallet-row__main">
                <span class="wallet-row__name">
                  <span>${wallet.name}</span>
                  ${wallet.isDefault ? raw('<span class="badge">По умолчанию</span>') : ''}
                </span>
                <span class="wallet-row__meta">${wallet.currency}</span>
              </span>
              <span class="wallet-row__amount${wallet.amount < 0 ? ' is-negative' : ''}">
                ${formatMoney(wallet.amount, wallet.currency)}
              </span>
            </button>
          `).join(''))}
        </div>
      `;
    }

    async function reload() {
      wallets = await app.wallets.list();
      listSlot.innerHTML = listMarkup();
    }

    function renderList() {
      listSlot.innerHTML = listMarkup();
    }

    function openCreateSheet() {
      const content = html`
        <form data-form="wallet" novalidate>
          <div class="stack">
            <label class="field">
              <span class="field__label">Название</span>
              <input
                class="input"
                type="text"
                name="name"
                maxlength="60"
                autocomplete="off"
                placeholder="Банк. карта / Накопления"
                autofocus
              >
            </label>

            <label class="field">
              <span class="field__label">Валюта</span>
              <select class="input" name="currency">
                ${raw(currencyOptions(settings.defaultCurrency))}
              </select>
            </label>

            <label class="field">
              <span class="field__label">Начальный баланс</span>
              <input
                class="input input--amount"
                type="text"
                inputmode="decimal"
                name="balance"
                autocomplete="off"
                placeholder="0,00"
              >
              <span class="field__hint">Необязательно. Можно указать отрицательный баланс.</span>
            </label>
          </div>
        </form>
      `;

      const sheet = openSheet({
        title: 'Новый кошелёк',
        content,
        footer: html`
          <button type="button" class="button button--ghost" data-cancel>Отмена</button>
          <button type="button" class="button button--primary" data-save>Добавить</button>
        `,
      });

      const form = sheet.body.querySelector('[data-form="wallet"]');
      const saveButton = sheet.footer.querySelector('[data-save]');

      async function saveWallet() {
        if (saveButton.disabled) {
          return;
        }

        const name = form.elements.name.value.trim();
        const currency = form.elements.currency.value;
        const balanceText = form.elements.balance.value.trim();
        const balance = balanceText ? parseAmountInput(balanceText) : 0;

        if (!name) {
          showSheetError(sheet, 'Введите название кошелька.');
          return;
        }
        if (!Number.isFinite(balance)) {
          showSheetError(sheet, 'Проверьте начальный баланс.');
          return;
        }

        saveButton.disabled = true;
        let wallet = null;

        try {
          wallet = await app.wallets.create({ name, currency });

          if (balance !== 0) {
            await app.operations.createOpeningBalance({
              walletId: wallet.id,
              amount: Math.abs(balance),
              dir: balance > 0 ? '+' : '-',
            });
          }

          await reload();
          sheet.close();
          showToast('Кошелёк добавлен.', { type: 'success' });
        } catch (error) {
          if (wallet) {
            try {
              await app.wallets.delete(wallet.id);
            } catch {
              // Если удалить не удалось, покажем исходную ошибку.
            }
          }
          showSheetError(sheet, error?.message ?? 'Не удалось добавить кошелёк.');
        } finally {
          saveButton.disabled = false;
        }
      }

      saveButton.addEventListener('click', saveWallet);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        saveWallet();
      });
      sheet.footer.querySelector('[data-cancel]').addEventListener('click', () => sheet.close());
    }

    function openEditSheet(wallet) {
      const content = html`
        <form data-form="wallet" novalidate>
          <div class="stack">
            <label class="field">
              <span class="field__label">Название</span>
              <input
                class="input"
                type="text"
                name="name"
                maxlength="60"
                autocomplete="off"
                value="${wallet.name}"
                autofocus
              >
            </label>

            <label class="field">
              <span class="field__label">Валюта</span>
              <select class="input" name="currency">
                ${raw(currencyOptions(wallet.currency))}
              </select>
              <span class="field__hint">Валюту можно менять, пока у кошелька нет операций.</span>
            </label>

            <label class="check-row">
              <input
                type="checkbox"
                name="isDefault"
                ${wallet.isDefault ? raw('checked disabled') : ''}
              >
              <span class="check-row__main">
                <span>Кошелёк по умолчанию</span>
                <span>${wallet.isDefault ? 'Сначала назначьте другой кошелёк основным.' : 'Показывать баланс на главном экране.'}</span>
              </span>
            </label>
          </div>
        </form>
      `;

      const sheet = openSheet({
        title: 'Изменить кошелёк',
        content,
        footer: html`
          <button type="button" class="button button--danger-ghost" data-delete>Удалить</button>
          <button type="button" class="button button--primary" data-save>Сохранить</button>
        `,
      });

      const form = sheet.body.querySelector('[data-form="wallet"]');
      const saveButton = sheet.footer.querySelector('[data-save]');

      async function saveWallet() {
        if (saveButton.disabled) {
          return;
        }

        const name = form.elements.name.value.trim();
        const currency = form.elements.currency.value;
        const makeDefault = form.elements.isDefault.checked;

        if (!name) {
          showSheetError(sheet, 'Введите название кошелька.');
          return;
        }

        const patch = { name, currency };
        if (makeDefault && !wallet.isDefault) {
          patch.isDefault = true;
        }

        saveButton.disabled = true;

        try {
          await app.wallets.update(wallet.id, patch);
          await reload();
          sheet.close();
          showToast('Кошелёк обновлён.', { type: 'success' });
        } catch (error) {
          showSheetError(sheet, error?.message ?? 'Не удалось обновить кошелёк.');
        } finally {
          saveButton.disabled = false;
        }
      }

      saveButton.addEventListener('click', saveWallet);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        saveWallet();
      });

      sheet.footer.querySelector('[data-delete]').addEventListener('click', async () => {
        const otherWallet = wallets.find((item) => item.id !== wallet.id);
        const confirmed = await confirmSheet({
          title: 'Удалить кошелёк?',
          message: wallet.isDefault && otherWallet
            ? `Кошелёк по умолчанию будет удалён, основным станет «${otherWallet.name}».`
            : 'Удалить можно только кошелёк без операций. Действие нельзя отменить.',
          confirmLabel: 'Удалить',
        });

        if (!confirmed) {
          return;
        }

        const newDefaultWalletId = wallet.isDefault && otherWallet
          ? otherWallet.id
          : undefined;

        try {
          await app.wallets.delete(wallet.id, { newDefaultWalletId });
          await reload();
          sheet.close();
          showToast('Кошелёк удалён.', { type: 'success' });
        } catch (error) {
          showSheetError(sheet, error?.message ?? 'Не удалось удалить кошелёк.');
        }
      });
    }

    element.addEventListener('click', (event) => {
      const action = event.target.closest('[data-action="back"]');
      if (action) {
        back();
        return;
      }

      const addButton = event.target.closest('[data-action="add-wallet"]');
      if (addButton) {
        openCreateSheet();
        return;
      }

      const transfer = event.target.closest('[data-action="transfer"]');
      if (transfer) {
        navigate('transfer');
        return;
      }

      const walletRow = event.target.closest('[data-wallet-id]');
      if (walletRow) {
        const wallet = wallets.find((item) => item.id === walletRow.dataset.walletId);
        if (wallet) {
          openEditSheet(wallet);
        }
      }
    });

    renderList();

    return { element, title: 'Кошельки' };
  },
};
