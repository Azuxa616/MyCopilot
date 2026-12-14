// VisualCard - 暖灰蓝视觉语言的内联可视化图解卡片（Issue #17）
//
// 职责：
// - 首帧即按 initialHeight（从 timeline 预提取）固定占位，保护 TanStack Virtual 稳定
// - 通过认证 API fetchVisualAsset 拉取 VisualAssetPayload（带模块级有界缓存）
// - 提供标题栏、摘要、全屏展开 Modal、可折叠 HTML 源码查看与一键复制、异常兜底

import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Maximize2,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import { VISUAL_LIMITS, type VisualAssetPayload } from '@my-copilot/shared'
import { api } from '../../api'
import WidgetSandboxHost from './index'

/** 模块级有界缓存（FIFO 淘汰，防止长会话内存无界增长）。 */
const MAX_CACHE_ENTRIES = 100
const visualAssetCache = new Map<string, VisualAssetPayload>()

function setCachedVisual(assetId: string, payload: VisualAssetPayload): void {
  if (visualAssetCache.size >= MAX_CACHE_ENTRIES && !visualAssetCache.has(assetId)) {
    const oldestKey = visualAssetCache.keys().next().value
    if (oldestKey !== undefined) visualAssetCache.delete(oldestKey)
  }
  visualAssetCache.set(assetId, payload)
}

/** 仅供测试重置模块级缓存。 */
// eslint-disable-next-line react-refresh/only-export-components
export function clearVisualAssetCache(): void {
  visualAssetCache.clear()
}

export interface VisualCardProps {
  assetId: string
  /** 首帧预填充标题（来自 timeline render_visual 结果）。 */
  initialTitle?: string
  /** 首帧预填充摘要。 */
  initialSummary?: string
  /** 首帧固定预占位高度（px），防虚拟滚动高度跳变。 */
  initialHeight?: number
}

