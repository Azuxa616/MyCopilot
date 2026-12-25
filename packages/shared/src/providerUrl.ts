import type { ApiPathMode, ProviderType } from './provider.js';

export type UrlResolutionRule =
  | 'empty'
  | 'ollama-standard'
  | 'openai-exact'
  | 'openai-exact-chat-suffix'
  | 'openai-auto-chat-suffix'
  | 'openai-auto-version-suffix'
  | 'openai-auto-append-v1'
  | 'anthropic-exact'
  | 'anthropic-exact-messages-suffix'
  | 'anthropic-auto-messages-suffix'
  | 'anthropic-auto-version-suffix'
  | 'anthropic-auto-append-v1'
  | 'gemini-exact'
  | 'gemini-auto-version-suffix'
  | 'gemini-auto-append-v1beta';

export interface ResolvedProviderEndpoints {
  normalizedBaseUrl: string;
  chatUrl: string;
  modelsUrl: string;
  showUrl?: string;
  chatPrefix: string;
  chatSuffix: string;
  modelsPrefix: string;
  modelsSuffix: string;
  rule: UrlResolutionRule;
}

const CHAT_COMPLETIONS_SUFFIX = '/chat/completions';
const ANTHROPIC_MESSAGES_SUFFIX = '/messages';
const GEMINI_STREAM_PREVIEW_SUFFIX = '/models/{model}:streamGenerateContent?alt=sse';

/**
 * 识别路径尾部是否已包含版本化 API 前缀（如 /v1、/v3、/v4、/v1beta、/v1beta/openai、/compatible-mode/v1）。
 * 仅对 URL pathname 匹配，避免把域名中的 v1（如 https://v1.example.com）误判为版本路径。
 */
const VERSIONED_PATH_PATTERNS: readonly RegExp[] = [
  /\/v\d+[a-z0-9_-]*$/i,
  /\/v\d+[a-z0-9_-]*\/openai$/i,
  /\/compatible-mode\/v\d+[a-z0-9_-]*$/i,
];

