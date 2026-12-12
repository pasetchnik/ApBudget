const RAW = Symbol('raw');

/** Помечает строку как готовый HTML, который не нужно экранировать. */
export function raw(value) {
  return { [RAW]: value === null || value === undefined ? '' : String(value) };
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

function stringify(value) {
  if (value === null || value === undefined) {
    return '';
  }
  if (Array.isArray(value)) {
    return value.map(stringify).join('');
  }
  if (typeof value === 'object' && value[RAW] !== undefined) {
    return value[RAW];
  }
  return escapeHtml(String(value));
}

/**
 * Шаблонный тег: подставляет значения с экранированием.
 * Готовую разметку оборачивайте в raw().
 */
export function html(strings, ...values) {
  let output = '';
  for (let index = 0; index < strings.length; index += 1) {
    output += strings[index];
    if (index < values.length) {
      output += stringify(values[index]);
    }
  }
  return output;
}

export function elementFromHtml(markup) {
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  return template.content.firstElementChild;
}

export function on(root, selector, type, handler, options) {
  root.addEventListener(type, (event) => {
    const target = event.target.closest(selector);
    if (target && root.contains(target)) {
      handler(event, target);
    }
  }, options);
}

export function setHtml(target, markup) {
  target.innerHTML = markup;
  return target;
}

export function setText(target, text) {
  target.textContent = text;
  return target;
}
