import { elementFromHtml, html, raw } from '../dom.js';
import { BACK_BUTTON, icons } from '../icons.js';
import {
  formatDateHeading,
  formatMoney,
  pluralize,
} from '../format.js';
import {
  buildCategoryRows,
  collectDescendantIds,
  indexById,
  toFeedItems,
} from '../data.js';
import { localDayKey, summarizeFeedItems } from '../analytics.js';
import { currentMonthRange, rangeFor, toDateInputValue } from '../periods.js';
import {
  ALL_OPERATIONS_PERIODS,
  customRangeMarkup,
  periodChipsMarkup,
  setActivePeriod,
} from '../period-ui.js';
import { openSheet } from '../sheet.js';

const TYPE_LABELS = {
  all: 'Все',
  expense: 'Расходы',
  income: 'Доходы',
  transfer: 'Переводы',
};

function feedRowMarkup(item) {
  return html`
    <li>
      <button type="button" class="op-row" data-open="${item.kind}" data-id="${item.id}">
        <span class="op-row__icon" style="--c:${item.color}">${item.icon}</span>
        <span class="op-row__main">
          <span class="op-row__name">${item.name}</span>
          <span class="op-row__sub">${item.subtitle}</span>
        </span>
        <span class="op-row__amount ${item.dir === '+' ? 'is-income' : 'is-expense'}">
          ${item.dir === '+' ? '+' : ''}${formatMoney(item.amount, item.currency)}
        </span>
      </button>
    </li>
  `;
}

