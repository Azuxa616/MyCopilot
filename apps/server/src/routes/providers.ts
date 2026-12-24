import { Hono } from 'hono';
import {
  listProviders,
  getProvider,
  createProvider,
  updateProvider,
  deleteProvider,
} from '../repo/provider.js';
import {
  createModel,
  listModelsByProvider,
  setModelVisionCapability,
} from '../repo/model.js';
import {
  fetchRemoteModels,
  RemoteModelsFetchError,
  testProvider,
} from '../llm/tester.js';
import { checkProviderUrlSsrf } from '../llm/ssrf.js';
import { successResponse } from '../utils/response.js';
import {
  isMaskedApiKey,
  isSensitiveHeaderName,
  maskApiKey,
  maskExtraHeaders,
  mergeExtraHeaders,
  validateExtraHeaders,
} from '../utils/mask.js';
import { HttpError } from '../middleware/error.js';
import {
  isProviderType,
  matchVisionCatalog,
  PROVIDER_CONFIG_EXPORT_VERSION,
  type ApiPathMode,
  type CapabilitySource,
  type CreateProviderParams,
  type ExportedModelConfig,
  type ExportedProviderConfig,
  type FetchModelsDraftParams,
  type ImportProviderConfigError,
  type ImportProviderConfigResult,
  type Provider,
  type ProviderConfigExportPayload,
  type ProviderType,
  type TestDraftProviderParams,
  type UpdateProviderParams,
} from '@my-copilot/shared';

export const providersApp = new Hono();

function maskProvider(provider: Provider): Provider {
  const maskedHeaders = maskExtraHeaders(provider.extraHeaders);
  const { extraHeaders: _raw, ...rest } = provider;
  void _raw;
  return {
    ...rest,
    apiKey: maskApiKey(provider.apiKey),
    ...(maskedHeaders ? { extraHeaders: maskedHeaders } : {}),
  };
}

function validateProviderType(type: unknown): ProviderType {
  if (!isProviderType(type)) {
    throw new HttpError(400, "type must be 'openai', 'ollama', 'anthropic', or 'gemini'");
  }
  return type;
}

function validateApiPathMode(mode: unknown): ApiPathMode | undefined {
  if (mode === undefined) return undefined;
  if (mode !== 'auto' && mode !== 'exact') {
    throw new HttpError(400, "apiPathMode must be 'auto' or 'exact'");
  }
  return mode;
}

function parseValidatedExtraHeaders(raw: unknown): Record<string, string> | undefined {
  if (raw === undefined) return undefined;
  try {
    return validateExtraHeaders(raw);
  } catch (err) {
    throw new HttpError(400, err instanceof Error ? err.message : 'Invalid extraHeaders');
  }
}

function assertSafeProviderUrl(baseUrl: string): void {
  const ssrf = checkProviderUrlSsrf(baseUrl);
  if (!ssrf.allowed) {
    throw new HttpError(400, ssrf.reason ?? 'Blocked URL');
  }
}

/**
 * Canonical origin tuple for credential-reuse comparison:
 * protocol + normalized hostname (lowercase, trailing dots stripped) + effective port.
 */
function canonicalOrigin(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    const defaultPort = parsed.protocol === 'https:' ? '443' : '80';
    const port = parsed.port || defaultPort;
    return `${parsed.protocol}//${host}:${port}`;
  } catch {
    return null;
  }
}

