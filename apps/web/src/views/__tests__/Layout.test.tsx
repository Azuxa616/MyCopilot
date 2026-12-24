// Layout.test.tsx —— 手机抽屉：Escape 关闭、拉宽自动收起并复原滚动锁、导航后自动关闭、卸载清理

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { Layout } from '../Layout'
import { useMobileDrawer } from '../mobileDrawerContext'
import { useConfigStore } from '../../store/configStore'

// React 19 requires this flag for act() to work correctly.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../components/common/Alert', () => ({ default: () => null }))
vi.mock('../../components/TokenModal', () => ({ default: () => null }))
vi.mock('../../components/debug/DebugBadge', () => ({ default: () => null }))
vi.mock('../../components/debug/DebugModal', () => ({ default: () => null }))
// Asider 懒加载在 jsdom 下难以稳定 await，直接桩掉；其 hideCollapseToggle / onNavigate 行为由 Asider 自身单测覆盖
vi.mock('../../components/Asider/index', () => ({
  default: (props: { hideCollapseToggle?: boolean; onNavigate?: () => void }) => (
    <div data-testid="asider-stub">
      <header>{!props.hideCollapseToggle && <button data-testid="collapse-toggle">collapse</button>}</header>
      <button data-testid="new-session" onClick={props.onNavigate}>
        New Session
      </button>
    </div>
  ),
}))

// jsdom 没有 matchMedia：用可手动切换的桩模拟视口拉宽 / 缩窄
let isDesktopViewport = false
const mediaQueryListeners = new Map<string, Set<() => void>>()

function installMatchMedia() {
  window.matchMedia = ((query: string) => {
    const listeners = mediaQueryListeners.get(query) ?? new Set<() => void>()
    mediaQueryListeners.set(query, listeners)
    return {
      get matches() {
        return query.includes('min-width') ? isDesktopViewport : !isDesktopViewport
      },
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: () => void) => {
        listeners.add(listener)
      },
      removeEventListener: (_type: string, listener: () => void) => {
        listeners.delete(listener)
      },
      addListener: (listener: () => void) => listeners.add(listener),
      removeListener: (listener: () => void) => listeners.delete(listener),
      dispatchEvent: () => true,
    }
  }) as unknown as typeof window.matchMedia
}

/** 切换视口并通知所有 matchMedia 监听器 */
function setViewport(desktop: boolean) {
  isDesktopViewport = desktop
  act(() => {
    for (const listeners of mediaQueryListeners.values()) {
      for (const listener of [...listeners]) listener()
    }
  })
}

function DrawerControls() {
  const { openMobileDrawer } = useMobileDrawer()
  return (
    <button data-testid="open-drawer" onClick={openMobileDrawer}>
      open
    </button>
  )
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function click(element: Element | null | undefined) {
  await act(async () => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await flush()
}

function fireKeydown(key: string) {
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
}

async function renderLayout() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<DrawerControls />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
  })
  await flush()
  return {
    container,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

describe('Layout 手机抽屉', () => {
  beforeEach(() => {
    isDesktopViewport = false
    mediaQueryListeners.clear()
    installMatchMedia()
    useConfigStore.setState({ authToken: null, isTokenModalOpen: false, role: 'admin' })
    document.body.style.overflow = ''
  })

  afterEach(() => {
    mediaQueryListeners.clear()
    document.body.style.overflow = ''
  })

  it('打开抽屉锁定 body 滚动，Escape 关闭后复原', async () => {
    const { container, unmount } = await renderLayout()
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    await click(container.querySelector('[data-testid="open-drawer"]'))
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
    expect(document.body.style.overflow).toBe('hidden')

    fireKeydown('Escape')
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.body.style.overflow).toBe('')
    unmount()
  })

  it('抽屉内隐藏折叠按钮；点击 New Session 自动关闭抽屉', async () => {
    const { container, unmount } = await renderLayout()
    await click(container.querySelector('[data-testid="open-drawer"]'))

    const dialog = container.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog).not.toBeNull()
    await flush()
    const loadedDialog = container.querySelector('[role="dialog"]') as HTMLElement
    expect(loadedDialog).not.toBeNull()
    // 抽屉内的 Asider 不渲染折叠按钮
    expect(loadedDialog.querySelector('[data-testid="collapse-toggle"]')).toBeNull()

    const newSessionButton = Array.from(loadedDialog.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('New Session'),
    )
    expect(newSessionButton).toBeDefined()
    await click(newSessionButton)

    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.body.style.overflow).toBe('')
    unmount()
  })

  it('视口拉宽到 ≥768px 时自动收起抽屉并复原 body 滚动', async () => {
    const { container, unmount } = await renderLayout()
    await click(container.querySelector('[data-testid="open-drawer"]'))
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
    expect(document.body.style.overflow).toBe('hidden')

    setViewport(true)

    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.body.style.overflow).toBe('')
    unmount()
  })

  it('抽屉打开时组件卸载，复原 body 滚动', async () => {
    const { container, unmount } = await renderLayout()
    await click(container.querySelector('[data-testid="open-drawer"]'))
    expect(document.body.style.overflow).toBe('hidden')

    unmount()
    expect(document.body.style.overflow).toBe('')
  })
})
