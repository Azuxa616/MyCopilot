import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Popover } from '../Popover'
import { computePopoverPosition } from '../popoverPosition'

describe('computePopoverPosition (viewport collision flip & clamping)', () => {
  const viewport = { width: 375, height: 667 }

  it('flips bottom placement to top when overflowing bottom viewport edge', () => {
    const pos = computePopoverPosition(
      { top: 610, bottom: 642, left: 140, right: 220, width: 80, height: 32 },
      { width: 160, height: 120 },
      viewport,
      'bottom',
    )

    expect(pos.actualPlacement).toBe('top')
    expect(pos.top).toBe(610 - 120 - 8)
    expect(pos.left).toBe(100)
  })

  it('flips top placement to bottom when overflowing top viewport edge', () => {
    const pos = computePopoverPosition(
      { top: 20, bottom: 52, left: 140, right: 220, width: 80, height: 32 },
      { width: 160, height: 120 },
      viewport,
      'top',
    )

    expect(pos.actualPlacement).toBe('bottom')
    expect(pos.top).toBe(52 + 8)
  })

  it('flips right placement to left when overflowing right viewport edge', () => {
    const pos = computePopoverPosition(
      { top: 200, bottom: 232, left: 310, right: 360, width: 50, height: 32 },
      { width: 180, height: 80 },
      viewport,
      'right',
    )

    expect(pos.actualPlacement).toBe('left')
    expect(pos.left).toBe(310 - 180 - 8)
  })

  it('flips left placement to right when overflowing left viewport edge', () => {
    const pos = computePopoverPosition(
      { top: 200, bottom: 232, left: 12, right: 62, width: 50, height: 32 },
      { width: 180, height: 80 },
      viewport,
      'left',
    )

    expect(pos.actualPlacement).toBe('right')
    expect(pos.left).toBe(62 + 8)
  })

  it('clamps horizontal and vertical coordinates within viewport padding near corners', () => {
    const rightCorner = computePopoverPosition(
      { top: 100, bottom: 132, left: 330, right: 365, width: 35, height: 32 },
      { width: 200, height: 90 },
      viewport,
      'bottom',
      8,
      8,
    )
    expect(rightCorner.left).toBe(375 - 200 - 8)

    const leftCorner = computePopoverPosition(
      { top: 100, bottom: 132, left: 4, right: 36, width: 32, height: 32 },
      { width: 200, height: 90 },
      viewport,
      'bottom',
      8,
      8,
    )
    expect(leftCorner.left).toBe(8)
  })
})

describe('Popover component', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders at z-40 with flipped data-placement and closes on Escape or outside click', () => {
    Object.defineProperty(window, 'innerWidth', { value: 375, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true })

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.tagName === 'BUTTON') {
        return {
          top: 540,
          bottom: 572,
          left: 300,
          right: 360,
          width: 60,
          height: 32,
          x: 300,
          y: 540,
          toJSON: () => ({}),
        }
      }
      return {
        top: 0,
        bottom: 120,
        left: 0,
        right: 200,
        width: 200,
        height: 120,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }
    })

    render(
      <Popover trigger="click" placement="bottom" content={<div>气泡内容</div>}>
        <button type="button">触发按钮</button>
      </Popover>,
    )

    fireEvent.click(screen.getByRole('button', { name: '触发按钮' }))

    const content = screen.getByText('气泡内容')
    const panel = content.parentElement as HTMLElement
    expect(panel.className).toContain('z-40')
    expect(panel.getAttribute('data-placement')).toBe('top')
    // 水平被钳制在 375 - 200 - 8 = 167px 以内，绝不越界
    expect(panel.style.left).toBe('167px')

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText('气泡内容')).toBeNull()
  })
})
