import test from 'node:test';
import assert from 'node:assert/strict';

import { sanitizeAttribute, sanitizeAttributes } from '../src/index.js';

 test('accepts a plain string attribute without a declared type', () => {
  const result = sanitizeAttribute('http.method', 'GET');
  assert.deepEqual(result, { key: 'http.method', value: 'GET' });
});

test('rejects an empty key', () => {
  assert.throws(() => sanitizeAttribute('', 'x'), /must not be empty/);
});

test('rejects a whitespace-only key', () => {
  assert.throws(() => sanitizeAttribute('   ', 'x'), /only whitespace/);
});

test('rejects a non-string key', () => {
  assert.throws(() => sanitizeAttribute(42, 'x'), /must be a string/);
});

test('coerces a numeric string when the caller declares number', () => {
  const result = sanitizeAttribute('http.status_code', '200', { type: 'number' });
  assert.deepEqual(result, { key: 'http.status_code', value: 200 });
});

test('coerces a boolean string when the caller declares boolean', () => {
  const result = sanitizeAttribute('feature.enabled', 'TRUE', { type: 'boolean' });
  assert.deepEqual(result, { key: 'feature.enabled', value: true });
});

test('rejects a non-finite number', () => {
  assert.throws(
    () => sanitizeAttribute('latency', Number.POSITIVE_INFINITY, { type: 'number' }),
    /must be finite/
  );
});

test('rejects an empty array', () => {
  assert.throws(
    () => sanitizeAttribute('tags', [], { type: 'string[]' }),
    /array must not be empty/
  );
});

test('coerces an array of numeric strings to numbers', () => {
  const result = sanitizeAttribute('ports', ['80', '443'], { type: 'number[]' });
  assert.deepEqual(result, { key: 'ports', value: [80, 443] });
});

test('infers the element type of an undeclared array from its first element', () => {
  const result = sanitizeAttribute('flags', [true, false]);
  assert.deepEqual(result, { key: 'flags', value: [true, false] });
});

test('rejects an array when allowArray is false', () => {
  assert.throws(
    () => sanitizeAttribute('tags', ['a'], { allowArray: false }),
    /does not allow arrays/
  );
});

test('rejects a scalar when the declared type is an array', () => {
  assert.throws(
    () => sanitizeAttribute('tags', 'a', { type: 'string[]' }),
    /must be an array/
  );
});

test('rejects an array when the declared type is scalar', () => {
  assert.throws(
    () => sanitizeAttribute('tags', ['a'], { type: 'string' }),
    /must not be an array/
  );
});

test('rejects an unknown declared type', () => {
  assert.throws(
    () => sanitizeAttribute('x', 'y', { type: 'uuid' }),
    /unknown attribute type/
  );
});

test('sanitizes a batch and collects errors without mutating the input', () => {
  const input = {
    'http.method': 'GET',
    'http.status_code': '200',
    'bad key': 'value',
    latency: Number.NaN,
  };
  const schema = {
    'http.status_code': { type: 'number' },
    latency: { type: 'number' },
  };

  const { attributes, errors } = sanitizeAttributes(input, schema);

  assert.deepEqual(attributes, {
    'http.method': 'GET',
    'http.status_code': 200,
    'bad key': 'value',
  });
  assert.equal(errors.length, 1);
  assert.equal(errors[0].key, 'latency');
  assert.match(errors[0].message, /must be finite/);
  assert.equal(input['http.status_code'], '200');
});

test('rejects a non-object batch', () => {
  assert.throws(() => sanitizeAttributes(null), /must be a plain object/);
});

test('rejects a non-object schema', () => {
  assert.throws(() => sanitizeAttributes({}, []), /schema must be a plain object/);
});
