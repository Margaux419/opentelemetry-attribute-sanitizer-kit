# opentelemetry-attribute-sanitizer-kit

Validates and coerces OpenTelemetry attribute key/value pairs against the semantic type constraints the specification places on attributes.

```js
import { sanitizeAttribute, sanitizeAttributes } from 'opentelemetry-attribute-sanitizer-kit';

// Single attribute, declared as a number.
sanitizeAttribute('http.status_code', '200', { type: 'number' });
// => { key: 'http.status_code', value: 200 }

// Batch with a per-key schema; bad entries are reported, not thrown.
const { attributes, errors } = sanitizeAttributes(
  { 'http.method': 'GET', 'http.status_code': '200', latency: Number.NaN },
  { 'http.status_code': { type: 'number' }, latency: { type: 'number' } }
);
// attributes => { 'http.method': 'GET', 'http.status_code': 200 }
// errors     => [{ key: 'latency', message: 'attribute "latency" number must be finite' }]
```

## Why this exists

OpenTelemetry attribute values are restricted to strings, booleans, finite numbers, and arrays of those. Instrumentation code frequently receives values from configuration, HTTP headers, or environment variables, where everything is a string. The tempting fix is a sanitizer that guesses: turn `"200"` into a number, `"true"` into a boolean, and so on. That guess is wrong often enough to matter — a string attribute that happens to look numeric (a version, a status label, a zero-padded identifier) would be silently retyped and then rejected or mis-bucketed by an exporter.

This library takes the opposite trade-off: coercion is opt-in per attribute through the `type` option. If you do not declare a type, the value must already be a valid OpenTelemetry attribute value. If you do declare one, the library coerces where the intent is unambiguous and throws where it is not. The cost is a little more wiring at the call site; the benefit is that a wrong type is a loud failure rather than a quiet corruption.

## Exports

- `sanitizeAttribute(key, value, options?)` — validates one pair and returns `{ key, value }`. Throws a `TypeError` on failure.
- `sanitizeAttributes(attributes, schema?)` — validates a record and returns `{ attributes, errors }`. Never throws for a bad attribute; the bad entry is moved into `errors` as `{ key, message }`. The input object is not mutated.

`options` and each schema entry accept:

- `type` — one of `'string'`, `'boolean'`, `'number'`, `'string[]'`, `'boolean[]'`, `'number[]'`. Omit it to require an already-valid value.
- `allowArray` — defaults to `true`. Set to `false` to reject array values even when `type` is an array type or omitted.

## The awkward edge

Keys are validated but not trimmed. OpenTelemetry attribute keys are case-sensitive and whitespace-significant in some exporters, so silently trimming `" http.method"` would change the attribute's identity. A key that is empty or contains only whitespace is rejected; a key with leading or trailing whitespace is accepted as-is. If you need trimming, do it before calling the library and test the result yourself.

## Design notes

The window stores values eagerly rather than keeping running aggregates. Running
sums drift with floating point over long streams, and recomputing from a small
buffer is cheap enough that the drift is not worth the speed.

## Performance

The window keeps a bounded buffer, so `push` is constant time and memory does not
grow with the length of the stream. `peak` and `trough` are linear in the window
size, which is the trade that keeps `push` cheap.

## Limitations

Values are coerced to floats, so very large integers lose precision. If you need
exact integer aggregates over a window, this is the wrong tool.

