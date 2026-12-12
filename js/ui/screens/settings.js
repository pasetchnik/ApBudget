import { elementFromHtml, html, raw } from '../dom.js';
import { BACK_BUTTON, icons } from '../icons.js';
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
    const settings = await app.settings.get();
    let currentCurrency = settings.defaultCurrency;

    const element = elementFromHtml(html`
      <div class="screen">
        <header class="topbar topbar--bordered">
          ${raw(BACK_BUTTON)}
          <div class="topbar__title">Настройки</div>
          <span></span>
        </header>

        <main class="screen__body">
          <section class="card profile">
            <span class="profile__avatar" aria-hidden="true">Л</span>
            <div class="profile__main">
              <span class="profile__name">Локальный режим</span>
              <span class="profile__status">Данные хранятся на этом устройстве. Google-аккаунт появится на Этапе 4.</span>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group__title">Основное</h2>
            <div class="card settings-card">
              <div class="settings-row">
                <label class="settings-row__label" for="default-currency">Валюта по умолчанию</label>
                <select id="default-currency" data-field="currency">
                  ${raw(currencyOptions(currentCurrency))}
                </select>
              </div>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group__title">Справочники</h2>
            <div class="card settings-card">
              <button type="button" class="row-link" data-nav="categories">
                <span class="row-link__icon">${raw(icons.categories)}</span>
                <span class="row-link__main">
                  <span class="row-link__title">Справочник категорий</span>
                  <span class="row-link__sub">Расходы и доходы, дерево до трёх уровней</span>
                </span>
                ${raw(icons.chevronRight)}
              </button>
              <button type="button" class="row-link" data-nav="wallets">
                <span class="row-link__icon">${raw(icons.wallet)}</span>
                <span class="row-link__main">
                  <span class="row-link__title">Справочник кошельков</span>
                  <span class="row-link__sub">Балансы, валюты и переводы</span>
                </span>
                ${raw(icons.chevronRight)}
              </button>
            </div>
          </section>

          <section class="settings-group">
            <h2 class="settings-group__title">О приложении</h2>
            <div class="card settings-card">
              <div class="settings-row">
                <span class="settings-row__label">Этап</span>
                <span class="settings-row__value">2 · Мобильный интерфейс</span>
              </div>
              <div class="settings-row">
                <span class="settings-row__label">Хранилище</span>
                <span class="settings-row__value">IndexedDB</span>
              </div>
            </div>
          </section>
        </main>
      </div>
    `);

    const select = element.querySelector('[data-field="currency"]');

    select.addEventListener('change', async () => {
      const nextCurrency = select.value;

      try {
        await app.settings.update({ defaultCurrency: nextCurrency });
        currentCurrency = nextCurrency;
        showToast('Валюта по умолчанию сохранена.', { type: 'success' });
      } catch (error) {
        select.value = currentCurrency;
        showToast(error?.message ?? 'Не удалось сохранить валюту.', { type: 'error' });
      }
    });

    element.addEventListener('click', (event) => {
      const action = event.target.closest('[data-action="back"]');
      if (action) {
        back();
        return;
      }

      const nav = event.target.closest('[data-nav]');
      if (nav) {
        navigate(nav.dataset.nav);
      }
    });

    return { element, title: 'Настройки' };
  },
};