function willReuseStoredSensitiveHeaders(
  incomingHeaders: Record<string, string> | undefined,
  storedHeaders: Record<string, string> | undefined,
): boolean {
  if (!storedHeaders) return false;
  const storedSensitiveByLower = new Map<string, string>();
  for (const [key, value] of Object.entries(storedHeaders)) {
    if (isSensitiveHeaderName(key) && value.length > 0) {
      storedSensitiveByLower.set(key.toLowerCase(), value);
    }
  }
  if (storedSensitiveByLower.size === 0) return false;

  // Omitting extraHeaders reuses all stored headers (including sensitive ones)
  if (incomingHeaders === undefined) {
    return true;
  }

  for (const [key, value] of Object.entries(incomingHeaders)) {
    if (
      isSensitiveHeaderName(key) &&
      isMaskedApiKey(value) &&
      storedSensitiveByLower.has(key.toLowerCase())
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Resolve effective credentials for draft test / fetch-models endpoints.
 * When `providerId` is supplied, untouched masked apiKey / sensitive headers reuse stored values
 * ONLY if `body.baseUrl` matches the stored provider's canonical origin (prevents exfiltration).
 */
function resolveDraftCredentials(body: TestDraftProviderParams | FetchModelsDraftParams): {
  type: ProviderType;
  baseUrl: string;
  apiKey: string;
  apiPathMode: ApiPathMode;
  extraHeaders?: Record<string, string>;
  existingProvider?: Provider;
} {
  if (!body.type || !body.baseUrl) {
    throw new HttpError(400, 'Missing required fields: type, baseUrl');
  }
  const type = validateProviderType(body.type);
  const apiPathMode = validateApiPathMode(body.apiPathMode) ?? 'auto';
  const validatedHeaders = parseValidatedExtraHeaders(body.extraHeaders);

  const existingProvider = body.providerId ? getProvider(body.providerId) : undefined;
  if (body.providerId && !existingProvider) {
    throw new HttpError(404, 'Provider not found');
  }

  const reusingStoredApiKey = Boolean(
    existingProvider &&
      existingProvider.apiKey.length > 0 &&
      !body.clearApiKey &&
      (typeof body.apiKey !== 'string' || isMaskedApiKey(body.apiKey)),
  );
  const reusingStoredHeaders = Boolean(
    existingProvider &&
      willReuseStoredSensitiveHeaders(validatedHeaders, existingProvider.extraHeaders),
  );

  if (existingProvider && (reusingStoredApiKey || reusingStoredHeaders)) {
    const incomingOrigin = canonicalOrigin(body.baseUrl);
    const storedOrigin = canonicalOrigin(existingProvider.baseUrl);
    if (!incomingOrigin || !storedOrigin || incomingOrigin !== storedOrigin) {
      throw new HttpError(
        400,
        '修改服务器地址（跨源）时禁止复用已保存密钥或敏感请求头，请重新输入明文凭证后再测试',
      );
    }
  }

  let effectiveApiKey = '';
  if (body.clearApiKey) {
    effectiveApiKey = '';
  } else if (typeof body.apiKey === 'string' && !isMaskedApiKey(body.apiKey)) {
    effectiveApiKey = body.apiKey;
  } else if (existingProvider) {
    effectiveApiKey = existingProvider.apiKey;
  }

  let effectiveHeaders: Record<string, string> | undefined;
  if (validatedHeaders !== undefined) {
    effectiveHeaders = existingProvider
      ? mergeExtraHeaders(validatedHeaders, existingProvider.extraHeaders)
      : validatedHeaders;
  } else if (existingProvider?.extraHeaders) {
    effectiveHeaders = existingProvider.extraHeaders;
  }

  return {
    type,
    baseUrl: body.baseUrl,
    apiKey: effectiveApiKey,
    apiPathMode,
    extraHeaders: effectiveHeaders,
    existingProvider,
  };
}

// ─── Config Export / Import helpers ───

const MAX_IMPORT_PROVIDERS = 200;
const MAX_IMPORT_MODELS_PER_PROVIDER = 500;
const REDACTED_PLACEHOLDER = '****';
const VALID_CAPABILITY_SOURCES = new Set<CapabilitySource>([
  'manual',
  'catalog',
  'provider',
  'probe',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRedactedSecretPlaceholder(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (isMaskedApiKey(trimmed)) return true;
  if (/^\*{3,}$/.test(trimmed)) return true;
  if (/^(?:<redacted>|\[redacted\])$/i.test(trimmed)) return true;
  return false;
}

function normalizeProviderDedupKey(type: ProviderType, baseUrl: string, name: string): string {
  const normalizedUrl = baseUrl.trim().replace(/\/+$/, '').toLowerCase();
  const normalizedName = name.trim().toLowerCase();
  return `${type}|${normalizedUrl}|${normalizedName}`;
}

function sanitizeExportedHeaders(
  headers: Record<string, string> | undefined,
  includeSecrets: boolean,
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const entries = Object.entries(headers);
  if (entries.length === 0) return undefined;
  if (includeSecrets) {
    return Object.fromEntries(entries);
  }
  return Object.fromEntries(
    entries.map(([key, value]) => [
      key,
      isSensitiveHeaderName(key) ? (value ? REDACTED_PLACEHOLDER : '') : value,
    ]),
  );
}

function sanitizeImportedHeaders(
  headers: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (isSensitiveHeaderName(key) && isRedactedSecretPlaceholder(value)) {
      continue;
    }
    sanitized[key] = value;
  }
  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: string }).code;
  return (
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    err.message.includes('UNIQUE constraint failed')
  );
}

// ─── Static routes MUST precede /:id routes ───

providersApp.get('/export', (c) => {
  const includeSecrets = c.req.query('includeSecrets') === 'true';
  const providers = listProviders();

  const exportedProviders: ExportedProviderConfig[] = providers.map((provider) => {
    const models: ExportedModelConfig[] = listModelsByProvider(provider.id).map((m) => ({
      name: m.name,
      ...(m.displayName !== undefined ? { displayName: m.displayName } : {}),
      enabled: m.enabled,
      ...(m.sortOrder !== undefined ? { sortOrder: m.sortOrder } : {}),
      ...(m.contextWindow !== undefined ? { contextWindow: m.contextWindow } : {}),
      ...(m.maxOutputTokens !== undefined ? { maxOutputTokens: m.maxOutputTokens } : {}),
      ...(m.capabilities ? { capabilities: m.capabilities } : {}),
    }));

    const exportedHeaders = sanitizeExportedHeaders(provider.extraHeaders, includeSecrets);
    const exportedApiKey = includeSecrets
      ? provider.apiKey
      : provider.apiKey
        ? REDACTED_PLACEHOLDER
        : '';

    return {
      name: provider.name,
      type: provider.type,
      baseUrl: provider.baseUrl,
      apiKey: exportedApiKey,
      enabled: provider.enabled,
      ...(provider.presetId ? { presetId: provider.presetId } : {}),
      apiPathMode: provider.apiPathMode,
      ...(exportedHeaders ? { extraHeaders: exportedHeaders } : {}),
      models,
    };
  });

  const payload: ProviderConfigExportPayload = {
    version: PROVIDER_CONFIG_EXPORT_VERSION,
    exportedAt: Date.now(),
    includeSecrets,
    providers: exportedProviders,
  };
  return successResponse(c, payload);
});

providersApp.post('/import', async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }

  if (!isPlainObject(rawBody)) {
    throw new HttpError(400, 'Invalid config payload: expected a JSON object');
  }
  if (rawBody.version !== PROVIDER_CONFIG_EXPORT_VERSION) {
    throw new HttpError(
      400,
      `Unsupported config version: expected ${PROVIDER_CONFIG_EXPORT_VERSION}`,
    );
  }
  if (!Array.isArray(rawBody.providers)) {
    throw new HttpError(400, 'Invalid config payload: providers must be an array');
  }
  if (rawBody.providers.length > MAX_IMPORT_PROVIDERS) {
    throw new HttpError(
      400,
      `Import payload exceeds maximum of ${MAX_IMPORT_PROVIDERS} providers`,
    );
  }

  const existingByKey = new Map<string, Provider>();
  const existingModelsCache = new Map<string, Set<string>>();
  for (const existing of listProviders()) {
    existingByKey.set(
      normalizeProviderDedupKey(existing.type, existing.baseUrl, existing.name),
      existing,
    );
  }

  const getExistingModelNames = (providerId: string): Set<string> => {
    let set = existingModelsCache.get(providerId);
    if (!set) {
      set = new Set(listModelsByProvider(providerId).map((m) => m.name));
      existingModelsCache.set(providerId, set);
    }
    return set;
  };

  let importedProviders = 0;
  let skippedProviders = 0;
  let importedModels = 0;
  let skippedModels = 0;
  const errors: ImportProviderConfigError[] = [];

  for (let i = 0; i < rawBody.providers.length; i++) {
    const item = rawBody.providers[i];
    if (!isPlainObject(item)) {
      errors.push({ providerIndex: i, message: 'Provider entry must be an object' });
      continue;
    }

    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const providerLabel = name || `#${i + 1}`;
    if (!name || name.length > 100) {
      errors.push({
        providerIndex: i,
        providerName: providerLabel,
        field: 'name',
        message: 'Provider name must be a non-empty string (<= 100 characters)',
      });
      continue;
    }

    if (!isProviderType(item.type)) {
      errors.push({
        providerIndex: i,
        providerName: providerLabel,
        field: 'type',
        message: "type must be 'openai', 'ollama', 'anthropic', or 'gemini'",
      });
      continue;
    }
    const type: ProviderType = item.type;

    const baseUrl = typeof item.baseUrl === 'string' ? item.baseUrl.trim() : '';
    if (!baseUrl || baseUrl.length > 500) {
      errors.push({
        providerIndex: i,
        providerName: providerLabel,
        field: 'baseUrl',
        message: 'baseUrl must be a non-empty string (<= 500 characters)',
      });
      continue;
    }

    const ssrf = checkProviderUrlSsrf(baseUrl);
    if (!ssrf.allowed) {
      errors.push({
        providerIndex: i,
        providerName: providerLabel,
        field: 'baseUrl',
        message: ssrf.reason ?? 'Blocked URL (SSRF policy)',
      });
      continue;
    }

    let apiPathMode: ApiPathMode = 'auto';
    if (item.apiPathMode !== undefined) {
      if (item.apiPathMode !== 'auto' && item.apiPathMode !== 'exact') {
        errors.push({
          providerIndex: i,
          providerName: providerLabel,
          field: 'apiPathMode',
          message: "apiPathMode must be 'auto' or 'exact'",
        });
        continue;
      }
      apiPathMode = item.apiPathMode;
    }

    if (item.enabled !== undefined && typeof item.enabled !== 'boolean') {
      errors.push({
        providerIndex: i,
        providerName: providerLabel,
        field: 'enabled',
        message: 'enabled must be a boolean',
      });
      continue;
    }
    const enabled = item.enabled ?? true;

    let presetId: string | undefined;
    if (item.presetId !== undefined) {
      if (typeof item.presetId !== 'string' || item.presetId.length > 100) {
        errors.push({
          providerIndex: i,
          providerName: providerLabel,
          field: 'presetId',
          message: 'presetId must be a string (<= 100 characters)',
        });
        continue;
      }
      presetId = item.presetId.trim() || undefined;
    }

    if (item.apiKey !== undefined && (typeof item.apiKey !== 'string' || item.apiKey.length > 2000)) {
      errors.push({
        providerIndex: i,
        providerName: providerLabel,
        field: 'apiKey',
        message: 'apiKey must be a string (<= 2000 characters)',
      });
      continue;
    }
    const rawApiKey = typeof item.apiKey === 'string' ? item.apiKey.trim() : '';
    const sanitizedApiKey = isRedactedSecretPlaceholder(rawApiKey) ? '' : rawApiKey;

    let sanitizedHeaders: Record<string, string> | undefined;
    if (item.extraHeaders !== undefined) {
      try {
        const validated = validateExtraHeaders(item.extraHeaders);
        sanitizedHeaders = sanitizeImportedHeaders(validated);
      } catch (err) {
        errors.push({
          providerIndex: i,
          providerName: providerLabel,
          field: 'extraHeaders',
          message: err instanceof Error ? err.message : 'Invalid extraHeaders',
        });
        continue;
      }
    }

    if (item.models !== undefined && !Array.isArray(item.models)) {
      errors.push({
        providerIndex: i,
        providerName: providerLabel,
        field: 'models',
        message: 'models must be an array',
      });
      continue;
    }
    const modelsInput = Array.isArray(item.models) ? item.models : [];
    if (modelsInput.length > MAX_IMPORT_MODELS_PER_PROVIDER) {
      errors.push({
        providerIndex: i,
        providerName: providerLabel,
        field: 'models',
        message: `models cannot exceed ${MAX_IMPORT_MODELS_PER_PROVIDER} entries per provider`,
      });
      continue;
    }

    const dedupKey = normalizeProviderDedupKey(type, baseUrl, name);
    let targetProvider = existingByKey.get(dedupKey);
    if (targetProvider) {
      skippedProviders++;
    } else {
      targetProvider = createProvider({
        name,
        type,
        baseUrl,
        apiKey: sanitizedApiKey,
        enabled,
        ...(presetId ? { presetId } : {}),
        apiPathMode,
        ...(sanitizedHeaders ? { extraHeaders: sanitizedHeaders } : {}),
      });
      existingByKey.set(dedupKey, targetProvider);
      existingModelsCache.set(targetProvider.id, new Set());
      importedProviders++;
    }

    const existingModelNames = getExistingModelNames(targetProvider.id);
    for (let mIdx = 0; mIdx < modelsInput.length; mIdx++) {
      const mItem = modelsInput[mIdx];
      if (!isPlainObject(mItem)) {
        errors.push({
          providerIndex: i,
          providerName: providerLabel,
          field: `models[${mIdx}]`,
          message: 'Model entry must be an object',
        });
        continue;
      }

      const modelName = typeof mItem.name === 'string' ? mItem.name.trim() : '';
      if (!modelName || modelName.length > 100) {
        errors.push({
          providerIndex: i,
          providerName: providerLabel,
          field: `models[${mIdx}].name`,
          message: 'Model name must be a non-empty string (<= 100 characters)',
        });
        continue;
      }

      if (existingModelNames.has(modelName)) {
        skippedModels++;
        continue;
      }

      const displayName =
        typeof mItem.displayName === 'string' && mItem.displayName.trim()
          ? mItem.displayName.trim().slice(0, 100)
          : undefined;
      const modelEnabled = typeof mItem.enabled === 'boolean' ? mItem.enabled : true;
      const sortOrder =
        typeof mItem.sortOrder === 'number' && Number.isInteger(mItem.sortOrder)
          ? mItem.sortOrder
          : undefined;
      const contextWindow =
        typeof mItem.contextWindow === 'number' &&
        Number.isInteger(mItem.contextWindow) &&
        mItem.contextWindow > 0
          ? mItem.contextWindow
          : undefined;
      const maxOutputTokens =
        typeof mItem.maxOutputTokens === 'number' &&
        Number.isInteger(mItem.maxOutputTokens) &&
        mItem.maxOutputTokens > 0
          ? mItem.maxOutputTokens
          : undefined;

      try {
        const createdModel = createModel(targetProvider.id, {
          name: modelName,
          ...(displayName ? { displayName } : {}),
          enabled: modelEnabled,
          ...(sortOrder !== undefined ? { sortOrder } : {}),
          ...(contextWindow !== undefined ? { contextWindow } : {}),
          ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        });
        existingModelNames.add(modelName);
        importedModels++;

        // 恢复合法视觉能力或按内置目录初始化
        const caps = isPlainObject(mItem.capabilities) ? mItem.capabilities : undefined;
        const capVision = caps?.vision;
        const capSources = isPlainObject(caps?.sources) ? caps.sources : undefined;
        const capSource =
          typeof capSources?.vision === 'string' &&
          VALID_CAPABILITY_SOURCES.has(capSources.vision as CapabilitySource)
            ? (capSources.vision as CapabilitySource)
            : undefined;
        if ((capVision === 'yes' || capVision === 'no') && capSource) {
          setModelVisionCapability(createdModel.id, capVision, capSource);
        } else if (matchVisionCatalog(createdModel.name) === 'yes') {
          setModelVisionCapability(createdModel.id, 'yes', 'catalog');
        }
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          existingModelNames.add(modelName);
          skippedModels++;
          continue;
        }
        throw err;
      }
    }
  }

  const result: ImportProviderConfigResult = {
    importedProviders,
    skippedProviders,
    importedModels,
    skippedModels,
    errors,
  };
  return successResponse(c, result);
});

