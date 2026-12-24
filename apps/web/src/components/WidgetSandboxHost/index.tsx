// WidgetSandboxHost - 统一零构建安全沙箱宿主（Issue #17）
//
// 渲染 `<iframe sandbox="allow-scripts" srcDoc />`（严禁加 allow-same-origin），
// 在注入前统一植入严格 CSP、暖灰蓝主题 CSS 变量与 <80 行 MyCopilotWidget Bridge SDK，
// 负责高度自适应（HEIGHT_EPSILON = 8）、仅放行 https:// 外链跳转、theme:update 热更新、
// 10s 握手超时与异常兜底卡片。

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { VISUAL_LIMITS } from '@my-copilot/shared'
import {
  buildSandboxedSrcDoc,
  HEIGHT_EPSILON,
  readHostThemeVars,
  WIDGET_RENDER_TIMEOUT_MS,
} from './bridge'

interface WidgetBridgeMessage {
  type: 'widget:ready' | 'widget:resize' | 'widget:error' | 'widget:open'
  requestId?: string
  height?: number
  message?: string
  url?: string
}

export interface WidgetSandboxHostProps {
  /** 待渲染的 HTML 源码（宿主自动植入 CSP、主题变量与 Bridge SDK）。 */
  html: string
  /** iframe 可访问标题。 */
  title: string
  /** 首帧固定预占位高度（px），保护 TanStack Virtual 虚拟滚动稳定。 */
  initHeight?: number
  /** 最小高度（px），默认 VISUAL_LIMITS.minInitHeight (160)。 */
  minHeight?: number
  /** 最大高度（px），默认 VISUAL_LIMITS.maxInitHeight (900)。 */
  maxHeight?: number
  /** 全屏模式：iframe 占满父容器高度，不再按内容高度收缩。 */
  fillHeight?: boolean
  /** 握手超时时间（ms），默认 10000。 */
  timeoutMs?: number
  /** 外层容器自定义类名。 */
  className?: string
  onReady?: () => void
  onError?: (message: string) => void
  onHeightChange?: (height: number) => void
}

function clampHeight(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)))
}

