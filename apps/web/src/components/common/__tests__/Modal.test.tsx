import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Modal } from '../Modal'

function ModalHarness() {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        打开弹窗
      </button>
      <Modal open={open} onOpenChange={setOpen} title="测试弹窗">
        <div className="flex flex-col gap-3">
          <input aria-label="姓名输入框" />
          <button type="button" onClick={() => setOpen(false)}>
            完成操作
          </button>
        </div>
      </Modal>
    </div>
  )
}

describe('Modal', () => {
  afterEach(() => {
    cleanup()
    document.body.style.overflow = ''
  })

  it('sets dialog ARIA attributes and links aria-labelledby to the title heading', () => {
    render(
      <Modal open onOpenChange={() => {}} title="设置标题">
        <p>内容</p>
      </Modal>,
    )

    const dialog = screen.getByRole('dialog')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const labelledBy = dialog.getAttribute('aria-labelledby')
    expect(labelledBy).toBeTruthy()
    const heading = document.getElementById(labelledBy!)
    expect(heading?.textContent).toBe('设置标题')
    expect(dialog.className).toContain('w-[calc(100vw-24px)]')
  })

  it('traps Tab and Shift+Tab focus within the modal', () => {
    render(
      <Modal open onOpenChange={() => {}} title="焦点陷阱">
        <input aria-label="第一输入" />
        <button type="button">末尾按钮</button>
      </Modal>,
    )

    const closeBtn = screen.getByRole('button', { name: '关闭' })
    const lastBtn = screen.getByRole('button', { name: '末尾按钮' })

    // 打开时聚焦首个可聚焦元素（关闭按钮）
    expect(document.activeElement).toBe(closeBtn)

    // 在首个元素按 Shift+Tab 应循环至最后一个元素
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(lastBtn)

    // 在最后一个元素按 Tab 应循环回到首个元素
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(closeBtn)
  })

  it('closes on Escape and restores focus to the trigger button', () => {
    render(<ModalHarness />)

    const trigger = screen.getByRole('button', { name: '打开弹窗' })
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    fireEvent.click(trigger)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(document.activeElement).not.toBe(trigger)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('restores focus to trigger when closed via inner action button', () => {
    render(<ModalHarness />)

    const trigger = screen.getByRole('button', { name: '打开弹窗' })
    trigger.focus()
    fireEvent.click(trigger)

    const finishBtn = screen.getByRole('button', { name: '完成操作' })
    fireEvent.click(finishBtn)

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('stacked modals: single Escape closes only the topmost modal, second Escape closes the underlying modal', () => {
    function StackedHarness() {
      const [openA, setOpenA] = useState(true)
      const [openB, setOpenB] = useState(false)
      return (
        <div>
          <Modal open={openA} onOpenChange={setOpenA} title="底层弹窗 A">
            <button type="button" onClick={() => setOpenB(true)}>
              打开顶层 B
            </button>
          </Modal>
          <Modal open={openB} onOpenChange={setOpenB} title="顶层弹窗 B">
            <button type="button">B 内按钮</button>
          </Modal>
        </div>
      )
    }

    render(<StackedHarness />)

    fireEvent.click(screen.getByRole('button', { name: '打开顶层 B' }))
    expect(screen.getByText('底层弹窗 A')).toBeTruthy()
    expect(screen.getByText('顶层弹窗 B')).toBeTruthy()

    // 第一次 Esc 仅关闭栈顶 B，底层 A 保持打开
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText('顶层弹窗 B')).toBeNull()
    expect(screen.getByText('底层弹窗 A')).toBeTruthy()

    // 第二次 Esc 关闭底层 A
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText('底层弹窗 A')).toBeNull()
  })

  it('stacked modals: non-LIFO close keeps body scroll locked until all modals close and restores initial overflow', () => {
    document.body.style.overflow = 'auto'

    function NonLifoHarness() {
      const [openA, setOpenA] = useState(false)
      const [openB, setOpenB] = useState(false)
      return (
        <div>
          <button type="button" onClick={() => setOpenA(true)}>
            开 A
          </button>
          <button type="button" onClick={() => setOpenB(true)}>
            开 B
          </button>
          <button type="button" onClick={() => setOpenA(false)}>
            关 A
          </button>
          <button type="button" onClick={() => setOpenB(false)}>
            关 B
          </button>
          <Modal open={openA} onOpenChange={setOpenA} title="弹窗 A">
            <p>A 内容</p>
          </Modal>
          <Modal open={openB} onOpenChange={setOpenB} title="弹窗 B">
            <p>B 内容</p>
          </Modal>
        </div>
      )
    }

    render(<NonLifoHarness />)

    expect(document.body.style.overflow).toBe('auto')

    // 先开 A 再开 B
    fireEvent.click(screen.getByRole('button', { name: '开 A' }))
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.click(screen.getByRole('button', { name: '开 B' }))
    expect(document.body.style.overflow).toBe('hidden')

    // 非 LIFO：先关 A，B 仍开着，body 必须维持 hidden
    fireEvent.click(screen.getByRole('button', { name: '关 A' }))
    expect(screen.queryByText('弹窗 A')).toBeNull()
    expect(screen.getByText('弹窗 B')).toBeTruthy()
    expect(document.body.style.overflow).toBe('hidden')

    // 再关 B，计数归零，精确恢复初始 overflow='auto'
    fireEvent.click(screen.getByRole('button', { name: '关 B' }))
    expect(screen.queryByText('弹窗 B')).toBeNull()
    expect(document.body.style.overflow).toBe('auto')
  })
})
