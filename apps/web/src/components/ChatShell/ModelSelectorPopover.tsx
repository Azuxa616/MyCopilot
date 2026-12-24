// ModelSelectorPopover - 聊天页顶部可搜索、按已启用 Provider 分组的模型选择器

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { AlertTriangle, Check, ChevronDown, Search, Star } from 'lucide-react'
import type { Model, Provider } from '@my-copilot/shared'
import { describeVisionCapability } from '../../utils/capability'
import { ProviderTypeBadge } from '../common/Badge'

export interface ModelSelectorPopoverProps {
  models: Model[]
  providersMap: Record<string, Provider>
  selectedModelId: string | null | undefined
  defaultModelId: string | null
  loading?: boolean
  canManageProviders?: boolean
  onSelect: (modelId: string) => void
  onOpenSettings: () => void
}

interface ModelGroup {
  providerId: string
  providerName: string
  providerType?: Provider['type']
  models: Model[]
}

export default function ModelSelectorPopover({
  models,
  providersMap,
  selectedModelId,
  defaultModelId,
  loading = false,
  canManageProviders = true,
  onSelect,
  onOpenSettings,
}: ModelSelectorPopoverProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const optionRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  // 级联过滤兜底：若已拉取到 providersMap，确保只展示 enabled Provider 下的 enabled Model
  const availableModels = useMemo(() => {
    const hasProvidersMeta = Object.keys(providersMap).length > 0
    return models.filter((model) => {
      if (!model.enabled) return false
      if (!hasProvidersMeta) return true
      const provider = providersMap[model.providerId]
      return provider ? provider.enabled : true
    })
  }, [models, providersMap])

  const selectedModel = useMemo(
    () => availableModels.find((m) => m.id === selectedModelId),
    [availableModels, selectedModelId],
  )
  const selectedProvider = selectedModel ? providersMap[selectedModel.providerId] : undefined

  const filteredGroups = useMemo<ModelGroup[]>(() => {
    const keyword = query.trim().toLowerCase()
    const grouped = new Map<string, ModelGroup>()

    for (const model of availableModels) {
      const provider = providersMap[model.providerId]
      const providerName = provider?.name ?? '模型服务'
      if (keyword) {
        const hit =
          model.name.toLowerCase().includes(keyword) ||
          (model.displayName ?? '').toLowerCase().includes(keyword) ||
          providerName.toLowerCase().includes(keyword)
        if (!hit) continue
      }

      let group = grouped.get(model.providerId)
      if (!group) {
        group = {
          providerId: model.providerId,
          providerName,
          providerType: provider?.type,
          models: [],
        }
        grouped.set(model.providerId, group)
      }
      group.models.push(model)
    }

    return Array.from(grouped.values())
  }, [availableModels, providersMap, query])

  const flatFilteredModels = useMemo(
    () => filteredGroups.flatMap((group) => group.models),
    [filteredGroups],
  )

  const clampedActiveIndex =
    flatFilteredModels.length === 0
      ? 0
      : Math.min(activeIndex, flatFilteredModels.length - 1)

  const activeModel = flatFilteredModels[clampedActiveIndex]
  const activeOptionId = activeModel ? `model-option-${activeModel.id}` : undefined

  useEffect(() => {
    if (!open || !activeModel) return
    const el = optionRefs.current[activeModel.id]
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [open, activeModel])

  useEffect(() => {
    if (!open) return
    searchInputRef.current?.focus()

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleGlobalEsc = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleGlobalEsc)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleGlobalEsc)
    }
  }, [open])

  const handleOpenToggle = () => {
    setOpen((prev) => {
      const next = !prev
      if (next) {
        setQuery('')
        const selectedIdx = availableModels.findIndex((m) => m.id === selectedModelId)
        setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0)
      }
      return next
    })
  }

  const handleChoose = (modelId: string) => {
    onSelect(modelId)
    setOpen(false)
    triggerRef.current?.focus()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (flatFilteredModels.length === 0) return
      setActiveIndex((prev) => (prev + 1) % flatFilteredModels.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (flatFilteredModels.length === 0) return
      setActiveIndex((prev) => (prev - 1 + flatFilteredModels.length) % flatFilteredModels.length)
    } else if (event.key === 'Enter') {
      const activeModel = flatFilteredModels[clampedActiveIndex]
      if (activeModel) {
        event.preventDefault()
        handleChoose(activeModel.id)
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
  }

  if (loading) {
    return <span className="text-sm text-text-tertiary">加载中...</span>
  }

  const isEmpty = availableModels.length === 0
  const selectedVision = selectedModel
    ? describeVisionCapability(selectedModel.capabilities).vision === 'yes'
    : false
  const selectedIsDefault = Boolean(selectedModel && selectedModel.id === defaultModelId)

  return (
    <div ref={containerRef} className="relative" onKeyDown={handleKeyDown}>
      {/* Trigger */}
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid="model-selector-trigger"
        onClick={handleOpenToggle}
        className={`inline-flex items-center gap-2 max-w-[360px] px-3 py-1.5 text-sm rounded-lg border transition-colors ${
          isEmpty
            ? 'border-warning-light bg-warning/10 text-warning-dark hover:bg-warning/15'
            : open
              ? 'border-primary-400 bg-bg-elevated text-text-primary ring-2 ring-primary-100'
              : 'border-border-base bg-bg-primary text-text-primary hover:border-primary-400 hover:bg-bg-elevated'
        }`}
      >
        {isEmpty ? (
          <>
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="truncate font-medium">暂无可用模型 — 点击前往配置</span>
          </>
        ) : selectedModel ? (
          <>
            <span className="truncate">
              {selectedProvider && (
                <span className="text-text-secondary">{selectedProvider.name} / </span>
              )}
              <span className="font-medium text-text-primary">
                {selectedModel.displayName || selectedModel.name}
              </span>
            </span>
            {selectedVision && (
              <span className="px-1.5 py-0.5 text-[11px] rounded-full border border-primary-200 bg-primary-50 text-primary-600 shrink-0">
                视觉
              </span>
            )}
            {selectedIsDefault && (
              <span
                title="全局默认模型"
                className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-warning/15 text-warning-dark shrink-0"
              >
                <Star className="w-3 h-3 fill-current" />
              </span>
            )}
          </>
        ) : (
          <span className="text-text-secondary truncate">请选择模型</span>
        )}
        <ChevronDown className="w-4 h-4 text-text-tertiary shrink-0 ml-0.5" />
      </button>

      {/* Popover */}
      {open && (
        <div
          role="dialog"
          aria-label="选择对话模型"
          data-testid="model-selector-popover"
          className="absolute left-0 mt-1.5 z-40 w-[390px] max-w-[92vw] rounded-xl border border-border-base bg-bg-elevated shadow-lg overflow-hidden flex flex-col"
        >
          {isEmpty ? (
            <div className="p-5 flex flex-col items-center gap-3 text-center">
              <AlertTriangle className="w-6 h-6 text-warning-dark" />
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium text-text-primary">暂无可用模型</p>
                <p className="text-xs text-text-secondary">
                  当前没有已启用的服务商与模型，请前往模型服务工作台添加或启用。
                </p>
              </div>
              {canManageProviders && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    onOpenSettings()
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-primary-500 text-text-inverse hover:bg-primary-600 transition-colors"
                >
                  前往配置模型服务
                </button>
              )}
            </div>
          ) : (
            <>
              {/* 顶部搜索框 */}
              <div className="p-2.5 border-b border-border-light bg-bg-primary">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-text-tertiary absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value)
                      setActiveIndex(0)
                    }}
                    placeholder="搜索模型名称、ID 或服务商..."
                    aria-label="搜索模型"
                    aria-activedescendant={activeOptionId}
                    className="w-full pl-8 pr-3 py-1.5 text-xs text-text-primary bg-bg-elevated border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
              </div>

              {/* 分组模型列表 */}
              <div
                role="listbox"
                aria-label="可用模型列表"
                aria-activedescendant={activeOptionId}
                className="max-h-[320px] overflow-y-auto p-1.5 flex flex-col gap-1"
              >
                {filteredGroups.length === 0 ? (
                  <div className="py-8 text-center text-xs text-text-tertiary">
                    未找到匹配的模型
                  </div>
                ) : (
                  filteredGroups.map((group) => (
                    <div key={group.providerId} className="flex flex-col gap-0.5">
                      <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-medium text-text-tertiary">
                        <span className="truncate">{group.providerName}</span>
                        {group.providerType && <ProviderTypeBadge type={group.providerType} />}
                      </div>
                      {group.models.map((model) => {
                        const flatIdx = flatFilteredModels.indexOf(model)
                        const isSelected = model.id === selectedModelId
                        const isActive = flatIdx === clampedActiveIndex
                        const isVision = describeVisionCapability(model.capabilities).vision === 'yes'
                        const isDefault = model.id === defaultModelId
                        return (
                          <button
                            key={model.id}
                            id={`model-option-${model.id}`}
                            ref={(el) => {
                              optionRefs.current[model.id] = el
                            }}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onMouseEnter={() => setActiveIndex(flatIdx)}
                            onClick={() => handleChoose(model.id)}
                            className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition-colors ${
                              isSelected
                                ? 'bg-primary-50 text-text-primary'
                                : isActive
                                  ? 'bg-bg-hover/70 text-text-primary'
                                  : 'hover:bg-bg-hover/50 text-text-primary'
                            }`}
                          >
                            <div className="flex flex-col min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-medium text-text-primary truncate">
                                  {model.displayName || model.name}
                                </span>
                                {isVision && (
                                  <span className="px-1.5 py-0.5 text-[10px] rounded-full border border-primary-200 bg-primary-50 text-primary-600">
                                    视觉
                                  </span>
                                )}
                                {isDefault && (
                                  <span className="px-1.5 py-0.5 text-[10px] rounded-full border border-warning-light bg-warning/10 text-warning-dark">
                                    默认
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] font-mono text-text-tertiary truncate">
                                {model.name}
                              </span>
                            </div>
                            {isSelected && (
                              <Check className="w-4 h-4 text-primary-600 shrink-0" />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  ))
                )}
              </div>

              {/* 底部状态栏与直达配置入口 */}
              <div className="px-3 py-2 border-t border-border-light bg-bg-secondary flex items-center justify-between gap-2 text-xs">
                <span className="text-text-tertiary">
                  {availableModels.length} 个可用模型（已过滤停用项）
                </span>
                {canManageProviders && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false)
                      onOpenSettings()
                    }}
                    className="text-primary-600 hover:text-primary-700 font-medium transition-colors"
                  >
                    管理模型与服务商 →
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
