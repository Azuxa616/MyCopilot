import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AlertContainer } from '../Alert'
import { getAlerts, removeAlert, showMessageAlert } from '../Alert/alertUtils'

describe('AlertContainer & showMessageAlert', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    getAlerts().forEach((item) => removeAlert(item.id))
  })

  afterEach(() => {
    cleanup()
    getAlerts().forEach((item) => removeAlert(item.id))
    vi.useRealTimers()
  })

  it('renders opaque high-contrast surface, 3px semantic left bar, aria-live="polite", and manual dismiss button', () => {
    render(<AlertContainer />)

    act(() => {
      showMessageAlert.error('保存失败：请检查网络连接')
      vi.advanceTimersByTime(20)
    })

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('保存失败：请检查网络连接')
    expect(alert.className).toContain('bg-bg-canvas')
    expect(alert.className).toContain('border-border-base')
    expect(alert.className).toContain('border-l-[3px]')
    expect(alert.className).toContain('border-l-error-500')
    expect(alert.className).toContain('shadow-lg')

    const liveRegion = alert.closest('[aria-live="polite"]')
    expect(liveRegion).not.toBeNull()
    expect(liveRegion?.className).toContain('z-[60]')

    const closeBtn = screen.getByRole('button', { name: '关闭提示' })
    fireEvent.click(closeBtn)

    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('applies distinct semantic left accent bars for success, warning, and info and auto-dismisses after duration', () => {
    render(<AlertContainer />)

    act(() => {
      showMessageAlert.success('已保存', 1000)
      showMessageAlert.warning('注意配额', 1000)
      showMessageAlert.info('已同步', 1000)
      vi.advanceTimersByTime(20)
    })

    const alerts = screen.getAllByRole('alert')
    expect(alerts).toHaveLength(3)
    expect(alerts[0].className).toContain('border-l-success-500')
    expect(alerts[1].className).toContain('border-l-warning-500')
    expect(alerts[2].className).toContain('border-l-info-500')

    act(() => {
      vi.advanceTimersByTime(1250)
    })

    expect(screen.queryAllByRole('alert')).toHaveLength(0)
  })
})