export default function WidgetSandboxHost({
  html,
  title,
  initHeight = VISUAL_LIMITS.defaultInitHeight,
  minHeight = VISUAL_LIMITS.minInitHeight,
  maxHeight = VISUAL_LIMITS.maxInitHeight,
  fillHeight = false,
  timeoutMs = WIDGET_RENDER_TIMEOUT_MS,
  className = '',
  onReady,
  onError,
  onHeightChange,
}: WidgetSandboxHostProps) {
  const initialClamped = clampHeight(initHeight, minHeight, maxHeight)
  const [height, setHeight] = useState(initialClamped)
  const [ready, setReady] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [requestId] = useState(() => `wsh-${crypto.randomUUID()}`)
  const [prevHtml, setPrevHtml] = useState(html)

  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const callbacksRef = useRef({ onReady, onError, onHeightChange })

  useEffect(() => {
    callbacksRef.current = { onReady, onError, onHeightChange }
  }, [onReady, onError, onHeightChange])

  // html 变更时在渲染期重置状态，避免 effect 内同步 setState 级联渲染
  if (prevHtml !== html) {
    setPrevHtml(html)
    setHeight(initialClamped)
    setReady(false)
    setErrorMsg(null)
  }

  const srcDoc = useMemo(() => {
    const themeVars = readHostThemeVars()
    return buildSandboxedSrcDoc(html, { requestId, themeVars })
  }, [html, requestId])

  // postMessage 握手与 10s 超时守卫
  useEffect(() => {
    if (errorMsg !== null) return
    let settled = false

    const applyHeight = (rawHeight: unknown) => {
      if (typeof rawHeight !== 'number' || !Number.isFinite(rawHeight) || rawHeight <= 0) {
        return
      }
      const next = clampHeight(rawHeight, minHeight, maxHeight)
      setHeight((prev) => {
        if (Math.abs(next - prev) > HEIGHT_EPSILON) {
          callbacksRef.current.onHeightChange?.(next)
          return next
        }
        return prev
      })
    }

    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return
      const data = event.data as WidgetBridgeMessage | null
      if (!data || typeof data !== 'object' || data.requestId !== requestId) return

      if (data.type === 'widget:ready') {
        settled = true
        setReady(true)
        applyHeight(data.height)
        callbacksRef.current.onReady?.()
        return
      }
      if (data.type === 'widget:resize') {
        if (!settled) {
          settled = true
          setReady(true)
          callbacksRef.current.onReady?.()
        }
        applyHeight(data.height)
        return
      }
      if (data.type === 'widget:error') {
        settled = true
        const msg =
          typeof data.message === 'string' && data.message.trim().length > 0
            ? data.message.trim()
            : '可视化内容渲染异常'
        setErrorMsg(msg)
        callbacksRef.current.onError?.(msg)
        return
      }
      if (data.type === 'widget:open') {
        // 沙箱内无 allow-popups：仅放行 https:// 外链，拒绝 http:/javascript:/data:
        if (typeof data.url === 'string' && data.url.startsWith('https://')) {
          window.open(data.url, '_blank', 'noopener,noreferrer')
        }
      }
    }

    window.addEventListener('message', onMessage)
    const timer = window.setTimeout(() => {
      if (!settled) {
        const msg = '渲染握手超时（10s 内未收到沙箱就绪信号）'
        setErrorMsg(msg)
        callbacksRef.current.onError?.(msg)
      }
    }, timeoutMs)

    return () => {
      window.removeEventListener('message', onMessage)
      window.clearTimeout(timer)
    }
  }, [requestId, errorMsg, retryCount, minHeight, maxHeight, timeoutMs])

  // 主题变更热更新：监听 documentElement 主题属性变化，向沙箱推送 theme:update
  useEffect(() => {
    if (!ready || errorMsg !== null || typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(() => {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'theme:update', requestId, vars: readHostThemeVars() },
        '*',
      )
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme'],
    })
    return () => observer.disconnect()
  }, [ready, errorMsg, requestId])

  const handleRetry = () => {
    setErrorMsg(null)
    setReady(false)
    setRetryCount((n) => n + 1)
  }

  if (errorMsg !== null) {
    return (
      <div
        className={`flex flex-col items-start justify-center gap-2 rounded-lg border border-border-base bg-bg-secondary p-4 text-[13px] text-text-secondary ${className}`}
        style={fillHeight ? { height: '100%' } : { minHeight: `${Math.min(initialClamped, 180)}px` }}
        data-testid="widget-sandbox-fallback"
        role="alert"
      >
        <div className="flex items-center gap-2 font-medium text-text-primary">
          <AlertTriangle className="h-4 w-4 shrink-0 text-warning-dark" aria-hidden />
          <span>可视化渲染失败</span>
        </div>
        <p className="m-0 text-[12px] text-text-secondary">{errorMsg}</p>
        <button
          type="button"
          onClick={handleRetry}
          className="inline-flex items-center gap-1.5 rounded-md border border-border-base bg-bg-elevated px-2.5 py-1 text-[12px] text-text-primary hover:bg-bg-hover transition-colors"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          <span>重新加载</span>
        </button>
      </div>
    )
  }

  return (
    <div
      className={`relative w-full overflow-hidden bg-bg-primary ${className}`}
      style={fillHeight ? { height: '100%' } : { height: `${height}px` }}
      data-testid="widget-sandbox-host"
      data-request-id={requestId}
    >
      {!ready && (
        <div
          className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-bg-secondary/80"
          data-testid="widget-sandbox-skeleton"
          aria-label="可视化图解加载中"
        >
          <div className="h-2.5 w-36 rounded-full bg-border-base/70 animate-pulse" />
          <div className="h-2 w-24 rounded-full bg-border-light animate-pulse" />
        </div>
      )}
      <iframe
        key={`${requestId}-${retryCount}`}
        ref={iframeRef}
        title={title}
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        style={fillHeight ? { height: '100%' } : { height: `${height}px` }}
        className="block w-full border-0 bg-transparent"
      />
    </div>
  )
}
