import { Hono } from 'hono';
import {
  listModelsByProvider,
  getModel,
  getModelByProviderAndName,
  createModel,
  updateModel,
  deleteModel,
  setModelVisionCapability,
  clearModelVisionCapability,
} from '../repo/model.js';
import { getProvider } from '../repo/provider.js';
import { successResponse } from '../utils/response.js';
import { HttpError } from '../middleware/error.js';
import { ProviderError } from '../llm/index.js';
import { testModelChat } from '../llm/tester.js';
import { probeVisionByChat } from '../capability/probe.js';
import { resolveAndPersistVision } from '../capability/resolve.js';
import { isVisionCapabilityError } from '../capability/classify.js';
import {
  matchVisionCatalog,
  type BatchCreateModelsParams,
  type BatchCreateModelsResult,
  type CreateModelParams,
  type Model,
  type ProbeVisionResponse,
  type UpdateModelParams,
} from '@my-copilot/shared';

function isUniqueConstraintError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: string }).code;
  return (
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    err.message.includes('UNIQUE constraint failed')
  );
}

function validateOptionalPositiveInt(value: unknown, fieldName: string): number | null | undefined {
  if (value === undefined || value === null) return value;
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new HttpError(400, `${fieldName} must be a positive integer`);
  }
  return value;
}

function validateOptionalInt(value: unknown, fieldName: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new HttpError(400, `${fieldName} must be an integer`);
  }
  return value;
}

function applyInitialVisionCatalog(model: Model): Model {
  if (matchVisionCatalog(model.name) === 'yes') {
    return setModelVisionCapability(model.id, 'yes', 'catalog') ?? model;
  }
  return model;
}

export const modelsApp = new Hono();

modelsApp.get('/', (c) => {
  const providerId = c.req.param('providerId');
  if (!providerId) {
    throw new HttpError(400, 'Missing providerId');
  }
  const data = listModelsByProvider(providerId);
  return successResponse(c, data);
});

modelsApp.post('/batch', async (c) => {
  const providerId = c.req.param('providerId');
  if (!providerId) {
    throw new HttpError(400, 'Missing providerId');
  }
  const provider = getProvider(providerId);
  if (!provider) {
    throw new HttpError(404, 'Provider not found');
  }

  const body = await c.req.json<BatchCreateModelsParams>();
  if (!body || !Array.isArray(body.models)) {
    throw new HttpError(400, 'models must be an array');
  }

  const existingNames = new Set(listModelsByProvider(providerId).map((m) => m.name));
  const created: Model[] = [];
  const skipped: string[] = [];

  for (const item of body.models) {
    const name = typeof item?.name === 'string' ? item.name.trim() : '';
    if (!name || name.length > 100) {
      continue;
    }
    if (existingNames.has(name)) {
      skipped.push(name);
      continue;
    }
    const displayName =
      typeof item.displayName === 'string' && item.displayName.trim()
        ? item.displayName.trim().slice(0, 100)
        : undefined;
    try {
      const createdModel = createModel(providerId, {
        name,
        ...(displayName ? { displayName } : {}),
        enabled: item.enabled ?? true,
        ...(typeof item.sortOrder === 'number' && Number.isInteger(item.sortOrder)
          ? { sortOrder: item.sortOrder }
          : {}),
        ...(typeof item.contextWindow === 'number' &&
        Number.isInteger(item.contextWindow) &&
        item.contextWindow > 0
          ? { contextWindow: item.contextWindow }
          : {}),
        ...(typeof item.maxOutputTokens === 'number' &&
        Number.isInteger(item.maxOutputTokens) &&
        item.maxOutputTokens > 0
          ? { maxOutputTokens: item.maxOutputTokens }
          : {}),
      });
      existingNames.add(name);
      created.push(applyInitialVisionCatalog(createdModel));
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        skipped.push(name);
        continue;
      }
      throw err;
    }
  }

  const result: BatchCreateModelsResult = { created, skipped };
  return successResponse(c, result, 201);
});

modelsApp.post('/', async (c) => {
  const providerId = c.req.param('providerId');
  if (!providerId) {
    throw new HttpError(400, 'Missing providerId');
  }
  const body = await c.req.json<CreateModelParams>();

  if (!body.name) {
    throw new HttpError(400, 'Missing required field: name');
  }
  if (body.name.length > 100) {
    throw new HttpError(400, 'Name must be 100 characters or less');
  }
  if (body.displayName && body.displayName.length > 100) {
    throw new HttpError(400, 'Display name must be 100 characters or less');
  }
  validateOptionalInt(body.sortOrder, 'sortOrder');
  validateOptionalPositiveInt(body.contextWindow, 'contextWindow');
  validateOptionalPositiveInt(body.maxOutputTokens, 'maxOutputTokens');

  if (typeof getModelByProviderAndName === 'function') {
    const duplicate = getModelByProviderAndName(providerId, body.name);
    if (duplicate) {
      throw new HttpError(409, `Model "${body.name}" already exists for this provider`);
    }
  }

  try {
    const created = createModel(providerId, body);
    const data = applyInitialVisionCatalog(created);
    return successResponse(c, data, 201);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new HttpError(409, `Model "${body.name}" already exists for this provider`);
    }
    throw err;
  }
});

modelsApp.get('/:id', (c) => {
  const id = c.req.param('id');
  const data = getModel(id);
  if (!data) {
    throw new HttpError(404, 'Model not found');
  }
  return successResponse(c, data);
});