// ─── Static draft routes MUST precede /:id routes ───

providersApp.post('/test-draft', async (c) => {
  const body = await c.req.json<TestDraftProviderParams>();
  const resolved = resolveDraftCredentials(body);
  const result = await testProvider(resolved.type, resolved.baseUrl, resolved.apiKey, {
    apiPathMode: resolved.apiPathMode,
    extraHeaders: resolved.extraHeaders,
  });
  return successResponse(c, result);
});

providersApp.post('/fetch-models-draft', async (c) => {
  const body = await c.req.json<FetchModelsDraftParams>();
  const resolved = resolveDraftCredentials(body);
  const existingModelNames = resolved.existingProvider
    ? new Set(listModelsByProvider(resolved.existingProvider.id).map((m) => m.name))
    : undefined;

  try {
    const items = await fetchRemoteModels(resolved.type, resolved.baseUrl, resolved.apiKey, {
      apiPathMode: resolved.apiPathMode,
      extraHeaders: resolved.extraHeaders,
      existingModelNames,
    });
    return successResponse(c, items);
  } catch (err) {
    if (err instanceof RemoteModelsFetchError) {
      throw new HttpError(err.statusCode, err.message);
    }
    throw err;
  }
});

// ─── Standard CRUD & saved-provider operations ───

