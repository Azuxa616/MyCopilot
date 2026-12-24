import type { ApiPathMode, ProviderType } from './provider.js';

export type UrlResolutionRule =
  | 'empty'
  | 'ollama-standard'
  | 'openai-exact'
  | 'openai-exact-chat-suffix'
  | 'openai-auto-chat-suffix'
  | 'openai-auto-version-suffix'
  | 'openai-auto-append-v1';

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
