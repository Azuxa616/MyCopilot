// SettingsShell.test.tsx — 设置壳：分类导航渲染、当前项高亮、demo 角色重定向。

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { ReactElement } from 'react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { SettingsShell } from '../SettingsShell'
import { useConfigStore } from '../../../store/configStore'
import '../../../components/common/Alert'
import {
  getAlerts,
  removeAlert,
  showMessageAlert,
} from '../../../components/common/Alert/alertUtils'

// React 19 requires this flag for act() to work correctly.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Mounts a React element inside a MemoryRouter-driven route tree. */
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
      act(() => {
        root.unmount()
      })
      container.remove()
    },
  }
}

function shellRoutes(): ReactElement {
  return (
    <MemoryRouter initialEntries={['/settings/mcps']}>
      <Routes>
        <Route path="/settings" element={<SettingsShell />}>
          <Route path="general" element={<div data-testid="page">general</div>} />
          <Route path="providers" element={<div data-testid="page">providers</div>} />
          <Route path="tools" element={<div data-testid="page">tools</div>} />
          <Route path="skills" element={<div data-testid="page">skills</div>} />
          <Route path="mcps" element={<div data-testid="page">mcps</div>} />
          <Route path="plugins" element={<div data-testid="page">plugins</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  )
}

describe('SettingsShell', () => {
  beforeEach(() => {
    useConfigStore.setState({ role: 'admin' })
    vi.clearAllMocks()
  })

  afterEach(() => {
    act(() => {
      getAlerts().forEach((alert) => removeAlert(alert.id))
    })
  })

  it('渲染分类导航项并高亮当前路由', async () => {
    const { container, unmount } = await renderAsync(shellRoutes())

    const labels = Array.from(container.querySelectorAll('nav button span')).map(
      (s) => s.textContent,
    )
    expect(labels).toEqual(['通用', '模型服务', '工具', '技能', 'MCP', '插件'])

    // /settings/mcps → 「MCP」高亮
    const active = container.querySelector('nav button[aria-current="page"] span')
    expect(active?.textContent).toBe('MCP')

    // 子路由内容已渲染
    expect(container.querySelector('[data-testid="page"]')?.textContent).toBe('mcps')

    // 手机分类下拉：选项与侧栏导航一致，当前值随路由同步
    const mobileSelect = container.querySelector(
      'select[aria-label="设置分类"]',
    ) as HTMLSelectElement | null
    expect(mobileSelect).not.toBeNull()
    expect(
      Array.from(mobileSelect?.options ?? []).map((o) => o.textContent),
    ).toEqual(['通用', '模型服务', '工具', '技能', 'MCP', '插件'])
    expect(mobileSelect?.value).toBe('mcps')
    expect(container.querySelector('[data-testid="settings-main-standard"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="settings-main-workbench"]')).toBeNull()
    unmount()
  })

  it('/settings/providers 与 /settings/providers/:id 放宽为宽幅主从双栏容器，其余分类保持 max-w-4xl', async () => {
    for (const entry of ['/settings/providers', '/settings/providers/p1']) {
      const { container, unmount } = await renderAsync(
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/settings" element={<SettingsShell />}>
              <Route path="providers" element={<div data-testid="page">providers</div>} />
              <Route path="providers/:id" element={<div data-testid="page">provider-detail</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      )
      expect(container.querySelector('[data-testid="settings-main-workbench"]')).not.toBeNull()
      expect(container.querySelector('[data-testid="settings-main-standard"]')).toBeNull()
      const rootShell = container.firstElementChild
      expect(rootShell?.className).toContain('flex-col')
      expect(rootShell?.className).toContain('md:flex-row')
      const aside = container.querySelector('aside')
      expect(aside?.className).toContain('md:w-16')
      expect(aside?.className).toContain('lg:w-64')
      const active = container.querySelector('nav button[aria-current="page"] span')
      expect(active?.textContent).toBe('模型服务')
      unmount()
    }

    const { container, unmount } = await renderAsync(
      <MemoryRouter initialEntries={['/settings/general']}>
        <Routes>
          <Route path="/settings" element={<SettingsShell />}>
            <Route path="general" element={<div data-testid="page">general</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    const standardMain = container.querySelector('[data-testid="settings-main-standard"]')
    expect(standardMain).not.toBeNull()
    expect(standardMain?.querySelector('.max-w-4xl')).not.toBeNull()
    unmount()
  })

  it('demo 角色直访设置被重定向回 /', async () => {
    useConfigStore.setState({ role: 'demo' })
    // 渲染期读取 location 并渲染到 DOM（保持组件纯净，避免外层变量副作用）
    function Probe() {
      const loc = useLocation()
      return <div data-testid="probe">{loc.pathname}</div>
    }
    const { container, unmount } = await renderAsync(
      <MemoryRouter initialEntries={['/settings/mcps']}>
        <Probe />
        <Routes>
          <Route path="/settings" element={<SettingsShell />}>
            <Route path="mcps" element={null} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    expect(container.querySelector('[data-testid="probe"]')?.textContent).toBe('/')
    unmount()
  })

  it('挂载真实 AlertContainer 并在设置路由显示全局成功 toast', async () => {
    const { unmount } = await renderAsync(shellRoutes())

    await act(async () => {
      showMessageAlert.success('导入完成：新增 1 个服务商、2 个模型，跳过 3 个重复项')
    })

    await vi.waitFor(() => {
      const alerts = document.body.querySelectorAll('[role="alert"]')
      expect(alerts).toHaveLength(1)
      expect(alerts[0]?.textContent).toContain(
        '导入完成：新增 1 个服务商、2 个模型，跳过 3 个重复项',
      )
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    unmount()
  })

  it('外层容器纵向堆叠，≥768px 才横向排列（header 在 main 之上）', async () => {
    const { container, unmount } = await renderAsync(shellRoutes())

    const shell = container.querySelector('.app-shell') as HTMLElement
    expect(shell).not.toBeNull()
    expect(shell.classList.contains('flex-col')).toBe(true)
    expect(shell.classList.contains('md:flex-row')).toBe(true)

    // 手机（<768px）是纵向堆叠：顶部 header 垫在 main 之前
    const header = shell.querySelector('header')
    const main = shell.querySelector('main')
    expect(header).not.toBeNull()
    expect(main).not.toBeNull()
    expect(
      header!.compareDocumentPosition(main!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    unmount()
  })
})
