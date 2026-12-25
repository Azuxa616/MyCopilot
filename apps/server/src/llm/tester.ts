import {
  matchVisionCatalog,
  resolveProviderEndpoints,
  type ApiPathMode,
  type FetchedModelItem,
  type ModelTestChatResult,
  type Provider,
  type ProviderTestResult,
  type ProviderType,
} from '@my-copilot/shared';
import { DEFAULT_ANTHROPIC_VERSION, getAdapter, ProviderError } from './index.js';
import { checkProviderUrlSsrf, safeProviderFetch, SsrfBlockedError } from './ssrf.js';

export interface ProviderRequestOptions {
  apiPathMode?: ApiPathMode;
  extraHeaders?: Record<string, string>;
  allowLocal?: boolean;
}

function buildProbeHeaders(
  type: ProviderType,
  apiKey?: string,
  extraHeaders?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = {
    ...(extraHeaders ?? {}),
    Accept: 'application/json',
  };
  const lowerKeys = new Set(Object.keys(headers).map((key) => key.toLowerCase()));

  if (type === 'openai' && apiKey && !lowerKeys.has('authorization')) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  } else if (type === 'anthropic') {
    if (!lowerKeys.has('anthropic-version')) {
      headers['anthropic-version'] = DEFAULT_ANTHROPIC_VERSION;
    }
    if (apiKey && !lowerKeys.has('x-api-key')) {
      headers['x-api-key'] = apiKey;
    }
  } else if (type === 'gemini') {
    if (apiKey && !lowerKeys.has('x-goog-api-key') && !lowerKeys.has('authorization')) {
      headers['x-goog-api-key'] = apiKey;
    }
  }
  return headers;
}

interface ExtractedModelEntry {
  id: string;
  name: string;
}

function extractModelEntries(type: ProviderType, payload: unknown): ExtractedModelEntry[] {
  if (!payload || typeof payload !== 'object') return [];

  const entries: ExtractedModelEntry[] = [];
  if (type === 'ollama') {
    const models = (payload as { models?: unknown }).models;
    if (Array.isArray(models)) {
      for (const entry of models) {
        if (entry && typeof entry === 'object') {
          const item = entry as { name?: unknown; model?: unknown };
          const id = typeof item.name === 'string'
            ? item.name.trim()
            : typeof item.model === 'string'
              ? item.model.trim()
              : '';
          if (id) entries.push({ id, name: id });
        }
      }
    }
    return entries;
  }

  if (type === 'anthropic') {
    const data = Array.isArray((payload as { data?: unknown }).data)
      ? ((payload as { data: unknown[] }).data)
      : [];
    for (const entry of data) {
      if (entry && typeof entry === 'object') {
        const item = entry as { id?: unknown; display_name?: unknown };
        const id = typeof item.id === 'string' ? item.id.trim() : '';
        if (!id) continue;
        const displayName =
          typeof item.display_name === 'string' && item.display_name.trim()
            ? item.display_name.trim()
            : id;
        entries.push({ id, name: displayName });
      }
    }
    return entries;
  }

  if (type === 'gemini') {
    const models = Array.isArray((payload as { models?: unknown }).models)
      ? ((payload as { models: unknown[] }).models)
      : [];
    for (const entry of models) {
      if (entry && typeof entry === 'object') {
        const item = entry as {
          name?: unknown;
          displayName?: unknown;
          supportedGenerationMethods?: unknown;
        };
        if (
          Array.isArray(item.supportedGenerationMethods) &&
          item.supportedGenerationMethods.length > 0 &&
          !item.supportedGenerationMethods.includes('generateContent')
        ) {
          continue;
        }
        const rawName = typeof item.name === 'string' ? item.name.trim() : '';
        const id = rawName.replace(/^models\//i, '').trim();
        if (!id) continue;
        const displayName =
          typeof item.displayName === 'string' && item.displayName.trim()
            ? item.displayName.trim()
            : id;
        entries.push({ id, name: displayName });
      }
    }
    return entries;
  }

  // OpenAI-compatible responses: { data: [{ id }] } (or fallback array / { models })
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { data?: unknown }).data)
      ? ((payload as { data: unknown[] }).data)
      : Array.isArray((payload as { models?: unknown }).models)
        ? ((payload as { models: unknown[] }).models)
        : [];

  for (const entry of list) {
    if (typeof entry === 'string' && entry.trim()) {
      const id = entry.trim();
      entries.push({ id, name: id });
    } else if (entry && typeof entry === 'object') {
      const item = entry as { id?: unknown; name?: unknown };
      const id = typeof item.id === 'string'
        ? item.id.trim()
        : typeof item.name === 'string'
          ? item.name.trim()
          : '';
      if (id) entries.push({ id, name: id });
    }
  }
  return entries;
}

