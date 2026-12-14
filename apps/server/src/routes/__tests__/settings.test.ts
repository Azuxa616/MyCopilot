import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { ASK_USER_MAX_TIMEOUT_MS, ASK_USER_TIMEOUT_CONFIG_KEY } from '@my-copilot/shared';
import { initDatabase, getDb } from '../../db/index.js';
import * as config from '../../repo/config.js';
import { errorMiddleware } from '../../middleware/error.js';
import { settingsApp } from '../settings.js';

function createTestApp() {
  const app = new Hono();
  app.onError(errorMiddleware());
  app.route('/', settingsApp);
  return app;
}

describe('ask-user settings routes', () => {
  let testDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), 'my-copilot-settings-route-'));
    initDatabase(testDir);
  });

  afterEach(() => {
    getDb().close();
    rmSync(testDir, { recursive: true, force: true });
  });

  it('returns null by default and persists valid timeout updates', async () => {
    const initial = await createTestApp().request('/');
    expect(initial.status).toBe(200);
    expect(await initial.json()).toEqual({ code: 0, msg: 'ok', data: { timeoutMs: null } });

    const putValid = await createTestApp().request('/', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeoutMs: 5000 }),
    });
    expect(putValid.status).toBe(200);
    expect(await putValid.json()).toEqual({ code: 0, msg: 'ok', data: { timeoutMs: 5000 } });

    const afterSet = await createTestApp().request('/');
    expect(await afterSet.json()).toEqual({ code: 0, msg: 'ok', data: { timeoutMs: 5000 } });

    const putReset = await createTestApp().request('/', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeoutMs: null }),
    });
    expect(putReset.status).toBe(200);
    expect(await putReset.json()).toEqual({ code: 0, msg: 'ok', data: { timeoutMs: null } });
  });

  it('rejects out-of-range, non-integer, and malformed JSON bodies with 400', async () => {
    const invalidPayloads = [
      '{bad-json',
      JSON.stringify([]),
      JSON.stringify({ timeoutMs: -1 }),
      JSON.stringify({ timeoutMs: 1.5 }),
      JSON.stringify({ timeoutMs: ASK_USER_MAX_TIMEOUT_MS + 1 }),
      JSON.stringify({ timeoutMs: '5000' }),
    ];
    for (const body of invalidPayloads) {
      const res = await createTestApp().request('/', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      expect(res.status).toBe(400);
    }
  });

  it('clamps oversized stored values on GET to ASK_USER_MAX_TIMEOUT_MS', async () => {
    config.set(ASK_USER_TIMEOUT_CONFIG_KEY, String(ASK_USER_MAX_TIMEOUT_MS + 999_999));
    const res = await createTestApp().request('/');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ code: 0, msg: 'ok', data: { timeoutMs: ASK_USER_MAX_TIMEOUT_MS } });
  });
});
