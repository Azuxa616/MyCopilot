// Avatar.test.tsx —— 尺寸由 CSS 变量驱动，而非内联 width/height，确保响应式类可覆盖

import { describe, it, expect } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { ReactElement } from 'react'
import Avatar from '../Avatar'

// React 19 requires this flag for act() to work correctly.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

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

describe('Avatar', () => {
  it('尺寸通过 --avatar-size CSS 变量设置，不使用内联 width/height', async () => {
    const { container, unmount } = await renderAsync(
      <Avatar src="/avatar.png" alt="me" size={10} />,
    )
    const img = container.querySelector('img') as HTMLImageElement
    expect(img).not.toBeNull()
    expect(img.style.getPropertyValue('--avatar-size')).toBe('2.5rem')
    expect(img.getAttribute('style')).not.toContain('width')
    expect(img.getAttribute('style')).not.toContain('height')
    // 基础尺寸类使用 CSS 变量，调用方可用 max-md:w-8 / max-md:h-8 覆盖
    expect(img.classList.contains('w-(--avatar-size)')).toBe(true)
    expect(img.classList.contains('h-(--avatar-size)')).toBe(true)
    unmount()
  })

  it('默认 size=12 → 3rem', async () => {
    const { container, unmount } = await renderAsync(<Avatar src="/a.png" alt="a" />)
    const img = container.querySelector('img') as HTMLImageElement
    expect(img.style.getPropertyValue('--avatar-size')).toBe('3rem')
    unmount()
  })
})
