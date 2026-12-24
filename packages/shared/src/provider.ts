import type { CapabilityState, ModelCapabilities } from './capability.js';

export type ProviderType = 'openai' | 'ollama' | 'anthropic' | 'gemini';

export const PROVIDER_TYPES: readonly ProviderType[] = [
  'openai',
  'ollama',
  'anthropic',
  'gemini',
] as const;

export function isProviderType(value: unknown): value is ProviderType {
  return value === 'openai' || value === 'ollama' || value === 'anthropic' || value === 'gemini';
}

/** Base URL 路径拼接策略：auto 自动识别版本尾缀并免重拼 /v1；exact 按用户输入地址直连。 */
export type ApiPathMode = 'auto' | 'exact';

/** 全局默认模型持久化于 config 表的键名。 */
export const DEFAULT_MODEL_CONFIG_KEY = 'default_model_id';

export interface Provider {
  id: string;
  name: string;
  type: ProviderType;
  baseUrl: string;
  apiKey: string;
  enabled: boolean;
  presetId?: string;
  apiPathMode: ApiPathMode;
  extraHeaders?: Record<string, string>;
  createdAt: number;
  updatedAt: number;
}

export interface Model {
  id: string;
  providerId: string;
  name: string;
  displayName?: string;
  enabled: boolean;
  /** 三态能力标记（图片输入等）。缺省 = 全 unknown（存量数据零迁移）。 */
  capabilities?: ModelCapabilities;
  sortOrder?: number;
  contextWindow?: number;
  maxOutputTokens?: number;
  createdAt: number;
  updatedAt: number;
}

export interface ProviderTestResult {
  success: boolean;
  errorClass?: 'network' | 'auth' | 'notfound' | 'unknown';
  message?: string;
  latencyMs?: number;
  modelCount?: number;
}

export interface CreateProviderParams {
  name: string;
  type: ProviderType;
  baseUrl: string;
  apiKey?: string;
  enabled?: boolean;
  presetId?: string;
  apiPathMode?: ApiPathMode;
  extraHeaders?: Record<string, string>;
}

export interface UpdateProviderParams {
  name?: string;
  type?: ProviderType;
  baseUrl?: string;
  apiKey?: string;
  /** true 时显式清空已保存的 apiKey（空串或脱敏值默认保留库中原值）。 */
  clearApiKey?: boolean;
  enabled?: boolean;
  presetId?: string;
  apiPathMode?: ApiPathMode;
  extraHeaders?: Record<string, string>;
}

export interface TestDraftProviderParams {
  type: ProviderType;
  baseUrl: string;
  apiKey?: string;
  clearApiKey?: boolean;
  apiPathMode?: ApiPathMode;
  extraHeaders?: Record<string, string>;
  /** 编辑已保存 Provider 时传入，服务端对未改动的脱敏凭证自动复用库内原值。 */
  providerId?: string;
}

export interface FetchModelsDraftParams {
  type: ProviderType;
  baseUrl: string;
  apiKey?: string;
  clearApiKey?: boolean;
  apiPathMode?: ApiPathMode;
  extraHeaders?: Record<string, string>;
  providerId?: string;
}

export interface FetchedModelItem {
  id: string;
  name: string;
  suggestedVision?: CapabilityState;
  alreadyAdded?: boolean;
}

export interface CreateModelParams {
  providerId: string;
  name: string;
  displayName?: string;
  enabled?: boolean;
  sortOrder?: number;
  contextWindow?: number;
  maxOutputTokens?: number;
}

export interface UpdateModelParams {
  name?: string;
  displayName?: string | null;
  enabled?: boolean;
  sortOrder?: number;
  contextWindow?: number | null;
  maxOutputTokens?: number | null;
}

export interface BatchCreateModelsParams {
  models: Array<Omit<CreateModelParams, 'providerId'>>;
}

export interface BatchCreateModelsResult {
  created: Model[];
  skipped: string[];
}

export interface ModelTestChatResult {
  success: boolean;
  latencyMs: number;
  replyPreview?: string;
  errorClass?: 'network' | 'auth' | 'notfound' | 'unknown';
  message?: string;
}

export interface DefaultModelSetting {
  modelId: string | null;
}

/** Provider 配置导入/导出 JSON 格式版本号。 */
export const PROVIDER_CONFIG_EXPORT_VERSION = 1 as const;

export interface ExportedModelConfig {
  name: string;
  displayName?: string;
  enabled: boolean;
  sortOrder?: number;
  contextWindow?: number;
  maxOutputTokens?: number;
  capabilities?: ModelCapabilities;
}

export interface ExportedProviderConfig {
  name: string;
  type: ProviderType;
  baseUrl: string;
  /** 默认脱敏（不含明文 API Key）；仅 includeSecrets=true 时导出明文密钥。 */
  apiKey?: string;
  enabled: boolean;
  presetId?: string;
  apiPathMode: ApiPathMode;
  extraHeaders?: Record<string, string>;
  models: ExportedModelConfig[];
}

export interface ProviderConfigExportPayload {
  version: typeof PROVIDER_CONFIG_EXPORT_VERSION;
  exportedAt: number;
  /** true 表示导出包含明文 API Key 与敏感请求头；false 表示已脱敏。 */
  includeSecrets: boolean;
  providers: ExportedProviderConfig[];
}

export interface ImportProviderConfigError {
  providerIndex: number;
  providerName?: string;
  field?: string;
  message: string;
}

export interface ImportProviderConfigResult {
  importedProviders: number;
  skippedProviders: number;
  importedModels: number;
  skippedModels: number;
  errors: ImportProviderConfigError[];
}