providersApp.get('/', (c) => {
  const data = listProviders();
  return successResponse(c, data.map(maskProvider));
});

providersApp.post('/', async (c) => {
  const body = await c.req.json<CreateProviderParams>();

  if (!body.name || !body.type || !body.baseUrl) {
    throw new HttpError(400, 'Missing required fields: name, type, baseUrl');
  }
  validateProviderType(body.type);
  if (body.name.length > 100) {
    throw new HttpError(400, 'Name must be 100 characters or less');
  }
  if (body.baseUrl.length > 500) {
    throw new HttpError(400, 'Base URL must be 500 characters or less');
  }
  assertSafeProviderUrl(body.baseUrl);
  const apiPathMode = validateApiPathMode(body.apiPathMode);
  const extraHeaders = parseValidatedExtraHeaders(body.extraHeaders);

  const data = createProvider({
    ...body,
    apiKey: body.apiKey ?? '',
    ...(apiPathMode ? { apiPathMode } : {}),
    ...(extraHeaders ? { extraHeaders } : {}),
  });
  return successResponse(c, maskProvider(data), 201);
});

providersApp.get('/:id', (c) => {
  const id = c.req.param('id');
  const data = getProvider(id);
  if (!data) {
    throw new HttpError(404, 'Provider not found');
  }
  return successResponse(c, maskProvider(data));
});