function groupByDate(items) {
  const groups = new Map();

  for (const item of items) {
    const date = new Date(item.datetime);
    const key = Number.isNaN(date.getTime()) ? 'unknown' : localDayKey(date);
    const group = groups.get(key) ?? { key, datetime: item.datetime, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }

  return [...groups.values()];
}

export default {
  async render({ app, navigate, back }) {
    const [wallets, categories, operations] = await Promise.all([
      app.wallets.list(),
      app.categories.list(),
      app.operations.list(),
    ]);

    const walletsById = indexById(wallets);
    const categoriesById = indexById(categories);
    const feed = toFeedItems(operations, { walletsById, categoriesById });

    const now = new Date();
    const month = currentMonthRange(now);
    const state = {
      period: 'current-month',
      customFrom: toDateInputValue(month.fromDate),
      customTo: toDateInputValue(now),
      type: 'all',
      walletId: 'all',
      categoryId: 'all',
      search: '',
    };

    function currentRange() {
      return rangeFor(state.period, {
        customFrom: state.customFrom,
        customTo: state.customTo,
      });
    }

    function categoryFilterIds(filters) {
      if (filters.categoryId === 'all') {
        return null;
      }
      const ids = collectDescendantIds(categories, filters.categoryId);
      ids.add(filters.categoryId);
      return ids;
    }

    function filterFeed(items, filters) {
      const range = currentRange();
      const categoryIds = categoryFilterIds(filters);
      const query = filters.search.trim().toLowerCase();

      return items.filter((item) => {
        if (item.datetime < range.from || item.datetime > range.to) {
          return false;
        }

        if (filters.type === 'transfer' && item.kind !== 'transfer') {
          return false;
        }
        if (
          filters.type !== 'all'
          && filters.type !== 'transfer'
          && (item.kind !== 'operation' || item.dir !== (filters.type === 'income' ? '+' : '-'))
        ) {
          return false;
        }

        if (filters.walletId !== 'all' && !(item.walletIds ?? []).includes(filters.walletId)) {
          return false;
        }

        if (categoryIds && (item.kind !== 'operation' || !categoryIds.has(item.categoryId))) {
          return false;
        }

        if (query) {
          const haystack = `${item.name ?? ''}\n${item.comment ?? ''}`.toLowerCase();
          if (!haystack.includes(query)) {
            return false;
          }
        }

        return true;
      });
    }

    function filterLabels(filters = state) {
      const labels = [];

      if (filters.type !== 'all') {
        labels.push(TYPE_LABELS[filters.type]);
      }
      if (filters.walletId !== 'all') {
        labels.push(walletsById.get(filters.walletId)?.name ?? 'Кошелёк');
      }
      if (filters.categoryId !== 'all') {
        labels.push(categoriesById.get(filters.categoryId)?.name ?? 'Категория');
      }
      if (filters.search.trim()) {
        labels.push(`«${filters.search.trim()}»`);
      }

      return labels;
    }

    function summaryMarkup(items) {
      const totals = summarizeFeedItems(items, { categoriesById });

      if (totals.length === 0) {
        return html`
          <div class="summary summary--empty">
            ${state.type === 'transfer'
              ? 'Переводы не входят в итоги доходов и расходов.'
              : 'Нет доходов и расходов за выбранный период.'}
          </div>
        `;
      }

      return html`
        <div class="summary">
          ${raw(totals.map((entry) => html`
            <div class="summary__row">
              <span class="summary__block">
                <span class="summary__label">Доходы</span>
                <strong class="summary__value is-income">+${formatMoney(entry.income, entry.currency)}</strong>
              </span>
              <span class="summary__divider" aria-hidden="true"></span>
              <span class="summary__block summary__block--expense">
                <span class="summary__label">Расходы</span>
                <strong class="summary__value">${formatMoney(entry.expense, entry.currency)}</strong>
              </span>
            </div>
          `).join(''))}
        </div>
      `;
    }

    function listMarkup(items) {
      if (items.length === 0) {
        const hasFilters = filterLabels().length > 0;
        return html`
          <div class="card empty">
            <span class="empty__icon">🔍</span>
            <span class="empty__title">Операций не найдено</span>
            <p>Измените период или настройки фильтров.</p>
            ${hasFilters
              ? raw('<button type="button" class="button button--ghost" data-action="reset-filters">Сбросить фильтры</button>')
              : ''}
          </div>
        `;
      }

      return html`
        <div class="op-groups">
          ${raw(groupByDate(items).map((group) => html`
            <section class="op-group">
              <h2 class="op-group__title">
                <span>${formatDateHeading(group.datetime)}</span>
                <span class="op-group__count">
                  ${group.items.length} ${pluralize(group.items.length, 'операция', 'операции', 'операций')}
                </span>
              </h2>
              <div class="card card--flat">
                <ul class="op-list">${raw(group.items.map(feedRowMarkup).join(''))}</ul>
              </div>
            </section>
          `).join(''))}
        </div>
      `;
    }

    function activeFiltersMarkup() {
      const labels = filterLabels();

      if (labels.length === 0) {
        return '';
      }

      return html`
        <div class="active-filters">
          <span>Фильтры: ${labels.join(' · ')}</span>
          <button type="button" class="text-button" data-action="reset-filters">Сбросить</button>
        </div>
      `;
    }

    function categoryOptionsHtml(selectedId) {
      return ['-', '+'].map((dir) => {
        const rows = buildCategoryRows(categories, { dir });
        if (rows.length === 0) {
          return '';
        }

        const options = rows.map(({ category, depth }) => html`
          <option value="${category.id}"${category.id === selectedId ? raw(' selected') : ''}>
            ${'\u00A0\u00A0'.repeat(depth)}${category.pic} ${category.name}
          </option>
        `).join('');

        return html`
          <optgroup label="${dir === '-' ? 'Расходы' : 'Доходы'}">${raw(options)}</optgroup>
        `;
      }).join('');
    }

    const element = elementFromHtml(html`
      <div class="screen">
        <header class="topbar topbar--bordered">
          ${raw(BACK_BUTTON)}
          <div class="topbar__title">Все операции</div>
          <button type="button" class="icon-button" data-action="open-filters" aria-label="Фильтры">
            ${raw(icons.filter)}
            <span class="icon-button__badge" data-ref="filter-badge" hidden></span>
          </button>
        </header>

        <main class="screen__body">
          <div class="period-controls" data-ref="period">
            ${raw(periodChipsMarkup(ALL_OPERATIONS_PERIODS, state.period))}
            ${raw(customRangeMarkup({
              from: state.customFrom,
              to: state.customTo,
              hidden: state.period !== 'custom',
            }))}
          </div>

          <div data-ref="active"></div>
          <div data-ref="summary"></div>
          <div data-ref="list"></div>
        </main>
      </div>
    `);

    const refs = {
      period: element.querySelector('[data-ref="period"]'),
      active: element.querySelector('[data-ref="active"]'),
      summary: element.querySelector('[data-ref="summary"]'),
      list: element.querySelector('[data-ref="list"]'),
      filterBadge: element.querySelector('[data-ref="filter-badge"]'),
      range: element.querySelector('[data-ref="custom-range"]'),
      rangeFrom: element.querySelector('[data-ref="range-from"]'),
      rangeTo: element.querySelector('[data-ref="range-to"]'),
    };

    function paint() {
      const items = filterFeed(feed, state);
      const filterCount = filterLabels().length;

      refs.active.innerHTML = activeFiltersMarkup();
      refs.summary.innerHTML = summaryMarkup(items);
      refs.list.innerHTML = listMarkup(items);
      refs.filterBadge.hidden = filterCount === 0;
      refs.filterBadge.textContent = String(filterCount);
    }

    function resetFilters() {
      state.type = 'all';
      state.walletId = 'all';
      state.categoryId = 'all';
      state.search = '';
    }

    function openFilterSheet() {
      const draft = {
        type: state.type,
        walletId: state.walletId,
        categoryId: state.categoryId,
        search: state.search,
      };

      const content = html`
        <div class="stack">
          <div class="field">
            <span class="field__label">Тип операции</span>
            <div class="chip-row chip-row--wrap" data-ref="type-chips">
              ${raw(Object.entries(TYPE_LABELS).map(([id, label]) => html`
                <button
                  type="button"
                  class="chip${draft.type === id ? ' is-active' : ''}"
                  data-type="${id}"
                >${label}</button>
              `).join(''))}
            </div>
          </div>

          <label class="field">
            <span class="field__label">Кошелёк</span>
            <select class="input" data-ref="wallet">
              <option value="all"${draft.walletId === 'all' ? raw(' selected') : ''}>Все кошельки</option>
              ${raw(wallets.map((wallet) => html`
                <option value="${wallet.id}"${wallet.id === draft.walletId ? raw(' selected') : ''}>
                  ${wallet.name} · ${wallet.currency}
                </option>
              `).join(''))}
            </select>
          </label>

          <label class="field">
            <span class="field__label">Категория</span>
            <select class="input" data-ref="category">
              <option value="all"${draft.categoryId === 'all' ? raw(' selected') : ''}>Все категории</option>
              ${raw(categoryOptionsHtml(draft.categoryId))}
            </select>
            <span class="field__hint">Родительская категория включает все свои подкатегории.</span>
          </label>

          <label class="field">
            <span class="field__label">Поиск</span>
            <input
              class="input"
              type="search"
              data-ref="search"
              value="${draft.search}"
              autocomplete="off"
              placeholder="Название или комментарий"
            >
          </label>

          <p class="muted" data-ref="preview"></p>
        </div>
      `;

      const sheet = openSheet({
        title: 'Фильтры',
        content,
        footer: html`
          <button type="button" class="button button--ghost" data-reset>Сбросить</button>
          <button type="button" class="button button--primary" data-apply>Применить</button>
        `,
      });

      const typeChips = sheet.body.querySelector('[data-ref="type-chips"]');
      const walletSelect = sheet.body.querySelector('[data-ref="wallet"]');
      const categorySelect = sheet.body.querySelector('[data-ref="category"]');
      const searchInput = sheet.body.querySelector('[data-ref="search"]');
      const preview = sheet.body.querySelector('[data-ref="preview"]');

      function syncDraftFromControls() {
        draft.walletId = walletSelect.value;
        draft.categoryId = categorySelect.value;
        draft.search = searchInput.value;
      }

      function updatePreview() {
        const count = filterFeed(feed, draft).length;
        preview.textContent = `${count} ${pluralize(count, 'операция', 'операции', 'операций')} по выбранным условиям.`;
      }

      function paintTypeChips() {
        for (const chip of typeChips.querySelectorAll('[data-type]')) {
          chip.classList.toggle('is-active', chip.dataset.type === draft.type);
        }
      }

      typeChips.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-type]');
        if (!chip) {
          return;
        }
        draft.type = chip.dataset.type;
        paintTypeChips();
        updatePreview();
      });

      walletSelect.addEventListener('change', () => {
        syncDraftFromControls();
        updatePreview();
      });
      categorySelect.addEventListener('change', () => {
        syncDraftFromControls();
        updatePreview();
      });
      searchInput.addEventListener('input', () => {
        syncDraftFromControls();
        updatePreview();
      });

      sheet.footer.querySelector('[data-reset]').addEventListener('click', () => {
        draft.type = 'all';
        draft.walletId = 'all';
        draft.categoryId = 'all';
        draft.search = '';
        walletSelect.value = 'all';
        categorySelect.value = 'all';
        searchInput.value = '';
        paintTypeChips();
        updatePreview();
      });

      sheet.footer.querySelector('[data-apply]').addEventListener('click', () => {
        syncDraftFromControls();
        Object.assign(state, draft);
        sheet.close();
        paint();
      });

      updatePreview();
    }

    refs.period.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-period]');
      if (!chip) {
        return;
      }

      state.period = chip.dataset.period;
      setActivePeriod(refs.period, state.period);
      refs.range.hidden = state.period !== 'custom';
      paint();
    });

    refs.period.addEventListener('change', () => {
      state.customFrom = refs.rangeFrom.value;
      state.customTo = refs.rangeTo.value;
      paint();
    });

    element.addEventListener('click', (event) => {
      if (event.target.closest('[data-action="back"]')) {
        back();
        return;
      }

      if (event.target.closest('[data-action="open-filters"]')) {
        openFilterSheet();
        return;
      }

      if (event.target.closest('[data-action="reset-filters"]')) {
        resetFilters();
        paint();
        return;
      }

      const openTarget = event.target.closest('[data-open]');
      if (openTarget) {
        if (openTarget.dataset.open === 'transfer') {
          navigate('transfer', { pairId: openTarget.dataset.id, from: 'all-operations' });
        } else {
          navigate('operation', { id: openTarget.dataset.id });
        }
      }
    });

    paint();

    return { element, title: 'Все операции' };
  },
};
