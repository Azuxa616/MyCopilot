// Popover - 气泡浮层原语（DESIGN.md §4）
// 内建视口边缘碰撞翻转与边界钳制，层级 z-40

import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  type ReactNode,
  type ReactElement,
  type MouseEvent as ReactMouseEvent,
  isValidElement,
  cloneElement,
} from 'react'
import { createPortal } from 'react-dom'
import {
  computePopoverPosition,
  type PopoverCoordinates,
  type PopoverPlacement,
} from './popoverPosition'

export type { PopoverPlacement }

/** 触发方式：悬停或点击 */
export type PopoverTrigger = 'hover' | 'click'

/** 触发元素克隆时注入的 props（含合并 ref） */
interface TriggerCloneProps extends React.HTMLAttributes<HTMLElement> {
  ref?: React.Ref<HTMLElement>
}

export interface PopoverProps {
  /** 触发元素，必须是能够接受 ref 的 ReactElement */
  children: ReactNode
  /** 气泡内容 */
  content: ReactNode
  /** 触发方式 */
  trigger?: PopoverTrigger
  /** 首选气泡位置（贴边溢出时自动翻转并钳制在视口内） */
  placement?: PopoverPlacement
  /** 与触发元素的间距（像素，默认 8） */
  offset?: number
  /** 与视口边缘的安全边距（像素，默认 8） */
  viewportPadding?: number
  /** 是否可见（受控模式） */
  open?: boolean
  /** 可见状态变化回调 */
  onOpenChange?: (open: boolean) => void
  /** 气泡内容自定义类名 */
  className?: string
}

export function Popover({
  children,
  content,
  trigger = 'hover',
  placement = 'bottom',
  offset = 8,
  viewportPadding = 8,
  open: controlledOpen,
  onOpenChange,
  className = '',
}: PopoverProps) {
  const [internalOpen, setInternalOpen] = useState(false)
  const [position, setPosition] = useState<PopoverCoordinates | null>(null)
  const triggerRef = useRef<HTMLElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const isControlled = controlledOpen !== undefined
  const isOpen = isControlled ? controlledOpen : internalOpen

  const setOpen = useCallback(
    (newOpen: boolean) => {
      if (!isControlled) {
        setInternalOpen(newOpen)
      }
      onOpenChange?.(newOpen)
    },
    [isControlled, onOpenChange],
  )

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || !popoverRef.current) return

    const triggerRect = triggerRef.current.getBoundingClientRect()
    const popoverRect = popoverRef.current.getBoundingClientRect()
    const viewport = {
      width: window.innerWidth,
      height: window.innerHeight,
    }

    const nextPosition = computePopoverPosition(
      triggerRect,
      popoverRect,
      viewport,
      placement,
      offset,
      viewportPadding,
    )
    setPosition(nextPosition)
  }, [placement, offset, viewportPadding])

  useLayoutEffect(() => {
    if (isOpen) {
      updatePosition()
      window.addEventListener('scroll', updatePosition, true)
      window.addEventListener('resize', updatePosition)
    } else {
      setPosition(null)
    }

    return () => {
      window.removeEventListener('scroll', updatePosition, true)
      window.removeEventListener('resize', updatePosition)
    }
  }, [isOpen, placement, updatePosition])

  useEffect(() => {
    if (!isOpen || !popoverRef.current || typeof ResizeObserver === 'undefined') return

    const resizeObserver = new ResizeObserver(updatePosition)
    resizeObserver.observe(popoverRef.current)

    return () => resizeObserver.disconnect()
  }, [isOpen, updatePosition])

  useEffect(() => {
    if (!isOpen || trigger !== 'click') return

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return
      }
      setOpen(false)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, trigger, setOpen])

  const triggerElement = isValidElement(children) ? children : <span>{children}</span>
  const typedTrigger = triggerElement as ReactElement<TriggerCloneProps>

  const originalRef = (
    triggerElement as ReactElement<TriggerCloneProps> & {
      ref?: React.Ref<HTMLElement>
    }
  ).ref

  const refCallback = useCallback(
    (node: HTMLElement | null) => {
      triggerRef.current = node

      if (typeof originalRef === 'function') {
        originalRef(node)
      } else if (originalRef && typeof originalRef === 'object' && 'current' in originalRef) {
        // eslint-disable-next-line react-hooks/immutability -- 对象式 ref 只能通过写 current 转发节点
        ;(originalRef as { current: HTMLElement | null }).current = node
      }
    },
    [originalRef],
  )

  const clonedTrigger = cloneElement(typedTrigger, {
    ref: refCallback,
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      typedTrigger.props.onClick?.(e)
      if (trigger === 'click') setOpen(!isOpen)
    },
    onMouseEnter: (e: ReactMouseEvent<HTMLElement>) => {
      typedTrigger.props.onMouseEnter?.(e)
      if (trigger === 'hover') setOpen(true)
    },
    onMouseLeave: (e: ReactMouseEvent<HTMLElement>) => {
      typedTrigger.props.onMouseLeave?.(e)
      if (trigger === 'hover') setOpen(false)
    },
  })

  const popoverContent = isOpen && (
    <div
      ref={popoverRef}
      data-placement={position?.actualPlacement ?? placement}
      className={`fixed z-40 max-w-[calc(100vw-16px)] rounded-lg border border-border-base bg-bg-canvas p-3 text-sm text-text-primary shadow-md transition-opacity duration-150 ${className}`}
      style={{
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        opacity: position ? 1 : 0,
        pointerEvents: position ? 'auto' : 'none',
      }}
      onMouseEnter={() => trigger === 'hover' && setOpen(true)}
      onMouseLeave={() => trigger === 'hover' && setOpen(false)}
    >
      {content}
    </div>
  )

  return (
    <>
      {clonedTrigger}
      {popoverContent && createPortal(popoverContent, document.body)}
    </>
  )
}

export default Popover