providersApp.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<UpdateProviderParams>();

  if (body.type !== undefined) {
    validateProviderType(body.type);
  }
  if (body.name !== undefined && body.name.length > 100) {
    throw new HttpError(400, 'Name must be 100 characters or less');
  }
  if (body.baseUrl !== undefined) {
    if (body.baseUrl.length > 500) {
      throw new HttpError(400, 'Base URL must be 500 characters or less');
    }
    assertSafeProviderUrl(body.baseUrl);
  }
  const apiPathMode = validateApiPathMode(body.apiPathMode);
  const validatedHeaders = parseValidatedExtraHeaders(body.extraHeaders);

  const patch: UpdateProviderParams = {
    ...body,
    ...(apiPathMode ? { apiPathMode } : {}),
  };

  if (body.clearApiKey === true) {
    patch.clearApiKey = true;
    patch.apiKey = '';
  } else if (typeof body.apiKey === 'string' && isMaskedApiKey(body.apiKey)) {
    // Masked/empty apiKey round-trip → keep the stored key
    delete patch.apiKey;
  }

  if (validatedHeaders !== undefined) {
    const existing = getProvider(id);
    if (!existing) {
      throw new HttpError(404, 'Provider not found');
    }
    patch.extraHeaders = mergeExtraHeaders(validatedHeaders, existing.extraHeaders);
  }

  const data = updateProvider(id, patch);
  if (!data) {
    throw new HttpError(404, 'Provider not found');
  }
  return successResponse(c, maskProvider(data));
});

