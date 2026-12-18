import { Hono } from 'hono';
import {
  listProviders,
  getProvider,
  createProvider,
  updateProvider,
  deleteProvider,
} from '../repo/provider.js';
import { listModelsByProvider } from '../repo/model.js';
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
import type {
  ApiPathMode,
  CreateProviderParams,
  FetchModelsDraftParams,
  Provider,
  ProviderType,
  TestDraftProviderParams,
  UpdateProviderParams,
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
  if (type !== 'openai' && type !== 'ollama') {
    throw new HttpError(400, "type must be 'openai' or 'ollama'");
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
