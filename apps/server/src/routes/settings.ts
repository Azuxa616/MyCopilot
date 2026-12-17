import { Hono } from 'hono';
import {
  ASK_USER_MAX_TIMEOUT_MS,
  ASK_USER_TIMEOUT_CONFIG_KEY,
  DEFAULT_MODEL_CONFIG_KEY,
} from '@my-copilot/shared';
import * as config from '../repo/config.js';
import { getModel } from '../repo/model.js';
import { getProvider } from '../repo/provider.js';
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

// ---------------------------------------------------------------------------
// Global default model setting (/api/settings/default-model)
// ---------------------------------------------------------------------------

export const defaultModelSettingsApp = new Hono();

defaultModelSettingsApp.get('/', (c) => {
  const stored = config.get(DEFAULT_MODEL_CONFIG_KEY)?.trim();
  if (!stored) {
    return successResponse(c, { modelId: null });
  }
  const model = getModel(stored);
  if (!model || !model.enabled) {
    return successResponse(c, { modelId: null });
  }
  const provider = getProvider(model.providerId);
  if (!provider || !provider.enabled) {
    return successResponse(c, { modelId: null });
  }
  return successResponse(c, { modelId: model.id });
});

defaultModelSettingsApp.put('/', async (c) => {
  const rawBody = await c.req.json<unknown>().catch(() => {
    throw new HttpError(400, 'Invalid JSON body');
  });
  if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
    throw new HttpError(400, 'Invalid JSON body');
  }
  const { modelId } = rawBody as { modelId?: unknown };
  if (modelId === null) {
    config.set(DEFAULT_MODEL_CONFIG_KEY, '');
    return successResponse(c, { modelId: null });
  }
  if (typeof modelId !== 'string' || modelId.trim().length === 0) {
    throw new HttpError(400, 'modelId must be a non-empty string or null');
  }
  const trimmed = modelId.trim();
  const model = getModel(trimmed);
  if (!model) {
    throw new HttpError(404, 'Model not found');
  }
  if (!model.enabled) {
    throw new HttpError(400, 'Model is disabled');
  }
  const provider = getProvider(model.providerId);
  if (!provider) {
    throw new HttpError(404, 'Provider not found');
  }
  if (!provider.enabled) {
    throw new HttpError(400, 'Provider is disabled');
  }
  config.set(DEFAULT_MODEL_CONFIG_KEY, model.id);
  return successResponse(c, { modelId: model.id });
});
