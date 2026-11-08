/**
 * Public entry point for opentelemetry-attribute-sanitizer-kit.
 *
 * The library exposes a small, dependency-free toolkit for validating and
 * coercing OpenTelemetry attribute key/value pairs against the semantic type
 * constraints described in the OpenTelemetry specification. The implementation
 * is intentionally conservative: it never mutates the input object and it
 * reports the first failure rather than accumulating errors, because callers
 * almost always want to drop or repair a single bad attribute, not render a
 * form.
 */

import { sanitizeAttribute, sanitizeAttributes } from './core.js';

export { sanitizeAttribute, sanitizeAttributes };
