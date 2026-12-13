import { html } from './dom.js';
import { openSheet } from './sheet.js';

const COPY = {
  data: {
    title: 'Данные изменились на двух устройствах',
    message: 'Файл бюджета на Google Диске новее, но на этом устройстве тоже есть несинхронизированные изменения. Выберите, какие данные сохранить.',
  },
  settings: {
    title: 'Настройки изменились на двух устройствах',
    message: 'Файл настроек на Google Диске новее, но на этом устройстве тоже есть несинхронизированные изменения. Выберите, какие настройки сохранить.',
  },
};

/**
 * Модальное окно конфликта синхронизации.
 * Возвращает 'download', 'upload' или 'cancel'.
 */
export function showDriveConflict(kind) {
  const copy = COPY[kind] ?? COPY.data;

  return new Promise((resolve) => {
    let settled = false;
    let sheet = null;

    function finish(choice) {
      if (settled) {
        return;
      }
      settled = true;
      resolve(choice);
      sheet?.close();
    }

    sheet = openSheet({
      title: copy.title,
      content: html`<p class="muted">${copy.message}</p>`,
      className: 'sheet--conflict',
      footer: html`
        <button type="button" class="button button--ghost" data-choice="cancel">Отмена</button>
        <button type="button" class="button button--ghost" data-choice="download">Загрузить с Диска</button>
        <button type="button" class="button button--primary" data-choice="upload">Перезаписать Диск локальными данными</button>
      `,
      onClose: () => finish('cancel'),
    });

    sheet.footer.addEventListener('click', (event) => {
      const button = event.target.closest('[data-choice]');
      if (button) {
        finish(button.dataset.choice);
      }
    });
  });
}
