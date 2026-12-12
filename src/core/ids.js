import { ERROR_CODES, ValidationError } from './errors.js';
import { LIMITS } from '../db/schema.js';

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

function randomUuidFallback() {
  const bytes = new Uint8Array(16);

  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0'));
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join(''),
  ].join('-');
}

export function newId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return randomUuidFallback();
}

export function validateId(value, field = 'id') {
  if (typeof value !== 'string') {
    throw new ValidationError(
      ERROR_CODES.INVALID_ID,
      'Идентификатор должен быть строкой.',
      { field },
    );
  }

  const id = value.trim();
  if (!id || id.length > LIMITS.id || !ID_PATTERN.test(id)) {
    throw new ValidationError(
      ERROR_CODES.INVALID_ID,
      'Некорректный идентификатор.',
      { field },
    );
  }

  return id;
}

export function normalizeOptionalId(value, field = 'id') {
  if (value === null || value === undefined) {
    return null;
  }
  return validateId(value, field);
}
