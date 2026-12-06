import { Hono } from 'hono';
import { ASK_USER_MAX_TIMEOUT_MS, ASK_USER_TIMEOUT_CONFIG_KEY } from '@my-copilot/shared';
import * as config from '../repo/config.js';
import { successResponse } from '../utils/response.js';
import { HttpError } from '../middleware/error.js';

export const settingsApp = new Hono();

settingsApp.get('/', (c) => {
  const stored = config.get(ASK_USER_TIMEOUT_CONFIG_KEY);
  const parsed = stored === undefined ? 0 : Number(stored);
  const timeoutMs = Number.isInteger(parsed) && parsed > 0
    ? Math.min(parsed, ASK_USER_MAX_TIMEOUT_MS)
    : null;
  return successResponse(c, { timeoutMs });
});

settingsApp.put('/', async (c) => {
  const rawBody = await c.req.json<unknown>().catch(() => {
    throw new HttpError(400, 'Invalid JSON body');
  });
  if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
    throw new HttpError(400, 'Invalid JSON body');
  }
  const { timeoutMs } = rawBody as { timeoutMs?: unknown };
  if (timeoutMs !== null && timeoutMs !== 0 && (typeof timeoutMs !== 'number' || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > ASK_USER_MAX_TIMEOUT_MS)) {
    throw new HttpError(400, `timeoutMs 必须为 null、0 或 1..${ASK_USER_MAX_TIMEOUT_MS} 的整数。`);
  }
  const normalized = timeoutMs === null || timeoutMs === 0 ? 0 : timeoutMs;
  config.set(ASK_USER_TIMEOUT_CONFIG_KEY, String(normalized));
  return successResponse(c, { timeoutMs: normalized === 0 ? null : normalized });
});
