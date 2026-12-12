import { elementFromHtml, html, raw } from '../dom.js';
import { BACK_BUTTON, icons } from '../icons.js';
import {
  formatDateRange,
  formatFullDate,
  formatMoney,
  formatMonthBucket,
  formatPercent,
} from '../format.js';
import { indexById } from '../data.js';
import { buildBarBuckets, buildCategoryBreakdown } from '../analytics.js';
import {
  bucketModeForRange,
  currentMonthRange,
  isInRange,
  rangeFor,
  toDateInputValue,
} from '../periods.js';
import {
  REPORT_PERIODS,
  customRangeMarkup,
  periodChipsMarkup,
  setActivePeriod,
} from '../period-ui.js';
import {
  barHitTest,
  donutHitTest,
  drawBarChart,
  drawDonutChart,
} from '../charts.js';
import { getCurrencySymbol } from '../../../src/core/money.js';

const DONUT_THICKNESS = 28;

function cssVar(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export default {
  async render({ app, back }) {
    const [wallets, categories, settings, operations] = await Promise.all([
      app.wallets.list(),
      app.categories.list(),
      app.settings.get(),
      app.operations.list(),
    ]);

    const walletsById = indexById(wallets);
    const categoriesById = indexById(categories);

    function availableCurrencies() {
      const set = new Set([settings.defaultCurrency]);

      for (const operation of operations) {
        if (operation.transferPairId) {
          continue;
        }
        const category = categoriesById.get(operation.categoryId);
        if (!category || category.isSystem) {
          continue;
        }
        const wallet = walletsById.get(operation.walletId);
        if (wallet) {
          set.add(wallet.currency);
        }
      }

      return [...set].filter(Boolean).sort((left, right) => left.localeCompare(right));
    }

    const currencies = availableCurrencies();
    const now = new Date();
    const month = currentMonthRange(now);

    const state = {
      period: 'current-month',
      customFrom: toDateInputValue(month.fromDate),
      customTo: toDateInputValue(now),
      currency: currencies.includes(settings.defaultCurrency)
        ? settings.defaultCurrency
        : currencies[0] ?? settings.defaultCurrency,
      dir: '-',
      mode: 'donut',
      drillPath: [],
      selectedKey: null,
      selectedBarKey: null,
    };

    let lastBreakdown = null;

    function currentRange() {
      return rangeFor(state.period, {
        customFrom: state.customFrom,
        customTo: state.customTo,
      });
    }

    function rangeOperations() {
      const range = currentRange();
      return operations.filter((operation) => isInRange(operation.datetime, range));
    }

    function resetSelection() {
      state.drillPath = [];
      state.selectedKey = null;
      state.selectedBarKey = null;
    }

    function emptyMarkup() {
      return html`
        <div class="empty report-empty">
          <span class="empty__icon">📊</span>
          <span class="empty__title">Нет ${state.dir === '-' ? 'расходов' : 'доходов'} за период</span>
          <p>Измените период, валюту или тип данных.</p>
        </div>
      `;
    }

    function crumbsMarkup() {
      if (state.drillPath.length === 0) {
        return '';
      }

      const crumbs = [{ label: 'Все категории', depth: -1, current: false }];
      state.drillPath.forEach((id, index) => {
        crumbs.push({
          label: categoriesById.get(id)?.name ?? 'Категория',
          depth: index,
          current: index === state.drillPath.length - 1,
        });
      });

      return html`
        <div class="report-crumbs">
          ${raw(crumbs.map((crumb) => html`
            <button
              type="button"
              class="crumb${crumb.current ? ' is-current' : ''}"
              data-crumb="${crumb.depth}"
            >${crumb.label}</button>
          `).join(''))}
        </div>
      `;
    }

    function legendMarkup(items) {
      return items.map((item) => html`
        <div class="report-legend__row${item.key === state.selectedKey ? ' is-selected' : ''}">
          <button type="button" class="report-legend__main" data-legend-key="${item.key}">
            <span class="report-legend__dot" style="--c:${item.color}"></span>
            <span class="report-legend__meta">
              <span class="report-legend__name">${item.icon} ${item.name}</span>
              <span class="report-legend__sub">${formatPercent(item.percent)} от суммы</span>
            </span>
            <span class="report-legend__amount">${formatMoney(item.amount, state.currency)}</span>
          </button>
          ${item.drillable
            ? raw(html`
                <button
                  type="button"
                  class="report-legend__drill"
                  data-drill="${item.category.id}"
                  aria-label="Подкатегории: ${item.name}"
                >${raw(icons.chevronRight)}</button>
              `)
            : ''}
        </div>
      `).join('');
    }

    function donutCenterMarkup(breakdown) {
      const selected = breakdown.items.find((item) => item.key === state.selectedKey);

      if (selected) {
        return html`
          <strong>${formatMoney(selected.amount, state.currency)}</strong>
          <span>${selected.name} · ${formatPercent(selected.percent)}</span>
        `;
      }

      return html`
        <strong>${formatMoney(breakdown.total, state.currency)}</strong>
        <span>Всего за период</span>
      `;
    }

    function drawCurrentDonut(breakdown) {
      const canvas = refs.chart.querySelector('[data-ref="donut"]');
      if (!canvas) {
        return;
      }
      drawDonutChart(canvas, {
        items: breakdown.items,
        thickness: DONUT_THICKNESS,
        selectedKey: state.selectedKey,
      });
    }

    function updateDonutSelection() {
      const center = refs.chart.querySelector('[data-ref="donut-center"]');
      if (center && lastBreakdown) {
        center.innerHTML = donutCenterMarkup(lastBreakdown);
      }

      for (const row of refs.chart.querySelectorAll('.report-legend__row')) {
        const key = row.querySelector('[data-legend-key]')?.dataset.legendKey;
        row.classList.toggle('is-selected', Boolean(key) && key === state.selectedKey);
      }

      if (lastBreakdown) {
        drawCurrentDonut(lastBreakdown);
      }
    }

    function renderDonut() {
      const breakdown = buildCategoryBreakdown(rangeOperations(), {
        categories,
        categoriesById,
        walletsById,
        currency: state.currency,
        dir: state.dir,
        drillPath: state.drillPath,
      });
      lastBreakdown = breakdown;

      if (breakdown.items.length === 0 || breakdown.totalMinor <= 0) {
        refs.chart.innerHTML = `<section class="card report-card">${emptyMarkup()}</section>`;
        return;
      }

      refs.chart.innerHTML = html`
        <section class="card report-card">
          <div class="report-head">
            <h2>${state.dir === '-' ? 'Расходы' : 'Доходы'} по категориям</h2>
            <span class="report-head__total">${formatMoney(breakdown.total, state.currency)}</span>
          </div>

          ${raw(crumbsMarkup())}

          <div class="report-donut">
            <canvas
              class="report-canvas"
              data-ref="donut"
              role="img"
              aria-label="${state.dir === '-' ? 'Расходы' : 'Доходы'} по категориям за период"
            ></canvas>
            <div class="report-donut__center" data-ref="donut-center">
              ${raw(donutCenterMarkup(breakdown))}
            </div>
          </div>

          <div class="report-legend">${raw(legendMarkup(breakdown.items))}</div>
        </section>
      `;

      const canvas = refs.chart.querySelector('[data-ref="donut"]');
      drawCurrentDonut(breakdown);

      canvas?.addEventListener('click', (event) => {
        const index = donutHitTest(canvas, event, breakdown.items, {
          thickness: DONUT_THICKNESS,
        });
        if (index < 0) {
          return;
        }
        const key = breakdown.items[index].key;
        state.selectedKey = state.selectedKey === key ? null : key;
        updateDonutSelection();
      });
    }

    function bucketLabel(bucket, mode) {
      return mode === 'month'
        ? formatMonthBucket(bucket.date)
        : formatFullDate(bucket.date);
    }

    function updateBarInfo(bucket, mode) {
      const info = refs.chart.querySelector('[data-ref="bar-info"]');
      if (!info) {
        return;
      }

      if (!bucket) {
        info.textContent = 'Нажмите на столбец, чтобы увидеть точную сумму.';
        return;
      }

      info.innerHTML = html`
        <strong>${formatMoney(bucket.amount, state.currency)}</strong>
        <span> · ${bucketLabel(bucket, mode)}</span>
      `;
    }

    function renderBar() {
      const range = currentRange();
      const mode = bucketModeForRange(range);
      const bar = buildBarBuckets(rangeOperations(), {
        categoriesById,
        walletsById,
        currency: state.currency,
        dir: state.dir,
        range,
        mode,
      });

      const hasData = bar.totalMinor > 0;

      refs.chart.innerHTML = html`
        <section class="card report-card">
          <div class="report-head">
            <h2>${state.dir === '-' ? 'Расходы' : 'Доходы'} по ${mode === 'month' ? 'месяцам' : 'дням'}</h2>
            <span class="report-head__total">${formatMoney(bar.total, state.currency)}</span>
          </div>

          ${hasData
            ? raw(html`
                <canvas
                  class="report-canvas"
                  data-ref="bar"
                  role="img"
                  aria-label="${state.dir === '-' ? 'Расходы' : 'Доходы'} по датам за период"
                ></canvas>
                <p class="report-bar__info" data-ref="bar-info">Нажмите на столбец, чтобы увидеть точную сумму.</p>
              `)
            : raw(emptyMarkup())}
        </section>
      `;

      if (!hasData) {
        return;
      }

      const canvas = refs.chart.querySelector('[data-ref="bar"]');
      const color = state.dir === '+'
        ? cssVar('--positive', '#128a52')
        : cssVar('--primary', '#2f6fed');

      function draw(selectedKey) {
        drawBarChart(canvas, {
          buckets: bar.buckets,
          currency: state.currency,
          color,
          selectedKey,
        });
      }

      const selectedBucket = bar.buckets.find((bucket) => bucket.key === state.selectedBarKey) ?? null;
      draw(selectedBucket?.key ?? null);
      updateBarInfo(selectedBucket, mode);

      canvas.addEventListener('click', (event) => {
        const index = barHitTest(canvas, event, bar.buckets.length);
        if (index < 0) {
          return;
        }

        const bucket = bar.buckets[index];
        if (!bucket || bucket.amount <= 0) {
          return;
        }

        const nextKey = state.selectedBarKey === bucket.key ? null : bucket.key;
        state.selectedBarKey = nextKey;
        draw(nextKey);
        updateBarInfo(nextKey ? bucket : null, mode);
      });
    }

    function renderChart() {
      if (state.mode === 'donut') {
        renderDonut();
      } else {
        renderBar();
      }
    }

    function currencyControlMarkup() {
      if (currencies.length <= 1) {
        return '';
      }

      return html`
        <div class="report-control">
          <span class="field__label">Валюта</span>
          <div class="chip-row chip-row--wrap" data-ref="currency-chips">
            ${raw(currencies.map((code) => {
              const symbol = getCurrencySymbol(code);
              const label = symbol && symbol !== code ? `${code} · ${symbol}` : code;
              return html`
                <button
                  type="button"
                  class="chip${code === state.currency ? ' is-active' : ''}"
                  data-currency="${code}"
                >${label}</button>
              `;
            }).join(''))}
          </div>
        </div>
      `;
    }

    const element = elementFromHtml(html`
      <div class="screen">
        <header class="topbar topbar--bordered">
          ${raw(BACK_BUTTON)}
          <div class="topbar__title">Отчёты</div>
          <span></span>
        </header>

        <main class="screen__body">
          <section class="card report-controls">
            <div class="period-controls" data-ref="period">
              ${raw(periodChipsMarkup(REPORT_PERIODS, state.period))}
              ${raw(customRangeMarkup({
                from: state.customFrom,
                to: state.customTo,
                hidden: state.period !== 'custom',
              }))}
            </div>

            <span class="report-range" data-ref="range-label"></span>

            ${raw(currencyControlMarkup())}

            <div class="report-control">
              <span class="field__label">Тип данных</span>
              <div class="segmented" data-ref="dir">
                <button type="button" class="segmented__option is-active" data-dir="-">Расходы</button>
                <button type="button" class="segmented__option" data-dir="+">Доходы</button>
              </div>
            </div>

            <div class="report-control">
              <span class="field__label">Вид графика</span>
              <div class="segmented" data-ref="mode">
                <button type="button" class="segmented__option is-active" data-mode="donut">Кольцевая</button>
                <button type="button" class="segmented__option" data-mode="bar">Столбики</button>
              </div>
            </div>
          </section>

          <div data-ref="chart"></div>
        </main>
      </div>
    `);

    const refs = {
      period: element.querySelector('[data-ref="period"]'),
      range: element.querySelector('[data-ref="custom-range"]'),
      rangeFrom: element.querySelector('[data-ref="range-from"]'),
      rangeTo: element.querySelector('[data-ref="range-to"]'),
      rangeLabel: element.querySelector('[data-ref="range-label"]'),
      currencyChips: element.querySelector('[data-ref="currency-chips"]'),
      dir: element.querySelector('[data-ref="dir"]'),
      mode: element.querySelector('[data-ref="mode"]'),
      chart: element.querySelector('[data-ref="chart"]'),
    };

    function paintControls() {
      setActivePeriod(refs.period, state.period);
      refs.range.hidden = state.period !== 'custom';
      refs.rangeLabel.textContent = formatDateRange(currentRange());

      for (const button of refs.dir.querySelectorAll('[data-dir]')) {
        button.classList.toggle('is-active', button.dataset.dir === state.dir);
      }
      for (const button of refs.mode.querySelectorAll('[data-mode]')) {
        button.classList.toggle('is-active', button.dataset.mode === state.mode);
      }
      for (const chip of refs.currencyChips?.querySelectorAll('[data-currency]') ?? []) {
        chip.classList.toggle('is-active', chip.dataset.currency === state.currency);
      }
    }

    function paint() {
      paintControls();
      renderChart();
    }

    refs.period.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-period]');
      if (!chip) {
        return;
      }
      state.period = chip.dataset.period;
      resetSelection();
      paint();
    });

    refs.period.addEventListener('change', () => {
      state.customFrom = refs.rangeFrom.value;
      state.customTo = refs.rangeTo.value;
      resetSelection();
      paint();
    });

    refs.chart.addEventListener('click', (event) => {
      const drill = event.target.closest('[data-drill]');
      if (drill) {
        state.drillPath = [...state.drillPath, drill.dataset.drill];
        state.selectedKey = null;
        renderChart();
        return;
      }

      const crumb = event.target.closest('[data-crumb]');
      if (crumb) {
        const depth = Number(crumb.dataset.crumb);
        state.drillPath = depth < 0 ? [] : state.drillPath.slice(0, depth + 1);
        state.selectedKey = null;
        renderChart();
        return;
      }

      const legend = event.target.closest('[data-legend-key]');
      if (legend) {
        const key = legend.dataset.legendKey;
        state.selectedKey = state.selectedKey === key ? null : key;
        updateDonutSelection();
      }
    });

    element.addEventListener('click', (event) => {
      if (event.target.closest('[data-action="back"]')) {
        back();
        return;
      }

      const dirButton = event.target.closest('[data-dir]');
      if (dirButton) {
        state.dir = dirButton.dataset.dir;
        resetSelection();
        paint();
        return;
      }

      const modeButton = event.target.closest('[data-mode]');
      if (modeButton) {
        state.mode = modeButton.dataset.mode;
        resetSelection();
        paint();
        return;
      }

      const currencyChip = event.target.closest('[data-currency]');
      if (currencyChip) {
        state.currency = currencyChip.dataset.currency;
        resetSelection();
        paint();
      }
    });

    requestAnimationFrame(() => {
      if (element.isConnected) {
        paint();
      }
    });

    return { element, title: 'Отчёты' };
  },
};