export async function testProvider(
  type: ProviderType,
  baseUrl: string,
  apiKey?: string,
  options?: ProviderRequestOptions,
): Promise<ProviderTestResult> {
  const ssrf = checkProviderUrlSsrf(baseUrl, { allowLocal: options?.allowLocal });
  if (!ssrf.allowed) {
    return {
      success: false,
      errorClass: 'network',
      message: ssrf.reason ?? 'Internal URLs not allowed',
    };
  }

  const { modelsUrl } = resolveProviderEndpoints(type, baseUrl, options?.apiPathMode ?? 'auto');
  if (!modelsUrl) {
    return { success: false, errorClass: 'network', message: 'Invalid URL' };
  }

  const start = performance.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await safeProviderFetch(
      modelsUrl,
      {
        method: 'GET',
        headers: buildProbeHeaders(type, apiKey, options?.extraHeaders),
        signal: controller.signal,
      },
      { allowLocal: options?.allowLocal },
    );

    clearTimeout(timeoutId);
    const latencyMs = Math.round(performance.now() - start);

    if (res.ok) {
      let modelCount: number | undefined;
      try {
        const json = await res.json();
        const ids = extractModelEntries(type, json).map((entry) => entry.id);
        if (ids.length > 0) {
          modelCount = new Set(ids).size;
        }
      } catch {
        // Non-JSON or empty 200 body still counts as reachable
      }
      return modelCount !== undefined
        ? { success: true, latencyMs, modelCount }
        : { success: true, latencyMs };
    }

    if (res.status === 401 || res.status === 403) {
      return { success: false, errorClass: 'auth', message: 'Invalid API key' };
    }

    if (res.status === 404) {
      return { success: false, errorClass: 'notfound', message: 'Invalid endpoint' };
    }

    return {
      success: false,
      errorClass: 'unknown',
      message: res.statusText || `HTTP ${res.status}`,
    };
  } catch (err) {
    clearTimeout(timeoutId);

    if (err instanceof SsrfBlockedError) {
      return { success: false, errorClass: 'network', message: err.message };
    }

    if (err instanceof Error && err.name === 'AbortError') {
      return { success: false, errorClass: 'network', message: 'Request timed out' };
    }

    if (err instanceof TypeError) {
      return { success: false, errorClass: 'network', message: 'Unreachable' };
    }

    return {
      success: false,
      errorClass: 'unknown',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export class RemoteModelsFetchError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'RemoteModelsFetchError';
    this.statusCode = statusCode;
  }
}

