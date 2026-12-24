import { useState } from 'react'
import { ChevronDown, ChevronUp, Eye, EyeOff, Lock, Plus, Trash2 } from 'lucide-react'
import type { ApiPathMode, ProviderType } from '@my-copilot/shared'
import {
  MAX_EXTRA_HEADERS,
  isSensitiveHeader,
  validateHeaderRow,
  type HeaderRow,
} from './extraHeadersUtils'

export interface ExtraHeadersEditorProps {
  type: ProviderType
  apiPathMode: ApiPathMode
  onApiPathModeChange: (mode: ApiPathMode) => void
  rows: HeaderRow[]
  onRowsChange: (rows: HeaderRow[]) => void
}

export default function ExtraHeadersEditor({
  type,
  apiPathMode,
  onApiPathModeChange,
  rows,
  onRowsChange,
}: ExtraHeadersEditorProps) {
  const [expanded, setExpanded] = useState(false)
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set())

  const nonEmptyCount = rows.filter((r) => r.key.trim().length > 0).length
  const summaryParts: string[] = []
  if (type !== 'ollama' && apiPathMode === 'exact') {
    summaryParts.push('精确路径')
  }
  if (nonEmptyCount > 0) {
    summaryParts.push(`${nonEmptyCount} 个请求头`)
  }
  const summaryText = summaryParts.join(' · ')

  const addRow = () => {
    if (rows.length >= MAX_EXTRA_HEADERS) return
    onRowsChange([
      ...rows,
      { id: `hdr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, key: '', value: '' },
    ])
  }

  const updateRow = (id: string, patch: Partial<HeaderRow>) => {
    onRowsChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const removeRow = (id: string) => {
    onRowsChange(rows.filter((row) => row.id !== id))
    setRevealedIds((prev) => {
      if (!prev.has(id)) return prev
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="rounded-lg border border-border-base bg-bg-elevated overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-bg-hover/60 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-medium text-text-secondary">
            高级连接设置（路径拼接模式 & 自定义请求头）
          </span>
          {summaryText && (
            <span className="px-2 py-0.5 text-[11px] font-medium rounded-full bg-primary-50 text-primary-600 border border-primary-200 shrink-0">
              {summaryText}
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-text-tertiary shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-text-tertiary shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-border-light flex flex-col gap-4">
          {/* API 路径拼接模式 */}
          {type !== 'ollama' && (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-text-secondary" htmlFor="api-path-mode-select">
                路径拼接模式 (API Path Mode)
              </label>
              <select
                id="api-path-mode-select"
                value={apiPathMode}
                onChange={(e) => onApiPathModeChange(e.target.value as ApiPathMode)}
                className="w-full sm:w-80 px-3 py-1.5 text-xs text-text-primary bg-bg-primary border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                <option value="auto">自动识别 (auto) — 智能补全版本前缀并避免重复拼接</option>
                <option value="exact">精确地址 (exact) — 直接按输入 Base URL 请求</option>
              </select>
            </div>
          )}

          {/* 自定义请求头 */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-secondary">
                自定义请求头 (Extra Headers，最多 {MAX_EXTRA_HEADERS} 项)
              </span>
              <button
                type="button"
                disabled={rows.length >= MAX_EXTRA_HEADERS}
                onClick={addRow}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-border-base bg-bg-primary text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                添加请求头
              </button>
            </div>

            {rows.length === 0 ? (
              <p className="text-xs text-text-tertiary">
                未配置自定义请求头（例如 OpenRouter 的 HTTP-Referer / X-Title 或企业网关鉴权头）。
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {rows.map((row) => {
                  const error = validateHeaderRow(row)
                  const sensitive = isSensitiveHeader(row.key)
                  const revealed = revealedIds.has(row.id)
                  return (
                    <div key={row.id} className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={row.key}
                          onChange={(e) => updateRow(row.id, { key: e.target.value })}
                          placeholder="Header 名称，如 X-Title"
                          aria-label="Header 名称"
                          className={`w-44 shrink-0 px-2.5 py-1.5 text-xs font-mono text-text-primary bg-bg-primary border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 ${
                            error ? 'border-error' : 'border-border-base'
                          }`}
                        />
                        <div className="relative flex-1 min-w-0">
                          <input
                            type={sensitive && !revealed ? 'password' : 'text'}
                            value={row.value}
                            onChange={(e) => updateRow(row.id, { value: e.target.value })}
                            placeholder={sensitive ? '敏感头值（保存后自动脱敏）' : 'Header 值'}
                            aria-label="Header 值"
                            className={`w-full px-2.5 py-1.5 text-xs font-mono text-text-primary bg-bg-primary border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 ${
                              sensitive ? 'pr-8' : ''
                            } ${error ? 'border-error' : 'border-border-base'}`}
                          />
                          {sensitive && (
                            <button
                              type="button"
                              onClick={() => toggleReveal(row.id)}
                              aria-label={revealed ? '隐藏请求头值' : '显示请求头值'}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary"
                            >
                              {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeRow(row.id)}
                          aria-label="移除请求头"
                          className="p-1.5 text-text-tertiary hover:text-error-dark hover:bg-error/10 rounded-lg transition-colors shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {error ? (
                        <span className="text-[11px] text-error-dark">{error}</span>
                      ) : sensitive ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-text-tertiary">
                          <Lock className="w-3 h-3" />
                          敏感头（保存后自动脱敏回显，留原脱敏值不覆盖）
                        </span>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
