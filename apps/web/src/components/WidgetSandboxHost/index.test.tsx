// WidgetSandboxHost 与 VisualCard 单元测试（Issue #17）

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { ReactElement } from 'react'
import { fireEvent } from '@testing-library/react'
import type { VisualAssetPayload } from '@my-copilot/shared'
import WidgetSandboxHost from './index'
import VisualCard, { clearVisualAssetCache } from './VisualCard'
import {
  buildBridgeScript,
  buildSandboxedSrcDoc,
  DEFAULT_WIDGET_THEME_VARS,
  WIDGET_SANDBOX_CSP,
} from './bridge'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { fetchVisualAssetMock } = vi.hoisted(() => ({
  fetchVisualAssetMock: vi.fn(),
}))

vi.mock('../../api', () => ({
  api: { fetchVisualAsset: fetchVisualAssetMock },
}))

async function renderAsync(ui: ReactElement): Promise<{
  container: HTMLElement
  unmount: () => void
}> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(ui)
  })
  return {
    container,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

function dispatchFromSandbox(container: HTMLElement, data: Record<string, unknown>) {
  const host = container.querySelector('[data-testid="widget-sandbox-host"]')
  const requestId = host?.getAttribute('data-request-id')
  const iframe = host?.querySelector('iframe')
  expect(iframe).not.toBeNull()
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        source: iframe!.contentWindow,
        data: { ...data, requestId },
      }),
    )
  })
}

describe('WidgetSandboxHost bridge & srcDoc builder', () => {
  it('Bridge SDK 脚本严格小于 80 行且暴露 window.MyCopilotWidget', () => {
    const script = buildBridgeScript('req-1', { ...DEFAULT_WIDGET_THEME_VARS })
    const bodyLines = script
      .replace(/^<script[^>]*>\n?/, '')
      .replace(/\n?<\/script>$/, '')
      .split('\n')
    expect(bodyLines.length).toBeLessThan(80)
    expect(script).toContain('window.MyCopilotWidget')
    expect(script).toContain('ResizeObserver')
    expect(script).toContain('theme:update')
  })

  it('buildSandboxedSrcDoc 注入严格 CSP、暖灰蓝 CSS 变量与 Bridge SDK', () => {
    const doc = buildSandboxedSrcDoc('<!doctype html><html><head></head><body><svg/></body></html>', {
      requestId: 'req-2',
      themeVars: { ...DEFAULT_WIDGET_THEME_VARS },
    })
    expect(doc).toContain(WIDGET_SANDBOX_CSP)
    expect(doc).toContain('--bg: #FAF9F6;')
    expect(doc).toContain('--fg: #2C3E50;')
    expect(doc).toContain('--card: #FFFFFF;')
    expect(doc).toContain('--accent: #4A90E2;')
    expect(doc).toContain('--color-primary-500: #4A90E2;')
    expect(doc).toContain('data-mycopilot-bridge="1"')
  })
})

describe('WidgetSandboxHost', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('iframe 严格 sandbox="allow-scripts"（无 allow-same-origin），支持 ready/resize 防抖与 https 外链白名单', async () => {
    const openSpy = vi.fn()
    vi.stubGlobal('open', openSpy)

    const { container, unmount } = await renderAsync(
      <WidgetSandboxHost html="<svg><circle/></svg>" title="演示图解" initHeight={360} />,
    )

    const iframe = container.querySelector('iframe') as HTMLIFrameElement
    expect(iframe).not.toBeNull()
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(iframe.style.height).toBe('360px')
    expect(container.querySelector('[data-testid="widget-sandbox-skeleton"]')).not.toBeNull()

    // ready 隐藏骨架并更新高度
    dispatchFromSandbox(container, { type: 'widget:ready', height: 420 })
    expect(container.querySelector('[data-testid="widget-sandbox-skeleton"]')).toBeNull()
    expect(iframe.style.height).toBe('420px')

    // 小于 HEIGHT_EPSILON(8) 的抖动忽略；超过阈值更新
    dispatchFromSandbox(container, { type: 'widget:resize', height: 425 })
    expect(iframe.style.height).toBe('420px')
    dispatchFromSandbox(container, { type: 'widget:resize', height: 500 })
    expect(iframe.style.height).toBe('500px')

    // openUrl 仅放行 https://
    dispatchFromSandbox(container, { type: 'widget:open', url: 'javascript:alert(1)' })
    dispatchFromSandbox(container, { type: 'widget:open', url: 'http://example.com' })
    expect(openSpy).not.toHaveBeenCalled()
    dispatchFromSandbox(container, { type: 'widget:open', url: 'https://example.com/doc' })
    expect(openSpy).toHaveBeenCalledWith('https://example.com/doc', '_blank', 'noopener,noreferrer')

    vi.unstubAllGlobals()
    unmount()
  })

  it('10s 超时与 widget:error 展示兜底卡片且支持重新加载', async () => {
    const { container, unmount } = await renderAsync(
      <WidgetSandboxHost html="<div>slow</div>" title="超时图解" initHeight={300} />,
    )

    await act(async () => {
      vi.advanceTimersByTime(10_500)
    })
    expect(container.querySelector('[data-testid="widget-sandbox-fallback"]')).not.toBeNull()

    const retryBtn = container.querySelector('button') as HTMLButtonElement
    act(() => {
      fireEvent.click(retryBtn)
    })
    expect(container.querySelector('[data-testid="widget-sandbox-host"]')).not.toBeNull()

    // 运行时报错同样进入兜底
    dispatchFromSandbox(container, { type: 'widget:error', message: 'SyntaxError' })
    expect(container.querySelector('[data-testid="widget-sandbox-fallback"]')?.textContent).toContain(
      'SyntaxError',
    )
    unmount()
  })
})