function extractPathname(normalizedUrl: string): string {
  try {
    return new URL(normalizedUrl).pathname.replace(/\/+$/, '');
  } catch {
    // 兼容输入过程中的不完整 URL（如尚未输入协议头或端口）
    const withoutScheme = normalizedUrl.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
    const slashIndex = withoutScheme.indexOf('/');
    if (slashIndex === -1) return '';
    return withoutScheme.slice(slashIndex).split(/[?#]/)[0]!.replace(/\/+$/, '');
  }
}

function hasVersionedPathSuffix(normalizedUrl: string): boolean {
  const pathname = extractPathname(normalizedUrl);
  if (!pathname) return false;
  return VERSIONED_PATH_PATTERNS.some((pattern) => pattern.test(pathname));
}

/**
 * 前后端共用的 Provider 最终端点解析器。
 * 彻底消除 /v1/v1、/v4/v1 等双重路径拼接分裂。
 */
export function resolveProviderEndpoints(
  type: ProviderType,
  baseUrl: string,
  apiPathMode: ApiPathMode = 'auto',
): ResolvedProviderEndpoints {
  const normalized = baseUrl.trim().replace(/\/+$/, '');

  if (!normalized) {
    return {
      normalizedBaseUrl: '',
      chatUrl: '',
      modelsUrl: '',
      chatPrefix: '',
      chatSuffix: '',
      modelsPrefix: '',
      modelsSuffix: '',
      rule: 'empty',
    };
  }

  if (type === 'ollama') {
    return {
      normalizedBaseUrl: normalized,
      chatUrl: `${normalized}/api/chat`,
      modelsUrl: `${normalized}/api/tags`,
      showUrl: `${normalized}/api/show`,
      chatPrefix: normalized,
      chatSuffix: '/api/chat',
      modelsPrefix: normalized,
      modelsSuffix: '/api/tags',
      rule: 'ollama-standard',
    };
  }

  if (type === 'anthropic') {
    if (apiPathMode === 'exact') {
      if (normalized.endsWith(ANTHROPIC_MESSAGES_SUFFIX)) {
        const base = normalized.slice(0, -ANTHROPIC_MESSAGES_SUFFIX.length);
        return {
          normalizedBaseUrl: normalized,
          chatUrl: normalized,
          modelsUrl: `${base}/models`,
          chatPrefix: normalized,
          chatSuffix: '',
          modelsPrefix: base,
          modelsSuffix: '/models',
          rule: 'anthropic-exact-messages-suffix',
        };
      }

      return {
        normalizedBaseUrl: normalized,
        chatUrl: normalized,
        modelsUrl: `${normalized}/models`,
        chatPrefix: normalized,
        chatSuffix: '',
        modelsPrefix: normalized,
        modelsSuffix: '/models',
        rule: 'anthropic-exact',
      };
    }

    if (normalized.endsWith(ANTHROPIC_MESSAGES_SUFFIX)) {
      const base = normalized.slice(0, -ANTHROPIC_MESSAGES_SUFFIX.length);
      return {
        normalizedBaseUrl: normalized,
        chatUrl: normalized,
        modelsUrl: `${base}/models`,
        chatPrefix: base,
        chatSuffix: ANTHROPIC_MESSAGES_SUFFIX,
        modelsPrefix: base,
        modelsSuffix: '/models',
        rule: 'anthropic-auto-messages-suffix',
      };
    }

    if (hasVersionedPathSuffix(normalized)) {
      return {
        normalizedBaseUrl: normalized,
        chatUrl: `${normalized}${ANTHROPIC_MESSAGES_SUFFIX}`,
        modelsUrl: `${normalized}/models`,
        chatPrefix: normalized,
        chatSuffix: ANTHROPIC_MESSAGES_SUFFIX,
        modelsPrefix: normalized,
        modelsSuffix: '/models',
        rule: 'anthropic-auto-version-suffix',
      };
    }

    return {
      normalizedBaseUrl: normalized,
      chatUrl: `${normalized}/v1${ANTHROPIC_MESSAGES_SUFFIX}`,
      modelsUrl: `${normalized}/v1/models`,
      chatPrefix: normalized,
      chatSuffix: `/v1${ANTHROPIC_MESSAGES_SUFFIX}`,
      modelsPrefix: normalized,
      modelsSuffix: '/v1/models',
      rule: 'anthropic-auto-append-v1',
    };
  }

  if (type === 'gemini') {
    if (apiPathMode === 'exact') {
      const strippedActionBase = normalized.replace(
        /\/models\/[^/?#]+:(?:stream)?generateContent(?:\?.*)?$/i,
        '',
      );
      const modelsUrl = strippedActionBase.endsWith('/models')
        ? strippedActionBase
        : `${strippedActionBase}/models`;
      const modelsPrefix = strippedActionBase.endsWith('/models')
        ? strippedActionBase
        : strippedActionBase;
      const modelsSuffix = strippedActionBase.endsWith('/models') ? '' : '/models';
      return {
        normalizedBaseUrl: normalized,
        chatUrl: normalized,
        modelsUrl,
        chatPrefix: normalized,
        chatSuffix: '',
        modelsPrefix,
        modelsSuffix,
        rule: 'gemini-exact',
      };
    }

    if (hasVersionedPathSuffix(normalized)) {
      return {
        normalizedBaseUrl: normalized,
        chatUrl: `${normalized}${GEMINI_STREAM_PREVIEW_SUFFIX}`,
        modelsUrl: `${normalized}/models`,
        chatPrefix: normalized,
        chatSuffix: GEMINI_STREAM_PREVIEW_SUFFIX,
        modelsPrefix: normalized,
        modelsSuffix: '/models',
        rule: 'gemini-auto-version-suffix',
      };
    }

    return {
      normalizedBaseUrl: normalized,
      chatUrl: `${normalized}/v1beta${GEMINI_STREAM_PREVIEW_SUFFIX}`,
      modelsUrl: `${normalized}/v1beta/models`,
      chatPrefix: normalized,
      chatSuffix: `/v1beta${GEMINI_STREAM_PREVIEW_SUFFIX}`,
      modelsPrefix: normalized,
      modelsSuffix: '/v1beta/models',
      rule: 'gemini-auto-append-v1beta',
    };
  }

  if (apiPathMode === 'exact') {
    if (normalized.endsWith(CHAT_COMPLETIONS_SUFFIX)) {
      const base = normalized.slice(0, -CHAT_COMPLETIONS_SUFFIX.length);
      return {
        normalizedBaseUrl: normalized,
        chatUrl: normalized,
        modelsUrl: `${base}/models`,
        chatPrefix: normalized,
        chatSuffix: '',
        modelsPrefix: base,
        modelsSuffix: '/models',
        rule: 'openai-exact-chat-suffix',
      };
    }

    return {
      normalizedBaseUrl: normalized,
      chatUrl: normalized,
      modelsUrl: `${normalized}/models`,
      chatPrefix: normalized,
      chatSuffix: '',
      modelsPrefix: normalized,
      modelsSuffix: '/models',
      rule: 'openai-exact',
    };
  }

  // type === 'openai' && apiPathMode === 'auto'
  if (normalized.endsWith(CHAT_COMPLETIONS_SUFFIX)) {
    const base = normalized.slice(0, -CHAT_COMPLETIONS_SUFFIX.length);
    return {
      normalizedBaseUrl: normalized,
      chatUrl: normalized,
      modelsUrl: `${base}/models`,
      chatPrefix: base,
      chatSuffix: CHAT_COMPLETIONS_SUFFIX,
      modelsPrefix: base,
      modelsSuffix: '/models',
      rule: 'openai-auto-chat-suffix',
    };
  }

  if (hasVersionedPathSuffix(normalized)) {
    return {
      normalizedBaseUrl: normalized,
      chatUrl: `${normalized}${CHAT_COMPLETIONS_SUFFIX}`,
      modelsUrl: `${normalized}/models`,
      chatPrefix: normalized,
      chatSuffix: CHAT_COMPLETIONS_SUFFIX,
      modelsPrefix: normalized,
      modelsSuffix: '/models',
      rule: 'openai-auto-version-suffix',
    };
  }

  return {
    normalizedBaseUrl: normalized,
    chatUrl: `${normalized}/v1${CHAT_COMPLETIONS_SUFFIX}`,
    modelsUrl: `${normalized}/v1/models`,
    chatPrefix: normalized,
    chatSuffix: `/v1${CHAT_COMPLETIONS_SUFFIX}`,
    modelsPrefix: normalized,
    modelsSuffix: '/v1/models',
    rule: 'openai-auto-append-v1',
  };
}

function ensureSseAltQuery(url: string): string {
  const hashIdx = url.indexOf('#');
  const baseAndQuery = hashIdx === -1 ? url : url.slice(0, hashIdx);
  const hash = hashIdx === -1 ? '' : url.slice(hashIdx);
  if (/[?&]alt=sse(?:&|$)/i.test(baseAndQuery)) {
    return url;
  }
  const separator = baseAndQuery.includes('?') ? '&' : '?';
  return `${baseAndQuery}${separator}alt=sse${hash}`;
}

/**
 * 解析 Google Gemini 原生模型调用 URL（支持 generateContent 非流式与 streamGenerateContent?alt=sse 流式）。
 * 自动剥离模型名可能携带的 `models/` 前缀，避免出现 `/models/models/...`。
 */
export function resolveGeminiModelUrl(
  baseUrl: string,
  model: string,
  options?: { stream?: boolean; apiPathMode?: ApiPathMode },
): string {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  if (!normalized) return '';

  const stream = options?.stream ?? true;
  const apiPathMode = options?.apiPathMode ?? 'auto';
  const cleanModel = model.trim().replace(/^models\//i, '');
  const encodedModel = encodeURIComponent(cleanModel);

  if (apiPathMode === 'exact') {
    let resolved = normalized.replace(/\{model\}/g, encodedModel);
    if (stream) {
      if (/:generateContent(?=$|\?|#)/i.test(resolved)) {
        resolved = resolved.replace(/:generateContent(?=$|\?|#)/i, ':streamGenerateContent');
        return ensureSseAltQuery(resolved);
      }
      if (/:streamGenerateContent(?=$|\?|#)/i.test(resolved)) {
        return ensureSseAltQuery(resolved);
      }
    }
    return resolved;
  }

  const versionBase = hasVersionedPathSuffix(normalized) ? normalized : `${normalized}/v1beta`;
  const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  return `${versionBase}/models/${encodedModel}:${action}`;
}