export async function fetchRemoteModels(
  type: ProviderType,
  baseUrl: string,
  apiKey?: string,
  options?: ProviderRequestOptions & { existingModelNames?: ReadonlySet<string> },
): Promise<FetchedModelItem[]> {
  const ssrf = checkProviderUrlSsrf(baseUrl, { allowLocal: options?.allowLocal });
  if (!ssrf.allowed) {
    throw new RemoteModelsFetchError(ssrf.reason ?? 'Internal URLs not allowed', 400);
  }

  const { modelsUrl } = resolveProviderEndpoints(type, baseUrl, options?.apiPathMode ?? 'auto');
  if (!modelsUrl) {
    throw new RemoteModelsFetchError('Invalid baseUrl', 400);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await safeProviderFetch(
      modelsUrl,
      {
        method: 'GET',
        headers: buildProbeHeaders(type, apiKey, options?.extraHeaders),
        signal: controller.signal,
      },
      { allowLocal: options?.allowLocal },
    );
    clearTimeout(timeoutId);

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new RemoteModelsFetchError('鉴权失败 (401/403)：API Key 无效或已过期', 502);
      }
      if (res.status === 404) {
        throw new RemoteModelsFetchError('模型列表端点不存在 (404)：请检查 Base URL 或路径模式', 502);
      }
      throw new RemoteModelsFetchError(
        `拉取远端模型失败：HTTP ${res.status} ${res.statusText || ''}`.trim(),
        502,
      );
    }

    const payload: unknown = await res.json();
    const dedupMap = new Map<string, ExtractedModelEntry>();
    for (const entry of extractModelEntries(type, payload)) {
      if (!dedupMap.has(entry.id)) {
        dedupMap.set(entry.id, entry);
      }
    }
    const uniqueEntries = Array.from(dedupMap.values()).sort((a, b) =>
      a.id.localeCompare(b.id),
    );

    const existing = options?.existingModelNames;
    return uniqueEntries.map((entry): FetchedModelItem => {
      const suggestedVision = matchVisionCatalog(entry.id);
      return {
        id: entry.id,
        name: entry.name,
        ...(suggestedVision ? { suggestedVision } : {}),
        ...(existing ? { alreadyAdded: existing.has(entry.id) } : {}),
      };
    });
  } catch (err) {
    clearTimeout(timeoutId);
    if (err instanceof RemoteModelsFetchError) throw err;
    if (err instanceof SsrfBlockedError) {
      throw new RemoteModelsFetchError(err.message, 400);
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new RemoteModelsFetchError('拉取远端模型超时（10s）', 504);
    }
    throw new RemoteModelsFetchError(
      `无法连接模型列表接口：${err instanceof Error ? err.message : String(err)}`,
      502,
    );
  }
}

const TEST_CHAT_TIMEOUT_MS = 15_000;
const TEST_CHAT_MAX_TOKENS = 16;

export async function testModelChat(
  provider: Provider,
  modelName: string,
  options?: { allowLocal?: boolean },
): Promise<ModelTestChatResult> {
  const ssrf = checkProviderUrlSsrf(provider.baseUrl, { allowLocal: options?.allowLocal });
  if (!ssrf.allowed) {
    return {
      success: false,
      latencyMs: 0,
      errorClass: 'network',
      message: ssrf.reason ?? 'Internal URLs not allowed',
    };
  }

  const start = performance.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TEST_CHAT_TIMEOUT_MS);

  try {
    const adapter = getAdapter(provider.type);
    let reply = '';
    for await (const event of adapter.chatCompletionStream(
      [{ role: 'user', content: 'Hi, reply with OK.' }],
      {
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey || undefined,
        model: modelName,
        apiPathMode: provider.apiPathMode,
        extraHeaders: provider.extraHeaders,
      },
      { maxTokens: TEST_CHAT_MAX_TOKENS, signal: controller.signal },
    )) {
      if (event.type === 'content') {
        reply += event.text;
      }
    }
    clearTimeout(timeoutId);
    const latencyMs = Math.round(performance.now() - start);
    if (controller.signal.aborted) {
      return {
        success: false,
        latencyMs,
        errorClass: 'network',
        message: '对话测试超时（15s）',
      };
    }
    const preview = reply.trim().slice(0, 120);
    return {
      success: true,
      latencyMs,
      replyPreview: preview || '(空回复)',
    };
  } catch (err) {
    clearTimeout(timeoutId);
    const latencyMs = Math.round(performance.now() - start);

    if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return {
        success: false,
        latencyMs,
        errorClass: 'network',
        message: '对话测试超时（15s）',
      };
    }

    if (err instanceof ProviderError) {
      if (err.statusCode === 401 || err.statusCode === 403) {
        return { success: false, latencyMs, errorClass: 'auth', message: err.message };
      }
      if (err.statusCode === 404) {
        return { success: false, latencyMs, errorClass: 'notfound', message: err.message };
      }
      if (err.statusCode === 502) {
        return { success: false, latencyMs, errorClass: 'network', message: err.message };
      }
      return { success: false, latencyMs, errorClass: 'unknown', message: err.message };
    }

    return {
      success: false,
      latencyMs,
      errorClass: 'unknown',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
