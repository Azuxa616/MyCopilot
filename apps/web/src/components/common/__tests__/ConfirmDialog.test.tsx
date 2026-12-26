import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ConfirmDialog } from '../ConfirmDialog'
import ConfirmModal from '../../providers/ConfirmModal'

describe('ConfirmDialog & providers/ConfirmModal compatibility', () => {
  afterEach(() => {
    cleanup()
    document.body.style.overflow = ''
  })

  it('renders title, description, ReactNode detail slot, and triggers confirm/cancel', () => {
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()

    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="启用社区插件"
        description="确定启用插件 demo-plugin 吗？"
        danger
        confirmLabel="允许并启用"
        detail={
          <ul data-testid="perm-list">
            <li>读取工作区文件</li>
            <li>发起外部网络请求</li>
          </ul>
        }
        onConfirm={onConfirm}
      />,
    )

    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('启用社区插件')).toBeTruthy()
    expect(screen.getByText('确定启用插件 demo-plugin 吗？')).toBeTruthy()
    expect(screen.getByTestId('perm-list').textContent).toContain('读取工作区文件')

    const confirmBtn = screen.getByRole('button', { name: '允许并启用' })
    expect(confirmBtn.className).toContain('bg-error-500')
    fireEvent.click(confirmBtn)
    expect(onConfirm).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('disables actions and prevents Escape closing while loading', () => {
    const onOpenChange = vi.fn()
    const onConfirm = vi.fn()

    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="删除服务商"
        description="删除后不可恢复"
        danger
        loading
        onConfirm={onConfirm}
      />,
    )

    const confirmBtn = screen.getByRole('button', { name: '处理中…' }) as HTMLButtonElement
    const cancelBtn = screen.getByRole('button', { name: '取消' }) as HTMLButtonElement

    expect(confirmBtn.disabled).toBe(true)
    expect(confirmBtn.getAttribute('aria-busy')).toBe('true')
    expect(cancelBtn.disabled).toBe(true)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('providers/ConfirmModal maintains full backward compatibility with legacy defaults', () => {
    const onConfirm = vi.fn()

    render(
      <ConfirmModal
        open
        onOpenChange={() => {}}
        title="删除模型服务商"
        description="确定要删除服务商吗？"
        detail="将同时级联删除下属模型"
        onConfirm={onConfirm}
      />,
    )

    const confirmBtn = screen.getByRole('button', { name: '确认删除' })
    expect(confirmBtn.className).toContain('bg-error-500')
    expect(screen.getByText('将同时级联删除下属模型')).toBeTruthy()

    fireEvent.click(confirmBtn)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
