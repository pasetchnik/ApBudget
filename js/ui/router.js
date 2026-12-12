import { elementFromHtml, escapeHtml } from './dom.js';

function parseLocation(fallback) {
  const params = new URLSearchParams(window.location.search);
  const name = params.get('screen') || fallback;
  params.delete('screen');

  const values = {};
  for (const [key, value] of params.entries()) {
    values[key] = value;
  }

  return { name, params: values };
}

function buildUrl(name, params) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('screen', name);

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    url.searchParams.set(key, value);
  }

  return `${url.pathname}${url.search}`;
}

function errorScreen(error) {
  const message = error?.message || String(error);
  return elementFromHtml(`
    <div class="screen">
      <main class="screen__body">
        <div class="card stub">
          <div class="stub__icon">!</div>
          <h2>Не удалось открыть экран</h2>
          <p>${escapeHtml(message)}</p>
          <button type="button" class="button button--primary" data-action="reload">Обновить</button>
        </div>
      </main>
    </div>
  `);
}

export function createRouter({
  root,
  screens,
  app,
  toast,
  fallback = 'home',
}) {
  let renderToken = 0;
  let currentDestroy = null;
  let started = false;

  async function render() {
    const token = ++renderToken;
    const { name, params } = parseLocation(fallback);
    const screen = screens[name] ?? screens[fallback];

    currentDestroy?.();
    currentDestroy = null;

    if (!screen) {
      throw new Error('Не найдено ни одного экрана для отображения.');
    }

    document.body.dataset.screen = name;

    try {
      const result = await screen.render({
        app,
        params,
        navigate,
        back,
        toast,
      });

      if (token !== renderToken) {
        result?.destroy?.();
        return;
      }

      const element = result?.element ?? result;
      if (!element) {
        throw new Error('Экран не вернул DOM-элемент.');
      }

      root.replaceChildren(element);
      currentDestroy = result?.destroy ?? null;
      window.scrollTo(0, 0);

      document.title = result?.title
        ? `${result.title} — ApBudget`
        : 'ApBudget';
    } catch (error) {
      if (token !== renderToken) {
        return;
      }

      console.error(error);
      const fallbackElement = errorScreen(error);
      fallbackElement
        .querySelector('[data-action="reload"]')
        ?.addEventListener('click', () => render());
      root.replaceChildren(fallbackElement);
    }
  }

  function navigate(name, params = {}, { replace = false } = {}) {
    const currentIndex = history.state?.uiIndex ?? 0;
    const nextIndex = replace ? currentIndex : currentIndex + 1;
    const method = replace ? 'replaceState' : 'pushState';

    history[method](
      { ...(history.state ?? {}), uiIndex: nextIndex },
      '',
      buildUrl(name, params),
    );

    render();
  }

  function back() {
    if ((history.state?.uiIndex ?? 0) > 0) {
      history.back();
    } else {
      navigate(fallback, {}, { replace: true });
    }
  }

  function start() {
    if (started) {
      return;
    }
    started = true;

    if (history.state?.uiIndex === undefined) {
      history.replaceState({ ...(history.state ?? {}), uiIndex: 0 }, '', window.location.href);
    }

    window.addEventListener('popstate', () => {
      render();
    });

    render();
  }

  return {
    start,
    render,
    navigate,
    back,
  };
}
