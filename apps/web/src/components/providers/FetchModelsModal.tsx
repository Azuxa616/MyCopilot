import { useMemo, useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import type { FetchedModelItem } from '@my-copilot/shared'
import Modal from '../common/Modal'

export interface FetchModelsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  providerName: string
  modelsUrl: string
  loading: boolean
  error: string | null
  items: FetchedModelItem[]
  importing: boolean
  onRetry: () => void
  onConfirmImport: (selected: FetchedModelItem[]) => void | Promise<void>
}

export default function FetchModelsModal({
  open,
  onOpenChange,
  providerName,
  modelsUrl,
  loading,
  error,
  items,
  importing,
  onRetry,
  onConfirmImport,
}: FetchModelsModalProps) {
  const [query, setQuery] = useState('')
  const [hideAdded, setHideAdded] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  // Reset local filter/selection when modal reopens or items reload
  const [resetKey, setResetKey] = useState<{ open: boolean; items: FetchedModelItem[] } | null>(null)
  if (!resetKey || resetKey.open !== open || resetKey.items !== items) {
    setResetKey({ open, items })
    if (open) {
      setQuery('')
      setHideAdded(false)
      setSelectedIds(new Set())
    }
  }

  const filteredItems = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return items.filter((item) => {
      if (hideAdded && item.alreadyAdded) return false
      if (!keyword) return true
      return (
        item.id.toLowerCase().includes(keyword) ||
        item.name.toLowerCase().includes(keyword)
      )
    })
  }, [items, query, hideAdded])

  const selectableFiltered = useMemo(
    () => filteredItems.filter((item) => !item.alreadyAdded),
    [filteredItems],
  )

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllAvailable = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      for (const item of selectableFiltered) {
        next.add(item.id)
      }
      return next
    })
  }

  const invertSelection = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      for (const item of selectableFiltered) {
        if (next.has(item.id)) next.delete(item.id)
        else next.add(item.id)
      }
      return next
    })
  }

  const selectedItems = useMemo(
    () => items.filter((item) => !item.alreadyAdded && selectedIds.has(item.id)),
    [items, selectedIds],
  )

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={
        <div className="flex flex-col gap-0.5">
          <span>从服务商拉取模型 — {providerName || '新建草稿'}</span>
          {modelsUrl && (
            <span className="text-xs font-normal font-mono text-text-tertiary">
              GET {modelsUrl}
            </span>
          )}
        </div>
      }
      width="620px"
    >
      <div className="flex flex-col gap-3">
        {/* 搜索与快捷操作 */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-text-tertiary absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索远端模型 ID（如 gpt-4.1、vl、coder）..."
              className="w-full pl-8 pr-3 py-1.5 text-xs text-text-primary bg-bg-primary border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
          <button
            type="button"
            disabled={loading || selectableFiltered.length === 0}
            onClick={selectAllAvailable}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-border-base bg-bg-primary text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-50"
          >
            全选可选
          </button>
          <button
            type="button"
            disabled={loading || selectableFiltered.length === 0}
            onClick={invertSelection}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-border-base bg-bg-primary text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-50"
          >
            反选
          </button>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-text-secondary select-none w-fit">
          <input
            type="checkbox"
            checked={hideAdded}
            onChange={(e) => setHideAdded(e.target.checked)}
            className="rounded border-border-base accent-primary-500"
          />
          隐藏已添加模型
        </label>

        {/* 列表区域 */}
        <div className="rounded-lg border border-border-base bg-bg-primary max-h-[340px] overflow-y-auto divide-y divide-border-light">
          {loading ? (
            <div className="py-12 text-center text-xs text-text-secondary">
              正在从远端拉取可用模型列表...
            </div>
          ) : error ? (
            <div className="p-6 flex flex-col items-center gap-3 text-center">
              <p className="text-xs text-error-dark">{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-border-base bg-bg-elevated text-text-primary hover:bg-bg-hover transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                重新拉取
              </button>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-text-tertiary">
              {items.length === 0 ? '远端未返回任何可用模型。' : '没有匹配当前筛选条件的模型。'}
            </div>
          ) : (
            filteredItems.map((item) => {
              const disabled = Boolean(item.alreadyAdded)
              const checked = disabled || selectedIds.has(item.id)
              return (
                <label
                  key={item.id}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition-colors ${
                    disabled
                      ? 'opacity-60 cursor-not-allowed bg-bg-secondary/40'
                      : 'cursor-pointer hover:bg-bg-hover/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => toggleItem(item.id)}
                      className="rounded border-border-base accent-primary-500 shrink-0"
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="font-mono font-medium text-text-primary truncate">
                        {item.id}
                      </span>
                      {item.name && item.name !== item.id && (
                        <span className="text-[11px] text-text-tertiary truncate">
                          {item.name}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.suggestedVision === 'yes' && (
                      <span className="px-2 py-0.5 text-[11px] rounded-full border border-primary-200 bg-primary-50 text-primary-600 font-medium">
                        建议：视觉
                      </span>
                    )}
                    {disabled && (
                      <span className="px-2 py-0.5 text-[11px] rounded-full border border-border-base bg-bg-tertiary text-text-tertiary">
                        已在列表中
                      </span>
                    )}
                  </div>
                </label>
              )
            })
          )}
        </div>

        {/* 底部操作栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs text-text-tertiary">
            远端共返回 {items.length} 个模型（自动按唯一索引去重）
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={() => onOpenChange(false)}
              className="px-4 py-2 text-xs text-text-primary bg-bg-secondary border border-border-base rounded-lg hover:bg-bg-hover transition-colors"
            >
              取消
            </button>
            <button
              type="button"
              disabled={importing || selectedItems.length === 0}
              onClick={() => { void onConfirmImport(selectedItems) }}
              className="px-4 py-2 text-xs font-medium text-text-inverse bg-primary-500 rounded-lg hover:bg-primary-600 transition-colors disabled:opacity-50"
            >
              {importing ? '导入中…' : `批量导入已选 (${selectedItems.length})`}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
