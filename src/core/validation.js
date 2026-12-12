import {
  DEFAULT_CATEGORY_COLOR,
  DEFAULT_CATEGORY_PIC,
  LIMITS,
  MAX_CATEGORY_LEVEL,
} from '../db/schema.js';
import {
  ERROR_CODES,
  ValidationError,
} from './errors.js';
import { normalizeOptionalId } from './ids.js';
import { normalizeDatetime } from './datetime.js';

export function assertPlainObject(value, {
  field = 'value',
  code = ERROR_CODES.VALIDATION_ERROR,
  message = 'Ожидается объект.',
} = {}) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError(code, message, { field });
  }
  return value;
}

function definedKeys(object) {
  return Object.keys(object).filter((key) => object[key] !== undefined);
}

export function assertCreateShape(input, allowedKeys, { entityName = 'запись' } = {}) {
  assertPlainObject(input, {
    field: entityName,
    message: `Параметры ${entityName} должны быть объектом.`,
  });

  for (const key of definedKeys(input)) {
    if (!allowedKeys.includes(key)) {
      throw new ValidationError(
        ERROR_CODES.UNKNOWN_FIELD,
        `Неизвестное поле: ${key}.`,
        { field: key, entity: entityName },
      );
    }
  }

  return input;
}

export function assertPatchShape(entity, patch, allowedKeys, { entityName = 'запись' } = {}) {
  assertPlainObject(patch, {
    field: entityName,
    message: `Изменения ${entityName} должны быть объектом.`,
  });

  for (const key of definedKeys(patch)) {
    if (allowedKeys.includes(key)) {
      continue;
    }

    if (key === 'id') {
      if (patch.id !== entity.id) {
        throw new ValidationError(
          ERROR_CODES.IMMUTABLE_FIELD,
          'Идентификатор нельзя изменить.',
          { field: 'id' },
        );
      }
      continue;
    }

    if (key === 'createdAt') {
      if (patch.createdAt !== entity.createdAt) {
        throw new ValidationError(
          ERROR_CODES.IMMUTABLE_FIELD,
          'Дату создания нельзя изменить.',
          { field: 'createdAt' },
        );
      }
      continue;
    }

    if (key === 'updatedAt') {
      continue;
    }

    throw new ValidationError(
      ERROR_CODES.UNKNOWN_FIELD,
      `Неизвестное поле: ${key}.`,
      { field: key, entity: entityName },
    );
  }

  return patch;
}

export function normalizeRequiredString(value, {
  field,
  label,
  max,
  code = ERROR_CODES.INVALID_NAME,
} = {}) {
  if (typeof value !== 'string') {
    throw new ValidationError(
      code,
      `${label ?? 'Название'}: ожидается строка.`,
      { field },
    );
  }

  const text = value.trim();
  if (!text) {
    throw new ValidationError(
      ERROR_CODES.NAME_REQUIRED,
      `${label ?? 'Название'} не может быть пустым.`,
      { field },
    );
  }

  if (max !== undefined && text.length > max) {
    throw new ValidationError(
      ERROR_CODES.NAME_TOO_LONG,
      `${label ?? 'Название'} не может быть длиннее ${max} символов.`,
      { field, max },
    );
  }

  return text;
}

export function normalizeOptionalString(value, {
  field,
  label,
  max,
  fallback = '',
} = {}) {
  if (value === null || value === undefined) {
    return fallback;
  }

  if (typeof value !== 'string') {
    throw new ValidationError(
      ERROR_CODES.VALIDATION_ERROR,
      `${label ?? 'Текст'}: ожидается строка.`,
      { field },
    );
  }

  const text = value.trim();
  if (max !== undefined && text.length > max) {
    throw new ValidationError(
      ERROR_CODES.TEXT_TOO_LONG,
      `${label ?? 'Текст'} не может быть длиннее ${max} символов.`,
      { field, max },
    );
  }

  return text;
}

export function normalizeBoolean(value, {
  field,
  label,
  fallback,
} = {}) {
  if (value === null || value === undefined) {
    if (fallback !== undefined) {
      return fallback;
    }
    throw new ValidationError(
      ERROR_CODES.INVALID_BOOLEAN,
      `${label ?? 'Значение'} должно быть boolean.`,
      { field },
    );
  }

  if (typeof value !== 'boolean') {
    throw new ValidationError(
      ERROR_CODES.INVALID_BOOLEAN,
      `${label ?? 'Значение'} должно быть boolean.`,
      { field },
    );
  }

  return value;
}

export function normalizeDir(value, { field = 'dir' } = {}) {
  if (value !== '+' && value !== '-') {
    throw new ValidationError(
      ERROR_CODES.INVALID_DIR,
      'Направление должно быть "+" или "-".',
      { field },
    );
  }
  return value;
}

export function normalizeColor(value, {
  field = 'color',
  fallback = DEFAULT_CATEGORY_COLOR,
} = {}) {
  let candidate = value;

  if (candidate === null || candidate === undefined) {
    candidate = fallback;
  }

  if (typeof candidate !== 'string') {
    throw new ValidationError(
      ERROR_CODES.INVALID_COLOR,
      'Цвет должен быть строкой в формате #RRGGBB.',
      { field },
    );
  }

  const color = candidate.trim();
  if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
    throw new ValidationError(
      ERROR_CODES.INVALID_COLOR,
      'Цвет должен быть в формате #RRGGBB.',
      { field },
    );
  }

  return color.toUpperCase();
}

export function normalizePic(value, {
  field = 'pic',
  fallback = DEFAULT_CATEGORY_PIC,
} = {}) {
  let candidate = value;

  if (candidate === null || candidate === undefined) {
    candidate = fallback;
  }

  if (typeof candidate !== 'string') {
    throw new ValidationError(
      ERROR_CODES.INVALID_PIC,
      'Иконка должна быть строкой (например, эмодзи).',
      { field },
    );
  }

  const pic = candidate.trim();
  if (pic.length > LIMITS.pic) {
    throw new ValidationError(
      ERROR_CODES.INVALID_PIC,
      `Иконка не может быть длиннее ${LIMITS.pic} символов.`,
      { field, max: LIMITS.pic },
    );
  }

  return pic;
}

export function normalizeLevel(value, {
  field = 'level',
  min = 0,
  max = MAX_CATEGORY_LEVEL,
} = {}) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(
      ERROR_CODES.INVALID_LEVEL,
      `Уровень должен быть целым числом от ${min} до ${max}.`,
      { field },
    );
  }
  return value;
}

export function normalizeOptionalIdField(value, { field, label } = {}) {
  try {
    return normalizeOptionalId(value, field);
  } catch (error) {
    if (error instanceof ValidationError) {
      error.message = `${label ?? 'Ссылка'}: ${error.message}`;
    }
    throw error;
  }
}

export function normalizeDatetimeField(value, {
  field = 'datetime',
  fallback,
} = {}) {
  return normalizeDatetime(value, { field, fallback });
}
