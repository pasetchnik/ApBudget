/**
 * Черновик формы операции живёт в памяти вкладки.
 * Нужен, чтобы не потерять введённые данные при переходе
 * в справочник категорий и обратно.
 */
let draft = null;
let pendingCategoryId = null;

export const operationDraft = {
  set(value) {
    draft = value ? { ...value } : null;
  },

  get() {
    return draft ? { ...draft } : null;
  },

  clear() {
    draft = null;
  },

  setPendingCategory(categoryId) {
    pendingCategoryId = categoryId;
  },

  takePendingCategory() {
    const value = pendingCategoryId;
    pendingCategoryId = null;
    return value;
  },
};