providersApp.delete('/:id', (c) => {
  const id = c.req.param('id');
  const deleted = deleteProvider(id);
  if (!deleted) {
    throw new HttpError(404, 'Provider not found');
  }
  return successResponse(c, { deleted });
});

providersApp.post('/:id/test', async (c) => {
  const id = c.req.param('id');
  const provider = getProvider(id);
  if (!provider) {
    throw new HttpError(404, 'Provider not found');
  }

  const result = await testProvider(provider.type, provider.baseUrl, provider.apiKey, {
    apiPathMode: provider.apiPathMode,
    extraHeaders: provider.extraHeaders,
  });
  return successResponse(c, result);
});

providersApp.post('/:id/fetch-models', async (c) => {
  const id = c.req.param('id');
  const provider = getProvider(id);
  if (!provider) {
    throw new HttpError(404, 'Provider not found');
  }

  const existingModelNames = new Set(listModelsByProvider(id).map((m) => m.name));
  try {
    const items = await fetchRemoteModels(provider.type, provider.baseUrl, provider.apiKey, {
      apiPathMode: provider.apiPathMode,
      extraHeaders: provider.extraHeaders,
      existingModelNames,
    });
    return successResponse(c, items);
  } catch (err) {
    if (err instanceof RemoteModelsFetchError) {
      throw new HttpError(err.statusCode, err.message);
    }
    throw err;
  }
});
