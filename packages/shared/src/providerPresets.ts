import type { ApiPathMode, ProviderType } from './provider.js';

export interface ProviderPreset {
  id: string;
  label: string;
  abbr: string;
  type: ProviderType;
  defaultBaseUrl: string;
  defaultApiPathMode: ApiPathMode;
  requiresApiKey: boolean;
  recommendedModels: readonly string[];
  docHint?: string;
  badgeHint?: string;
}

/**
 * 内置 11 项主流云端与本地服务商预设清单。
 * 仅在创建草稿时自动预填连接参数，创建后绝不锁死任何字段修改。
 */
export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    abbr: 'OA',
    type: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultApiPathMode: 'auto',
    requiresApiKey: true,
    recommendedModels: ['gpt-4o', 'gpt-4.1', 'o3-mini'],
    docHint: '官方 GPT-4.1 / GPT-4o / o3 系列',
  },
  {
    id: 'gemini',
    label: 'Google Gemini (兼容)',
    abbr: 'GM',
    type: 'openai',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultApiPathMode: 'auto',
    requiresApiKey: true,
    recommendedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    docHint: 'Wave 1 走官方 OpenAI 兼容端点，自动免拼 /v1',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek 深度求索',
    abbr: 'DS',
    type: 'openai',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultApiPathMode: 'auto',
    requiresApiKey: true,
    recommendedModels: ['deepseek-chat', 'deepseek-reasoner'],
    docHint: 'deepseek-chat (V3) 与 deepseek-reasoner (R1)',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    abbr: 'OR',
    type: 'openai',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultApiPathMode: 'auto',
    requiresApiKey: true,
    recommendedModels: ['anthropic/claude-sonnet-4', 'openai/gpt-4o', 'google/gemini-2.5-pro'],
    docHint: '聚合 Claude / Gemini / Llama 等多厂商路由',
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow 硅基流动',
    abbr: 'SF',
    type: 'openai',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    defaultApiPathMode: 'auto',
    requiresApiKey: true,
    recommendedModels: ['Qwen/Qwen2.5-72B-Instruct', 'deepseek-ai/DeepSeek-V3'],
    docHint: '国内高速开源模型托管（Qwen / DeepSeek）',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM (BigModel)',
    abbr: 'GL',
    type: 'openai',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultApiPathMode: 'auto',
    requiresApiKey: true,
    recommendedModels: ['glm-4-plus', 'glm-4v-plus', 'glm-4-flash'],
    docHint: '自动识别 /api/paas/v4 路径，不再误拼 /v1',
  },
  {
    id: 'qwen',
    label: '通义千问 DashScope',
    abbr: 'QW',
    type: 'openai',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultApiPathMode: 'auto',
    requiresApiKey: true,
    recommendedModels: ['qwen-max', 'qwen-plus', 'qwen-vl-max'],
    docHint: '阿里云百炼 compatible-mode/v1 兼容端点',
  },
  {
    id: 'ollama',
    label: 'Ollama (本地)',
    abbr: 'OL',
    type: 'ollama',
    defaultBaseUrl: 'http://localhost:11434',
    defaultApiPathMode: 'auto',
    requiresApiKey: false,
    recommendedModels: ['llama3.2', 'qwen2.5:14b', 'llava'],
    docHint: '免 API Key · 本地回环默认放行 · /api/tags 拉取',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (本地)',
    abbr: 'LM',
    type: 'openai',
    defaultBaseUrl: 'http://localhost:1234/v1',
    defaultApiPathMode: 'auto',
    requiresApiKey: false,
    recommendedModels: ['local-model'],
    docHint: '免 API Key · 本地 OpenAI 兼容服务 (:1234)',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (兼容网关 / Wave 2)',
    abbr: 'AN',
    type: 'openai',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultApiPathMode: 'auto',
    requiresApiKey: true,
    recommendedModels: ['anthropic/claude-sonnet-4', 'anthropic/claude-3.7-sonnet'],
    docHint: 'Wave 1 可经 OpenAI 兼容网关接入；原生 Messages API 在 Wave 2 支持',
    badgeHint: 'Wave 2 原生预告',
  },
  {
    id: 'custom-openai',
    label: '自定义 OpenAI 兼容',
    abbr: 'CU',
    type: 'openai',
    defaultBaseUrl: '',
    defaultApiPathMode: 'auto',
    requiresApiKey: false,
    recommendedModels: [],
    docHint: 'vLLM / LiteLLM / OneAPI / 企业自建免鉴权或自定义头网关',
  },
] as const;

export function getProviderPreset(presetId?: string): ProviderPreset | undefined {
  if (!presetId) return undefined;
  return PROVIDER_PRESETS.find((preset) => preset.id === presetId);
}
