import { elementFromHtml, html, raw } from '../dom.js';
import { icons } from '../icons.js';
import {
  formatMoney,
  formatMonthLabel,
  formatPercent,
  monthRange,
} from '../format.js';
import { indexById, summarizeExpenses, toFeedItems } from '../data.js';
import { drawDonutChart } from '../charts.js';
import { showToast } from '../toast.js';
import { operationDraft } from '../operation-draft.js';

async function loadHome(app) {
  const range = monthRange();
  const [wallets, categories, settings, monthOperations, operations] = await Promise.all([
    app.wallets.list(),
    app.categories.list(),
    app.settings.get(),
    app.operations.list({ from: range.from, to: range.to }),
    app.operations.list(),
  ]);

  const defaultWallet = wallets.find((wallet) => wallet.isDefault) ?? wallets[0] ?? null;
  const currency = defaultWallet?.currency ?? settings.defaultCurrency;
  const walletsById = indexById(wallets);
  const categoriesById = indexById(categories);

  return {
    defaultWallet,
    currency,
    summary: summarizeExpenses(monthOperations, {
      categoriesById,
      walletsById,
      currency,
      maxSlices: 3,
    }),
    feed: toFeedItems(operations, {
      walletsById,
      categoriesById,
      limit: 12,
    }),
    monthLabel: formatMonthLabel(),
  };
}

function chartMarkup(data) {
  const { summary, currency, monthLabel } = data;
  const hasItems = summary.items.length > 0;

  const legend = hasItems
    ? summary.items.map((item) => html`
        <span class="legend-row">
          <span class="legend-row__dot" style="--c:${item.color}"></span>
          <span class="legend-row__name">${item.name}</span>
          <span class="legend-row__pct">${formatPercent(item.percent)}</span>
        </span>
      `).join('')
    : '<span class="legend-empty">Добавьте расходы, чтобы увидеть распределение по категориям.</span>';

  return html`
    <button type="button" class="chart" data-action="reports" aria-label="Расходы за ${monthLabel}. Открыть отчёты">
      <span class="chart__head">
        <span>Расходы за ${monthLabel}</span>
        <span class="chart__hint">Отчёты ›</span>
      </span>
      <span class="chart__body">
        <span class="chart__donut">
          <canvas
            class="chart__canvas"
            width="128"
            height="128"
            data-ref="home-donut"
            role="img"
            aria-label="${hasItems ? 'Диаграмма расходов по категориям' : 'Расходов за месяц нет'}"
          ></canvas>
          <span class="chart__center">
            <strong>${formatMoney(summary.total, currency, { compact: true })}</strong>
            <span>${hasItems ? 'расходы' : 'нет расходов'}</span>
          </span>
        </span>
        <span class="chart__legend" role="list">${raw(legend)}</span>
      </span>
    </button>
  `;
}

function drawHomeChart(container, summary) {
  const canvas = container.querySelector('[data-ref="home-donut"]');
  if (canvas) {
    drawDonutChart(canvas, {
      items: summary.items,
      thickness: 17,
    });
  }
}

function feedMarkup(items) {
  if (items.length === 0) {
    return html`
      <div class="empty">
        <span class="empty__icon">🧾</span>
        <span class="empty__title">Пока нет операций</span>
        <p>Добавьте первый расход или доход.</p>
        <button type="button" class="button button--primary" data-action="add">Добавить операцию</button>
      </div>
    `;
  }

  const rows = items.map((item) => html`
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
  `).join('');

  return `<ul class="op-list">${rows}</ul>`;
}

function balanceClass(wallet) {
  return wallet && wallet.amount < 0 ? ' is-negative' : '';
}

export default {
  async render({ app, navigate }) {
    operationDraft.clear();

    const data = await loadHome(app);
    const element = elementFromHtml(html`
      <div class="screen screen--home">
        <header class="topbar">
          <button type="button" class="icon-button" data-action="settings" aria-label="Настройки">
            ${raw(icons.gear)}
          </button>
          <div class="home-head">
            <span class="home-head__wallet" data-ref="wallet-name">${data.defaultWallet?.name ?? 'ApBudget'}</span>
            <strong class="home-head__balance${balanceClass(data.defaultWallet)}" data-ref="balance">
              ${formatMoney(data.defaultWallet?.amount ?? 0, data.currency)}
            </strong>
          </div>
          <button type="button" class="icon-button" data-action="sync" aria-label="Обновить данные">
            ${raw(icons.refresh)}
          </button>
        </header>

        <main class="screen__body">
          <div data-ref="chart">${raw(chartMarkup(data))}</div>

          <section class="card card--flat">
            <header class="section-head">
              <h2>Последние операции</h2>
            </header>
            <div data-ref="feed">${raw(feedMarkup(data.feed))}</div>
          </section>
        </main>

        <nav class="tabbar" aria-label="Действия">
          <span></span>
          <button type="button" class="pill-button tabbar__center" data-action="all">
            ${raw(icons.list)}
            Все операции
          </button>
          <button type="button" class="fab tabbar__right" data-action="add" aria-label="Добавить операцию">
            ${raw(icons.plus)}
          </button>
        </nav>
      </div>
    `);

    const refs = {
      walletName: element.querySelector('[data-ref="wallet-name"]'),
      balance: element.querySelector('[data-ref="balance"]'),
      chart: element.querySelector('[data-ref="chart"]'),
      feed: element.querySelector('[data-ref="feed"]'),
      sync: element.querySelector('[data-action="sync"]'),
    };

    function paint(next) {
      refs.walletName.textContent = next.defaultWallet?.name ?? 'ApBudget';
      refs.balance.textContent = formatMoney(next.defaultWallet?.amount ?? 0, next.currency);
      refs.balance.classList.toggle('is-negative', Boolean(next.defaultWallet && next.defaultWallet.amount < 0));
      refs.chart.innerHTML = chartMarkup(next);
      drawHomeChart(element, next.summary);
      refs.feed.innerHTML = feedMarkup(next.feed);
    }

    async function sync() {
      if (refs.sync.disabled) {
        return;
      }

      refs.sync.disabled = true;
      refs.sync.classList.add('is-syncing');

      try {
        const next = await loadHome(app);
        paint(next);
        showToast('Локальные данные обновлены. Синхронизация с облаком появится на Этапе 4.');
      } catch (error) {
        showToast(error?.message ?? 'Не удалось обновить данные.', { type: 'error' });
      } finally {
        refs.sync.disabled = false;
        setTimeout(() => refs.sync.classList.remove('is-syncing'), 650);
      }
    }

    element.addEventListener('click', async (event) => {
      const openTarget = event.target.closest('[data-open]');
      if (openTarget) {
        if (openTarget.dataset.open === 'transfer') {
          navigate('transfer', { pairId: openTarget.dataset.id, from: 'home' });
        } else {
          navigate('operation', { id: openTarget.dataset.id });
        }
        return;
      }

      const actionTarget = event.target.closest('[data-action]');
      if (!actionTarget) {
        return;
      }

      switch (actionTarget.dataset.action) {
        case 'settings':
          navigate('settings');
          break;
        case 'sync':
          await sync();
          break;
        case 'reports':
          navigate('reports');
          break;
        case 'add':
          navigate('operation');
          break;
        case 'all':
          navigate('all-operations');
          break;
        default:
          break;
      }
    });

    requestAnimationFrame(() => {
      if (element.isConnected) {
        drawHomeChart(element, data.summary);
      }
    });

    return { element, title: 'Главная' };
  },
};
