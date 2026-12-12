const stroke = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';

function svg(body, extra = '') {
  return `<svg viewBox="0 0 24 24" ${stroke} ${extra} aria-hidden="true">${body}</svg>`;
}

export const icons = Object.freeze({
  gear: svg('<circle cx="12" cy="12" r="3.1"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.54a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.46 9v.09A1.7 1.7 0 0 0 21 10.1a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15Z"/>'),
  refresh: svg('<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/>'),
  plus: svg('<path d="M12 5v14"/><path d="M5 12h14"/>'),
  arrowLeft: svg('<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>'),
  chevronRight: svg('<path d="m9 6 6 6-6 6"/>'),
  wallet: svg('<path d="M20 8V6.5A1.5 1.5 0 0 0 18.5 5H5.8A2.8 2.8 0 0 0 3 7.8V17a3 3 0 0 0 3 3h13a1 1 0 0 0 1-1v-2"/><path d="M3 8.2A3.2 3.2 0 0 1 6.2 5H19a1 1 0 0 1 1 1v2"/><path d="M16.5 13h.01"/><path d="M21 10h-5a3 3 0 0 0 0 6h5z"/>'),
  transfer: svg('<path d="M4 8h13"/><path d="m14 5 3 3-3 3"/><path d="M20 16H7"/><path d="m10 13-3 3 3 3"/>'),
  transferDown: svg('<path d="M12 4v14"/><path d="m6 12 6 6 6-6"/>'),
  list: svg('<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3.5 6h.01"/><path d="M3.5 12h.01"/><path d="M3.5 18h.01"/>'),
  filter: svg('<path d="M3 5h18l-7 8v6l-4 2v-8z"/>'),
  chart: svg('<path d="M21 12a9 9 0 1 1-9-9v9z"/><path d="M12 3a9 9 0 0 1 9 9h-9z"/>'),
  categories: svg('<path d="M4 5h.01"/><path d="M4 12h.01"/><path d="M4 19h.01"/><path d="M8 5h12"/><path d="M8 12h12"/><path d="M8 19h12"/>'),
  chevronDown: svg('<path d="m6 9 6 6 6-6"/>'),
  trash: svg('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/>'),
  close: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  check: svg('<path d="m5 12 4 4L19 6"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>'),
});

export const BACK_BUTTON = `<button type="button" class="icon-button" data-action="back" aria-label="Назад">${icons.arrowLeft}</button>`;
export const CHEVRON = icons.chevronRight;
