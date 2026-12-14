// ConversationNavItem 测试：验证无 <button> 嵌套 <button> 的 DOM 告警
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { ReactElement } from 'react'
import ConversationNavItem from './ConversationNavItem'

// React 19 requires this flag for act() to work correctly.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// svgr 的 ?react 资产在 jsdom 下无法解析，mock 为空组件。
vi.mock('../../assets/icon/ellipsis.svg?react', () => ({ default: () => null }))
vi.mock('../../assets/icon/delete.svg?react', () => ({ default: () => null }))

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

describe('ConversationNavItem', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>
  let capturedErrors: unknown[][] = []

  beforeEach(() => {
    capturedErrors = []
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      capturedErrors.push(args)
    })
  })

  afterEach(() => {
    consoleErrorSpy.mockRestore()
  })

  it('展开状态渲染时无 button 嵌套 button 的 React DOM 告警', async () => {
    const { container, unmount } = await renderAsync(
      <ConversationNavItem
        id="session-1"
        title="测试会话"
        isCollapsed={false}
        isSelected={false}
        onClick={vi.fn()}
        onDelete={vi.fn()}
      />,
    )

    // 结构断言：外层容器不能是 <button>，内部操作按钮应当是 <button>。
    // 这里只检测是否存在外层 button（即嵌套问题的根源）。
    const outerWrapper = container.querySelector('[role="button"]')
    expect(outerWrapper?.tagName.toLowerCase()).not.toBe('button')
    const innerButtons = container.querySelectorAll('[aria-label="更多操作"], button[type="button"]')
    expect(innerButtons.length).toBeGreaterThanOrEqual(1)

    // 捕获 React 19 嵌套告警：包含 "cannot be a descendant of" 或 "cannot contain a nested"
    const nestingWarnings = capturedErrors.some((args) =>
      args.some((arg) =>
        typeof arg === 'string' &&
        (arg.includes('cannot be a descendant of') || arg.includes('cannot contain a nested')),
      ),
    )
    expect(nestingWarnings).toBe(false)

    unmount()
  })

  it('选中状态渲染时无 button 嵌套 button 的 React DOM 告警', async () => {
    const { container, unmount } = await renderAsync(
      <ConversationNavItem
        id="session-2"
        title="选中的会话"
        isCollapsed={false}
        isSelected={true}
        onClick={vi.fn()}
        onDelete={vi.fn()}
      />,
    )

    const outerWrapper = container.querySelector('[role="button"]')
    expect(outerWrapper?.tagName.toLowerCase()).not.toBe('button')

    const nestingWarnings = capturedErrors.some((args) =>
      args.some((arg) =>
        typeof arg === 'string' &&
        (arg.includes('cannot be a descendant of') || arg.includes('cannot contain a nested')),
      ),
    )
    expect(nestingWarnings).toBe(false)

    unmount()
  })

  it('点击会话标题触发 onClick', async () => {
    const handleClick = vi.fn()
    const { container, unmount } = await renderAsync(
      <ConversationNavItem
        id="session-3"
        title="可点击的会话"
        isCollapsed={false}
        isSelected={false}
        onClick={handleClick}
        onDelete={vi.fn()}
      />,
    )

    const item = container.querySelector('[role="button"]')
    expect(item).not.toBeNull()

    await act(async () => {
      item!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    expect(handleClick).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('键盘 Enter/Space 触发 onClick', async () => {
    const handleClick = vi.fn()
    const { container, unmount } = await renderAsync(
      <ConversationNavItem
        id="session-4"
        title="键盘可访问的会话"
        isCollapsed={false}
        isSelected={false}
        onClick={handleClick}
        onDelete={vi.fn()}
      />,
    )

    const item = container.querySelector('[role="button"]')
    expect(item).not.toBeNull()

    await act(async () => {
      item!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(handleClick).toHaveBeenCalledTimes(1)

    await act(async () => {
      item!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    })
    expect(handleClick).toHaveBeenCalledTimes(2)

    unmount()
  })
})