export default function VisualCard({
  assetId,
  initialTitle,
  initialSummary,
  initialHeight,
}: VisualCardProps) {
  const cached = visualAssetCache.get(assetId) ?? null
  const [payload, setPayload] = useState<VisualAssetPayload | null>(cached)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [showSource, setShowSource] = useState(false)
  const [copied, setCopied] = useState(false)
  const [fullscreenOpen, setFullscreenOpen] = useState(false)
  const [loadedAssetId, setLoadedAssetId] = useState(assetId)

  if (loadedAssetId !== assetId) {
    setLoadedAssetId(assetId)
    setPayload(visualAssetCache.get(assetId) ?? null)
    setFetchError(null)
    setShowSource(false)
    setCopied(false)
    setFullscreenOpen(false)
  }

  useEffect(() => {
    if (payload !== null) return
    let cancelled = false
    api
      .fetchVisualAsset(assetId)
      .then((data) => {
        if (cancelled) return
        setCachedVisual(assetId, data)
        setPayload(data)
        setFetchError(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setFetchError(err instanceof Error ? err.message : '可视化图解加载失败')
      })
    return () => {
      cancelled = true
    }
  }, [assetId, payload, reloadTick])

  // 全屏弹窗支持 ESC 关闭与锁定 body 滚动
  useEffect(() => {
    if (!fullscreenOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreenOpen(false)
    }
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [fullscreenOpen])

  const handleCopySource = useCallback(async () => {
    if (!payload) return
    try {
      await navigator.clipboard.writeText(payload.html)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // 剪贴板权限受限时静默忽略
    }
  }, [payload])

  const handleRetryFetch = () => {
    setFetchError(null)
    setPayload(null)
    setReloadTick((n) => n + 1)
  }

  const displayTitle = payload?.title ?? initialTitle ?? '可视化图解'
  const displaySummary = payload?.summary ?? initialSummary ?? ''
  const effectiveInitHeight =
    payload?.initHeight ?? initialHeight ?? VISUAL_LIMITS.defaultInitHeight

  return (
    <section
      className="my-3 w-full min-w-0 overflow-hidden rounded-xl border border-border-base bg-bg-elevated shadow-sm"
      data-testid="visual-card"
      data-asset-id={assetId}
      aria-label={`可视化图解：${displayTitle}`}
    >
      {/* 卡片头部：暖灰蓝配色 */}
      <header className="flex items-start justify-between gap-3 border-b border-border-light bg-bg-primary px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary-500" aria-hidden />
            <h4 className="m-0 truncate text-[13px] font-semibold text-text-primary">
              {displayTitle}
            </h4>
          </div>
          {displaySummary && (
            <p className="m-0 mt-0.5 line-clamp-2 text-[12px] leading-snug text-text-secondary">
              {displaySummary}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {payload && (
            <>
              <button
                type="button"
                onClick={() => setShowSource((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  showSource
                    ? 'border-primary-400 bg-primary-50 text-primary-700'
                    : 'border-border-light bg-bg-elevated text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                }`}
                aria-expanded={showSource}
                aria-label={showSource ? '收起 HTML 源码' : '查看 HTML 源码'}
              >
                <Code2 className="h-3.5 w-3.5" aria-hidden />
                <span>源码</span>
              </button>
              <button
                type="button"
                onClick={() => setFullscreenOpen(true)}
                className="inline-flex items-center gap-1 rounded-md border border-border-light bg-bg-elevated px-2 py-1 text-[11px] font-medium text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
                aria-label="全屏查看图解"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden />
                <span>全屏</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* 主渲染视口：首帧即按 effectiveInitHeight 预占位，避免虚拟列表抖动 */}
      {fetchError ? (
        <div
          className="flex flex-col items-start justify-center gap-2 bg-bg-secondary p-4 text-[13px] text-text-secondary"
          style={{ minHeight: `${Math.min(effectiveInitHeight, 180)}px` }}
          data-testid="visual-card-error"
          role="alert"
        >
          <div className="flex items-center gap-2 font-medium text-text-primary">
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning-dark" aria-hidden />
            <span>无法加载可视化图解</span>
          </div>
          <p className="m-0 text-[12px] text-text-secondary">{fetchError}</p>
          <button
            type="button"
            onClick={handleRetryFetch}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-base bg-bg-elevated px-2.5 py-1 text-[12px] text-text-primary hover:bg-bg-hover transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            <span>重试</span>
          </button>
        </div>
      ) : payload ? (
        <WidgetSandboxHost
          html={payload.html}
          title={displayTitle}
          initHeight={effectiveInitHeight}
        />
      ) : (
        <div
          className="flex flex-col items-center justify-center gap-2 bg-bg-secondary/70"
          style={{ height: `${effectiveInitHeight}px` }}
          data-testid="visual-card-loading"
          aria-label="正在获取可视化图解"
        >
          <div className="h-2.5 w-40 rounded-full bg-border-base/70 animate-pulse" />
          <div className="h-2 w-24 rounded-full bg-border-light animate-pulse" />
        </div>
      )}

      {/* 可折叠 HTML 源码区 + 一键复制 */}
      {showSource && payload && (
        <div
          className="border-t border-border-light bg-bg-secondary"
          data-testid="visual-card-source"
        >
          <div className="flex items-center justify-between border-b border-border-light px-3 py-1.5 text-[11px] text-text-tertiary">
            <span className="font-mono">HTML / SVG 源码</span>
            <button
              type="button"
              onClick={() => { void handleCopySource() }}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
              aria-label="复制 HTML 源码"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-success-dark" aria-hidden />
                  <span>已复制</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden />
                  <span>复制源码</span>
                </>
              )}
            </button>
          </div>
          <pre className="m-0 max-h-[280px] overflow-auto p-3 font-mono text-[11px] leading-relaxed text-text-secondary">
            <code>{payload.html}</code>
          </pre>
        </div>
      )}

      {/* 全屏展开 Modal（对齐项目 Modal 视觉规范，提供宽松视口体验交互动画） */}
      {fullscreenOpen && payload && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          data-testid="visual-card-fullscreen-modal"
          role="dialog"
          aria-modal="true"
          aria-label={`全屏查看：${displayTitle}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setFullscreenOpen(false)
          }}
        >
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            aria-hidden
            onClick={() => setFullscreenOpen(false)}
          />
          <div
            className="relative z-10 flex h-[86vh] w-[92vw] max-w-[1200px] flex-col overflow-hidden rounded-xl border border-border-base bg-bg-elevated shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border-base bg-bg-primary px-5 py-3">
              <div className="min-w-0">
                <h3 className="m-0 truncate text-[15px] font-semibold text-text-primary">
                  {displayTitle}
                </h3>
                {displaySummary && (
                  <p className="m-0 mt-0.5 truncate text-[12px] text-text-secondary">
                    {displaySummary}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setFullscreenOpen(false)}
                className="shrink-0 rounded-md p-1.5 text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
                aria-label="关闭全屏"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="min-h-0 flex-1 bg-bg-primary p-3">
              <WidgetSandboxHost
                html={payload.html}
                title={`${displayTitle}（全屏）`}
                fillHeight
                className="rounded-lg border border-border-light"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