describe('VisualCard', () => {
  const samplePayload: VisualAssetPayload = {
    assetId: 'vis-100',
    title: '归并排序分治动画',
    summary: '展示数组拆分与有序合并步骤',
    initHeight: 410,
    mimeType: 'text/html',
    html: '<!doctype html><html><body><svg viewBox="0 0 100 60"><rect width="100" height="60"/></svg></body></html>',
    createdAt: 1700000000000,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    clearVisualAssetCache()
  })

  it('首帧使用 initialHeight 固定预占位，加载后支持源码折叠复制与全屏 Modal 展开/ESC 关闭', async () => {
    let resolveFetch!: (val: VisualAssetPayload) => void
    fetchVisualAssetMock.mockReturnValue(
      new Promise<VisualAssetPayload>((resolve) => {
        resolveFetch = resolve
      }),
    )

    const { container, unmount } = await renderAsync(
      <VisualCard
        assetId="vis-100"
        initialTitle="归并排序分治动画"
        initialSummary="展示数组拆分与有序合并步骤"
        initialHeight={410}
      />,
    )

    // 首帧固定预占位骨架高度 = initialHeight，保护虚拟滚动
    const loading = container.querySelector('[data-testid="visual-card-loading"]') as HTMLElement
    expect(loading).not.toBeNull()
    expect(loading.style.height).toBe('410px')
    expect(container.textContent).toContain('归并排序分治动画')

    await act(async () => {
      resolveFetch(samplePayload)
    })

    expect(container.querySelector('[data-testid="widget-sandbox-host"]')).not.toBeNull()

    // 展开查看源码并一键复制
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const sourceBtn = container.querySelector('button[aria-label="查看 HTML 源码"]') as HTMLButtonElement
    act(() => {
      fireEvent.click(sourceBtn)
    })
    const sourcePanel = container.querySelector('[data-testid="visual-card-source"]')
    expect(sourcePanel).not.toBeNull()
    expect(sourcePanel?.textContent).toContain('<svg viewBox="0 0 100 60">')

    const copyBtn = container.querySelector('button[aria-label="复制 HTML 源码"]') as HTMLButtonElement
    await act(async () => {
      fireEvent.click(copyBtn)
    })
    expect(writeText).toHaveBeenCalledWith(samplePayload.html)

    // 全屏展开 Modal + ESC 关闭
    const fsBtn = container.querySelector('button[aria-label="全屏查看图解"]') as HTMLButtonElement
    act(() => {
      fireEvent.click(fsBtn)
    })
    expect(container.querySelector('[data-testid="visual-card-fullscreen-modal"]')).not.toBeNull()

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' })
    })
    expect(container.querySelector('[data-testid="visual-card-fullscreen-modal"]')).toBeNull()
    unmount()
  })

  it('资产接口拉取失败展示错误兜底并支持重试恢复', async () => {
    fetchVisualAssetMock.mockRejectedValueOnce(new Error('HTTP 404'))
    fetchVisualAssetMock.mockResolvedValueOnce(samplePayload)

    const { container, unmount } = await renderAsync(
      <VisualCard assetId="vis-100" initialHeight={320} />,
    )

    expect(container.querySelector('[data-testid="visual-card-error"]')).not.toBeNull()
    const retryBtn = container.querySelector('[data-testid="visual-card-error"] button') as HTMLButtonElement
    await act(async () => {
      fireEvent.click(retryBtn)
    })
    expect(container.querySelector('[data-testid="widget-sandbox-host"]')).not.toBeNull()
    unmount()
  })
})
