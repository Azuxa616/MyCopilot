/** 气泡位置：上下左右四个方向 */
export type PopoverPlacement = 'top' | 'bottom' | 'left' | 'right'

export interface RectLike {
  top: number
  bottom: number
  left: number
  right: number
  width: number
  height: number
}

export interface ViewportSize {
  width: number
  height: number
}

export interface PopoverCoordinates {
  top: number
  left: number
  actualPlacement: PopoverPlacement
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.min(Math.max(value, min), max)
}

function getRawPosition(
  triggerRect: RectLike,
  popoverRect: Pick<RectLike, 'width' | 'height'>,
  placement: PopoverPlacement,
  gap: number,
): { top: number; left: number } {
  switch (placement) {
    case 'top':
      return {
        top: triggerRect.top - popoverRect.height - gap,
        left: triggerRect.left + triggerRect.width / 2 - popoverRect.width / 2,
      }
    case 'bottom':
      return {
        top: triggerRect.bottom + gap,
        left: triggerRect.left + triggerRect.width / 2 - popoverRect.width / 2,
      }
    case 'left':
      return {
        top: triggerRect.top + triggerRect.height / 2 - popoverRect.height / 2,
        left: triggerRect.left - popoverRect.width - gap,
      }
    case 'right':
      return {
        top: triggerRect.top + triggerRect.height / 2 - popoverRect.height / 2,
        left: triggerRect.right + gap,
      }
  }
}

/**
 * 计算气泡最终视口坐标：
 * 1. 当首选方向发生视口溢出且反向空间更充裕时自动翻转；
 * 2. 无论是否翻转，均沿横纵两轴钳制在视口安全边距内，防止裁切出屏幕。
 */
export function computePopoverPosition(
  triggerRect: RectLike,
  popoverRect: Pick<RectLike, 'width' | 'height'>,
  viewport: ViewportSize,
  placement: PopoverPlacement,
  gap = 8,
  padding = 8,
): PopoverCoordinates {
  let actualPlacement: PopoverPlacement = placement

  if (placement === 'bottom') {
    const spaceBelow = viewport.height - triggerRect.bottom - gap - padding
    const spaceAbove = triggerRect.top - gap - padding
    if (spaceBelow < popoverRect.height && spaceAbove > spaceBelow) {
      actualPlacement = 'top'
    }
  } else if (placement === 'top') {
    const spaceAbove = triggerRect.top - gap - padding
    const spaceBelow = viewport.height - triggerRect.bottom - gap - padding
    if (spaceAbove < popoverRect.height && spaceBelow > spaceAbove) {
      actualPlacement = 'bottom'
    }
  } else if (placement === 'right') {
    const spaceRight = viewport.width - triggerRect.right - gap - padding
    const spaceLeft = triggerRect.left - gap - padding
    if (spaceRight < popoverRect.width && spaceLeft > spaceRight) {
      actualPlacement = 'left'
    }
  } else if (placement === 'left') {
    const spaceLeft = triggerRect.left - gap - padding
    const spaceRight = viewport.width - triggerRect.right - gap - padding
    if (spaceLeft < popoverRect.width && spaceRight > spaceLeft) {
      actualPlacement = 'right'
    }
  }

  const raw = getRawPosition(triggerRect, popoverRect, actualPlacement, gap)
  const maxLeft = viewport.width - popoverRect.width - padding
  const maxTop = viewport.height - popoverRect.height - padding

  return {
    top: clamp(raw.top, padding, maxTop),
    left: clamp(raw.left, padding, maxLeft),
    actualPlacement,
  }
}
