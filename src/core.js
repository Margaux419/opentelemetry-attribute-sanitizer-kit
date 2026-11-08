/**
 * Core sanitization logic.
 *
 * OpenTelemetry attribute values must be one of: string, boolean, number
 * (finite), or an array of those. Keys must be non-empty strings that are not
 * only whitespace. This module enforces those rules and coerces values where
 * the intent is unambiguous (for example, `"42"` becomes `42` when the caller
 * asks for a number).
 *
 * Design decision: coercion is opt-in per attribute via the `type` option. A
 * sanitizer that silently turns every string that looks numeric into a number
 * would corrupt legitimate string attributes such as HTTP status codes used as
 * labels. We therefore require the caller to declare the expected semantic type
 * for each attribute and fail loudly when the value cannot be coerced.
 */

const ATTRIBUTE_TYPES = new Set(['string', 'boolean', 'number', 'string[]', 'boolean[]', 'number[]']);

/**
 * Determine whether a value is a plain object record (not an array, not null).
 *
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate an attribute key.
 *
 * Keys must be non-empty strings containing at least one non-whitespace
 * character. We do not trim the key because OpenTelemetry attribute keys are
 * case-sensitive and whitespace-significant in some exporters; trimming would
 * silently change the attribute identity.
 *
 * @param {unknown} key
 * @returns {string} the original key when valid
 * @throws {TypeError} when the key is not a non-empty, non-whitespace string
 */
export function assertValidKey(key) {
  if (typeof key !== 'string') {
    throw new TypeError(`attribute key must be a string, got ${typeof key}`);
  }
  if (key.length === 0) {
    throw new TypeError('attribute key must not be empty');
  }
  if (key.trim().length === 0) {
    throw new TypeError('attribute key must not be only whitespace');
  }
  return key;
}

/**
 * Coerce a scalar value to the requested primitive type.
 *
 * @param {unknown} value
 * @param {'string'|'boolean'|'number'} type
 * @returns {string|boolean|number}
 * @throws {TypeError} when coercion is not possible
 */
function coerceScalar(value, type) {
  if (type === 'string') {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    throw new TypeError(`cannot coerce ${describe(value)} to string`);
  }

  if (type === 'boolean') {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'true') return true;
      if (normalized === 'false') return false;
    }
    if (typeof value === 'number' && (value === 0 || value === 1)) {
      return value === 1;
    }
    throw new TypeError(`cannot coerce ${describe(value)} to boolean`);
  }

  if (type === 'number') {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        throw new TypeError('number attribute must be finite');
      }
      return value;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed === '') {
        throw new TypeError('cannot coerce empty string to number');
      }
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed)) {
        throw new TypeError(`cannot coerce ${describe(value)} to number`);
      }
      return parsed;
    }
    throw new TypeError(`cannot coerce ${describe(value)} to number`);
  }

  throw new TypeError(`unsupported scalar type: ${type}`);
}

/**
 * Produce a short, safe description of a value for error messages.
 *
 * @param {unknown} value
 * @returns {string}
 */
function describe(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/**
 * Sanitize a single attribute pair.
 *
 * @param {string} key
 * @param {unknown} value
 * @param {{ type?: string, allowArray?: boolean }} [options]
 * @returns {{ key: string, value: string|boolean|number|Array<string|boolean|number> }}
 * @throws {TypeError} when the key or value violates the requested constraints
 */
export function sanitizeAttribute(key, value, options = {}) {
  assertValidKey(key);

  const { type, allowArray = true } = options;

  if (type === undefined) {
    if (Array.isArray(value)) {
      if (!allowArray) {
        throw new TypeError(`attribute ${JSON.stringify(key)} does not allow arrays`);
      }
      if (value.length === 0) {
        throw new TypeError(`attribute ${JSON.stringify(key)} array must not be empty`);
      }
      const elementType = inferArrayElementType(value[0]);
      return { key, value: value.map((item) => coerceScalar(item, elementType)) };
    }

    if (typeof value === 'string' || typeof value === 'boolean') {
      return { key, value };
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        throw new TypeError(`attribute ${JSON.stringify(key)} number must be finite`);
      }
      return { key, value };
    }
    throw new TypeError(`attribute ${JSON.stringify(key)} has unsupported value ${describe(value)}`);
  }

  if (!ATTRIBUTE_TYPES.has(type)) {
    throw new TypeError(`unknown attribute type: ${type}`);
  }

  if (type.endsWith('[]')) {
    if (!allowArray) {
      throw new TypeError(`attribute ${JSON.stringify(key)} does not allow arrays`);
    }
    if (!Array.isArray(value)) {
      throw new TypeError(`attribute ${JSON.stringify(key)} must be an array`);
    }
    if (value.length === 0) {
      throw new TypeError(`attribute ${JSON.stringify(key)} array must not be empty`);
    }
    const elementType = type.slice(0, -2);
    return { key, value: value.map((item) => coerceScalar(item, elementType)) };
  }

  if (Array.isArray(value)) {
    throw new TypeError(`attribute ${JSON.stringify(key)} must not be an array`);
  }

  return { key, value: coerceScalar(value, type) };
}

/**
 * Infer the element type of a homogeneous array from its first element.
 *
 * @param {unknown} first
 * @returns {'string'|'boolean'|'number'}
 */
function inferArrayElementType(first) {
  if (typeof first === 'string') return 'string';
  if (typeof first === 'boolean') return 'boolean';
  if (typeof first === 'number') {
    if (!Number.isFinite(first)) {
      throw new TypeError('array element number must be finite');
    }
    return 'number';
  }
  throw new TypeError(`unsupported array element type: ${describe(first)}`);
}

/**
 * Sanitize a record of attributes.
 *
 * The input object is never mutated. Attributes that fail validation are
 * collected into the returned `errors` array keyed by the attribute name so
 * callers can decide whether to drop the whole batch or just the bad entries.
 *
 * @param {Record<string, unknown>} attributes
 * @param {Record<string, { type?: string, allowArray?: boolean }>} [schema]
 * @returns {{ attributes: Record<string, unknown>, errors: Array<{ key: string, message: string }> }}
 */
export function sanitizeAttributes(attributes, schema = {}) {
  if (!isRecord(attributes)) {
    throw new TypeError('attributes must be a plain object');
  }
  if (!isRecord(schema)) {
    throw new TypeError('schema must be a plain object');
  }

  const result = {};
  const errors = [];

  for (const key of Object.keys(attributes)) {
    const options = Object.prototype.hasOwnProperty.call(schema, key) ? schema[key] : {};
    try {
      const sanitized = sanitizeAttribute(key, attributes[key], options);
      result[sanitized.key] = sanitized.value;
    } catch (error) {
      errors.push({ key, message: error instanceof Error ? error.message : String(error) });
    }
  }

  return { attributes: result, errors };
}
