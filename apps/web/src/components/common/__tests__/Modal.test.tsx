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
})
