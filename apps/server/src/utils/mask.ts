/**
 * Mask an API key for API responses:
 * - empty string → '' (never falsify "configured" state)
 * - non-empty keys of 8 chars or fewer → '****'
 * - longer keys → first 4 + '****' + last 4
 */
export function maskApiKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '****';
  return `${key.slice(0, 4)}****${key.slice(-4)}`;
}

/**
 * True when a submitted apiKey value is a masked round-trip (or empty)
 * and must therefore NOT overwrite the stored key on PATCH.
 * Real API keys never contain `****`.
 */
export function isMaskedApiKey(key: string): boolean {
  return key === '' || key.includes('****');
}

const MAX_EXTRA_HEADERS = 20;
const MAX_HEADER_VALUE_LENGTH = 2000;
const HEADER_NAME_REGEX = /^[A-Za-z0-9-]+$/;
const HOP_BY_HOP_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
]);
const SENSITIVE_HEADER_REGEX = /authorization|api[-_]?key|token|secret|cookie/i;

export function isSensitiveHeaderName(name: string): boolean {
  return SENSITIVE_HEADER_REGEX.test(name);
}

/**
 * Validate custom provider HTTP headers.
 * Throws an Error with a user-readable message on invalid input.
 */
export function validateExtraHeaders(input: unknown): Record<string, string> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('extraHeaders must be a key-value object');
  }

  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > MAX_EXTRA_HEADERS) {
    throw new Error(`extraHeaders cannot exceed ${MAX_EXTRA_HEADERS} entries`);
  }

  const normalized: Record<string, string> = {};
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim();
    if (!key || !HEADER_NAME_REGEX.test(key)) {
      throw new Error(`Invalid header name: ${rawKey}`);
    }
    if (HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      throw new Error(`Hop-by-hop header is not allowed: ${key}`);
    }
    if (typeof rawValue !== 'string') {
      throw new Error(`Header value for "${key}" must be a string`);
    }
    if (rawValue.length > MAX_HEADER_VALUE_LENGTH) {
      throw new Error(`Header value for "${key}" exceeds ${MAX_HEADER_VALUE_LENGTH} characters`);
    }
    if (/[\r\n]/.test(rawValue)) {
      throw new Error(`Header value for "${key}" contains invalid newline characters`);
    }
    normalized[key] = rawValue;
  }

  return normalized;
}

/** Mask sensitive header values for read API responses. */
export function maskExtraHeaders(
  headers?: Record<string, string>,
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const keys = Object.keys(headers);
  if (keys.length === 0) return undefined;

  const masked: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    masked[key] = isSensitiveHeaderName(key) ? maskApiKey(value) : value;
  }
  return masked;
}

/**
 * Merge validated incoming headers with existing stored headers.
 * Sensitive headers sent back with masked values (`****` or empty) keep their stored values.
 */
export function mergeExtraHeaders(
  incoming: Record<string, string>,
  existing?: Record<string, string>,
): Record<string, string> {
  if (!existing) return { ...incoming };

  const existingByLower = new Map<string, string>();
  for (const [key, value] of Object.entries(existing)) {
    existingByLower.set(key.toLowerCase(), value);
  }

  const merged: Record<string, string> = {};
  for (const [key, value] of Object.entries(incoming)) {
    if (isSensitiveHeaderName(key) && isMaskedApiKey(value)) {
      const stored = existingByLower.get(key.toLowerCase());
      merged[key] = stored !== undefined ? stored : value;
    } else {
      merged[key] = value;
    }
  }
  return merged;
}
