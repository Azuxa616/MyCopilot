import { describe, it, expect } from 'vitest';
import {
  maskApiKey,
  isMaskedApiKey,
  validateExtraHeaders,
  maskExtraHeaders,
  mergeExtraHeaders,
} from '../mask.js';

describe('maskApiKey', () => {
  it('masks long keys keeping first/last 4 chars', () => {
    expect(maskApiKey('sk-1234567890abcdef')).toBe('sk-1****cdef');
  });

  it('fully masks non-empty keys of 8 chars or fewer and returns empty string for empty key', () => {
    expect(maskApiKey('12345678')).toBe('****');
    expect(maskApiKey('short')).toBe('****');
    expect(maskApiKey('')).toBe('');
  });
});

describe('isMaskedApiKey', () => {
  it('treats empty and ****-containing values as masked', () => {
    expect(isMaskedApiKey('')).toBe(true);
    expect(isMaskedApiKey('sk-1****cdef')).toBe(true);
  });

  it('treats real keys as not masked', () => {
    expect(isMaskedApiKey('sk-real-key-value')).toBe(false);
  });
});

describe('extraHeaders validation, masking, and merging', () => {
  it('validates headers and rejects hop-by-hop, invalid names, excessive count, and long values', () => {
    expect(validateExtraHeaders({ 'X-Title': 'MyCopilot', 'HTTP-Referer': 'https://a.test' })).toEqual({
      'X-Title': 'MyCopilot',
      'HTTP-Referer': 'https://a.test',
    });
    expect(() => validateExtraHeaders({ Host: 'evil.com' })).toThrow(/Hop-by-hop/);
    expect(() => validateExtraHeaders({ Connection: 'keep-alive' })).toThrow(/Hop-by-hop/);
    expect(() => validateExtraHeaders({ 'Content-Length': '10' })).toThrow(/Hop-by-hop/);
    expect(() => validateExtraHeaders({ 'Transfer-Encoding': 'chunked' })).toThrow(/Hop-by-hop/);
    expect(() => validateExtraHeaders({ 'Bad Header': 'v' })).toThrow(/Invalid header name/);
    expect(() => validateExtraHeaders({ 'X-Long': 'a'.repeat(2001) })).toThrow(/2000/);

    const tooMany: Record<string, string> = {};
    for (let i = 0; i < 21; i++) tooMany[`X-H-${i}`] = 'v';
    expect(() => validateExtraHeaders(tooMany)).toThrow(/20/);
  });

  it('masks only sensitive header values and preserves them on masked round-trip', () => {
    const raw = {
      'X-Title': 'MyCopilot',
      Authorization: 'Bearer-1234567890',
      'X-Api-Key': 'secretkey9876',
    };
    const masked = maskExtraHeaders(raw);
    expect(masked).toEqual({
      'X-Title': 'MyCopilot',
      Authorization: 'Bear****7890',
      'X-Api-Key': 'secr****9876',
    });

    const merged = mergeExtraHeaders(
      {
        'X-Title': 'NewTitle',
        Authorization: 'Bear****7890',
        'X-Api-Key': 'brand-new-secret-key',
      },
      raw,
    );
    expect(merged).toEqual({
      'X-Title': 'NewTitle',
      Authorization: 'Bearer-1234567890',
      'X-Api-Key': 'brand-new-secret-key',
    });
  });
});