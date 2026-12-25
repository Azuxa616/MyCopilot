import { PROVIDER_PRESETS, type ProviderPreset } from '@my-copilot/shared'
import Modal from '../common/Modal'
import { ProviderTypeBadge } from '../common/Badge'

export interface PresetPickerModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (preset: ProviderPreset) => void
}

export default function PresetPickerModal({
  open,
  onOpenChange,
  onSelect,
}: PresetPickerModalProps) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="选择服务商预设（11 项主流云端与本地服务）"
      width="820px"
    >
      <div className="flex flex-col gap-4">
        <p className="text-xs text-text-secondary">
          选择任一预设后将自动预填连接参数，所有字段均可自由修改，支持保存前直接测通。
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {PROVIDER_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                onSelect(preset)
                onOpenChange(false)
              }}
              className="group flex flex-col items-start gap-2 p-3.5 text-left rounded-xl border border-border-base bg-bg-primary hover:border-primary-400 hover:bg-bg-elevated transition-colors"
            >
              <div className="w-full flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-7 h-7 rounded-lg shrink-0 flex items-center justify-center text-xs font-semibold ${
                      preset.type === 'ollama'
                        ? 'bg-success/10 text-success-dark'
                        : preset.type === 'anthropic'
                          ? 'bg-warning/15 text-warning-dark'
                          : preset.type === 'gemini'
                            ? 'bg-violet-100 text-violet-700'
                            : 'bg-primary-50 text-primary-600'
                    }`}
                  >
                    {preset.abbr}
                  </span>
                  <span className="text-sm font-medium text-text-primary truncate group-hover:text-primary-600 transition-colors">
                    {preset.label}
                  </span>
                </div>
                <ProviderTypeBadge type={preset.type} />
              </div>

              <span className="w-full text-xs font-mono text-text-tertiary truncate">
                {preset.defaultBaseUrl || '自定义 http(s):// 地址'}
              </span>

              {preset.docHint && (
                <p className="text-xs text-text-secondary leading-relaxed line-clamp-2">
                  {preset.docHint}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
                {!preset.requiresApiKey && (
                  <span className="px-2 py-0.5 text-[11px] font-medium rounded-full border border-success-light bg-success/10 text-success-dark">
                    免强制 Key
                  </span>
                )}
                {preset.badgeHint && (
                  <span className="px-2 py-0.5 text-[11px] font-medium rounded-full border border-warning-light bg-warning/10 text-warning-dark">
                    {preset.badgeHint}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  )
}