function handleUpdateModelRequest(id: string, body: UpdateModelParams): Model {
  if (body.name !== undefined && body.name.length > 100) {
    throw new HttpError(400, 'Name must be 100 characters or less');
  }
  if (typeof body.displayName === 'string' && body.displayName.length > 100) {
    throw new HttpError(400, 'Display name must be 100 characters or less');
  }
  validateOptionalInt(body.sortOrder, 'sortOrder');
  validateOptionalPositiveInt(body.contextWindow, 'contextWindow');
  validateOptionalPositiveInt(body.maxOutputTokens, 'maxOutputTokens');

  try {
    const data = updateModel(id, body);
    if (!data) {
      throw new HttpError(404, 'Model not found');
    }
    return data;
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new HttpError(409, `Model "${body.name ?? ''}" already exists for this provider`);
    }
    throw err;
  }
}

modelsApp.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<UpdateModelParams>();
  const data = handleUpdateModelRequest(id, body);
  return successResponse(c, data);
});

modelsApp.delete('/:id', (c) => {
  const id = c.req.param('id');
  const deleted = deleteModel(id);
  if (!deleted) {
    throw new HttpError(404, 'Model not found');
  }
  return successResponse(c, { deleted });
});

// ---------------------------------------------------------------------------
// Direct /api/models/:id endpoints — 挂载于 /api/models（见 index.ts）：
//   POST  /:id/probe-vision   设置页"测试图片输入"（设计 L4）
//   PATCH /:id/capabilities   手动设置/清除能力（source=manual 锁）
//   POST  /:id/test-chat      轻量对话冒烟测试（maxTokens: 16, 15s）
//   GET/PATCH/DELETE /:id     直接按模型 ID 读写删（对齐 web api/real/providers.ts）
// ---------------------------------------------------------------------------

export const modelCapabilitiesApp = new Hono();

modelCapabilitiesApp.post('/:id/probe-vision', async (c) => {
  const id = c.req.param('id');
  const model = getModel(id);
  if (!model) {
    throw new HttpError(404, 'Model not found');
  }
  const provider = getProvider(model.providerId);
  if (!provider) {
    throw new HttpError(404, 'Provider not found');
  }

  // manual 锁：手动是最终仲裁，探测不覆盖（locked 标记供 UI 提示）。
  if (model.capabilities?.sources?.vision === 'manual') {
    const payload: ProbeVisionResponse = {
      model,
      probe: {
        method: 'skipped',
        vision: model.capabilities.vision ?? 'unknown',
        source: 'manual',
        locked: true,
      },
    };
    return successResponse(c, payload);
  }

  // ollama：provider 原生 /api/show 即确定性判定（chat 消息格式不支持 content array）。
  if (provider.type === 'ollama') {
    const updated = (await resolveAndPersistVision(model, provider)) ?? model;
    const caps = updated.capabilities;
    const payload: ProbeVisionResponse = {
      model: updated,
      probe: {
        method: 'provider-show',
        vision: caps?.vision ?? 'unknown',
        ...(caps?.sources?.vision ? { source: caps.sources.vision } : {}),
      },
    };
    return successResponse(c, payload);
  }

  // openai 兼容：真实小图请求 + 答案验证（设计 L4；判定标准见 capability/probe.ts）。
  try {
    const verdict = await probeVisionByChat(provider, model.name);
    const updated = setModelVisionCapability(id, verdict, 'probe') ?? model;
    const payload: ProbeVisionResponse = {
      model: updated,
      probe: {
        method: 'chat',
        vision: verdict,
        source: 'probe',
        ...(verdict === 'no'
          ? { message: '模型未能正确说出探测图片的颜色（不支持图片输入或为降级占位）' }
          : {}),
      },
    };
    return successResponse(c, payload);
  } catch (err) {
    if (
      err instanceof ProviderError &&
      isVisionCapabilityError({ statusCode: err.statusCode, message: err.message, details: err.details })
    ) {
      const updated = setModelVisionCapability(id, 'no', 'probe') ?? model;
      const payload: ProbeVisionResponse = {
        model: updated,
        probe: { method: 'chat', vision: 'no', source: 'probe', message: err.message },
      };
      return successResponse(c, payload);
    }
    throw new HttpError(502, `探测失败：${err instanceof Error ? err.message : String(err)}`);
  }
});

modelCapabilitiesApp.patch('/:id/capabilities', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<{ vision: 'yes' | 'no' | null }>();

  if (body.vision !== 'yes' && body.vision !== 'no' && body.vision !== null) {
    throw new HttpError(400, "vision must be 'yes', 'no' or null");
  }

  const updated =
    body.vision === null
      ? clearModelVisionCapability(id)
      : setModelVisionCapability(id, body.vision, 'manual');
  if (!updated) {
    throw new HttpError(404, 'Model not found');
  }
  return successResponse(c, updated);
});

modelCapabilitiesApp.post('/:id/test-chat', async (c) => {
  const id = c.req.param('id');
  const model = getModel(id);
  if (!model) {
    throw new HttpError(404, 'Model not found');
  }
  const provider = getProvider(model.providerId);
  if (!provider) {
    throw new HttpError(404, 'Provider not found');
  }

  const result = await testModelChat(provider, model.name);
  return successResponse(c, result);
});

modelCapabilitiesApp.get('/:id', (c) => {
  const id = c.req.param('id');
  const data = getModel(id);
  if (!data) {
    throw new HttpError(404, 'Model not found');
  }
  return successResponse(c, data);
});

modelCapabilitiesApp.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<UpdateModelParams>();
  const data = handleUpdateModelRequest(id, body);
  return successResponse(c, data);
});

modelCapabilitiesApp.delete('/:id', (c) => {
  const id = c.req.param('id');
  const deleted = deleteModel(id);
  if (!deleted) {
    throw new HttpError(404, 'Model not found');
  }
  return successResponse(c, { deleted });
});
