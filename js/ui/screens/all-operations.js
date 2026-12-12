import { elementFromHtml, html, raw } from '../dom.js';
import { BACK_BUTTON, icons } from '../icons.js';

export default {
  async render({ back }) {
    const element = elementFromHtml(html`
      <div class="screen">
        <header class="topbar topbar--bordered">
          ${raw(BACK_BUTTON)}
          <div class="topbar__title">Все операции</div>
          <span></span>
        </header>

        <main class="screen__body">
          <div class="card stub">
            <span class="stub__icon">${raw(icons.list)}</span>
            <h2>Полный список операций</h2>
            <p>Фильтры по датам, категориям и кошелькам появятся на Этапе 3. Пока последние операции доступны на главном экране.</p>
            <button type="button" class="button button--primary" data-action="back">Назад</button>
          </div>
        </main>
      </div>
    `);

    element.addEventListener('click', (event) => {
      if (event.target.closest('[data-action="back"]')) {
        back();
      }
    });

    return { element, title: 'Все операции' };
  },
};
