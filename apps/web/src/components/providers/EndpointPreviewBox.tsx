import {
  resolveProviderEndpoints,
  type ApiPathMode,
  type ProviderType,
  type UrlResolutionRule,
} from '@my-copilot/shared'

export interface EndpointPreviewBoxProps {
  type: ProviderType
  baseUrl: string
  apiPathMode: ApiPathMode
}

const RULE_LABELS: Record<UrlResolutionRule, string> = {
  empty: '输入 Base URL 后实时预览最终请求地址',
  'ollama-standard': 'Ollama 原生协议端点（自动拼接 /api/chat 与 /api/tags）',
  'openai-exact': '精确路径模式：对话直连输入地址，模型列表拼接 /models',
  'openai-exact-chat-suffix': '精确路径模式：直连完整对话端点，模型列表替换尾缀为 /models',
  'openai-auto-chat-suffix': '已识别完整 /chat/completions 地址，模型列表自动推导 /models',
  'openai-auto-version-suffix': '已识别版本路径尾缀，直接拼接端点（免重复 /v1）',
  'openai-auto-append-v1': '未含版本路径，自动补全 /v1 标准前缀',
  'anthropic-exact': 'Anthropic 精确路径模式：Messages 直连输入地址，模型列表拼接 /models',
  'anthropic-exact-messages-suffix': 'Anthropic 精确路径模式：直连 /messages，模型列表推导 /models',
  'anthropic-auto-messages-suffix': '已识别完整 /messages 地址，模型列表自动推导 /models',
  'anthropic-auto-version-suffix': 'Anthropic 原生协议：已识别版本路径，直接拼接 /messages 与 /models',
  'anthropic-auto-append-v1': 'Anthropic 原生协议：自动补全 /v1/messages 与 /v1/models',
  'gemini-exact': 'Gemini 精确路径模式：直连输入地址（支持 {model} 占位符）',
  'gemini-auto-version-suffix': 'Gemini 原生协议：已识别版本路径，自动拼接 generateContent 与 /models',
  'gemini-auto-append-v1beta': 'Gemini 原生协议：自动补全 /v1beta 前缀与 streamGenerateContent?alt=sse',
}

export default function EndpointPreviewBox({
  type,
  baseUrl,
  apiPathMode,
}: EndpointPreviewBoxProps) {
  const resolved = resolveProviderEndpoints(type, baseUrl, apiPathMode)

  return (
    <div
      data-testid="endpoint-preview-box"
      className="rounded-lg border border-border-base bg-bg-tertiary px-3.5 py-2.5 flex flex-col gap-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-text-secondary">
          实时最终请求地址预览（保存前自动校验路径）
        </span>
        <span className="text-text-tertiary">{RULE_LABELS[resolved.rule]}</span>
      </div>

      {resolved.rule === 'empty' ? (
        <div className="text-xs font-mono text-text-tertiary py-0.5">
          请填写以 http:// 或 https:// 开头的接口根地址
        </div>
      ) : (
        <div className="flex flex-col gap-1 text-xs font-mono">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-bg-elevated border border-border-base text-text-secondary shrink-0">
              POST
            </span>
            <span className="text-text-tertiary w-12 shrink-0">Chat</span>
            <span className="truncate" title={resolved.chatUrl} data-testid="preview-chat-url">
              <span className="text-text-secondary">{resolved.chatPrefix}</span>
              {resolved.chatSuffix && (
                <span className="text-primary-600 font-semibold">{resolved.chatSuffix}</span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-bg-elevated border border-border-base text-text-secondary shrink-0">
              GET
            </span>
            <span className="text-text-tertiary w-12 shrink-0">Models</span>
            <span className="truncate" title={resolved.modelsUrl} data-testid="preview-models-url">
              <span className="text-text-secondary">{resolved.modelsPrefix}</span>
              {resolved.modelsSuffix && (
                <span className="text-primary-600 font-semibold">{resolved.modelsSuffix}</span>
              )}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
