import { html, raw } from './dom.js';

export const ALL_OPERATIONS_PERIODS = Object.freeze([
  { id: 'current-month', label: 'Текущий месяц' },
  { id: 'previous-month', label: 'Прошлый месяц' },
  { id: 'week', label: 'Неделя' },
  { id: 'custom', label: 'Произвольный период' },
]);

export const REPORT_PERIODS = Object.freeze([
  { id: 'current-month', label: 'Текущий месяц' },
  { id: 'previous-month', label: 'Прошлый месяц' },
  { id: 'year', label: 'Год' },
  { id: 'custom', label: 'Произвольный период' },
]);

export function periodChipsMarkup(periods, activePeriod) {
  return html`
    <div class="chip-row chip-row--wrap" role="group" aria-label="Период">
      ${raw(periods.map((period) => html`
        <button
          type="button"
          class="chip${period.id === activePeriod ? ' is-active' : ''}"
          data-period="${period.id}"
        >${period.label}</button>
      `).join(''))}
    </div>
  `;
}

export function customRangeMarkup({ from, to, hidden = true }) {
  return html`
    <div class="range-row" data-ref="custom-range"${hidden ? raw(' hidden') : ''}>
      <label class="field field--inline">
        <span class="field__label">С</span>
        <input
          class="input input--date"
          type="date"
          data-ref="range-from"
          value="${from}"
        >
      </label>
      <label class="field field--inline">
        <span class="field__label">По</span>
        <input
          class="input input--date"
          type="date"
          data-ref="range-to"
          value="${to}"
        >
      </label>
    </div>
  `;
}

/** Переключает активный чипс периода без перерисовки всей строки. */
export function setActivePeriod(root, periodId) {
  for (const chip of root.querySelectorAll('[data-period]')) {
    chip.classList.toggle('is-active', chip.dataset.period === periodId);
  }
}
