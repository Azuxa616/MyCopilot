// Modal - 模态框原语（DESIGN.md §4）
// 支持受控/非受控模式、ARIA 对话框语义、叠层栈顶隔离、引用计数滚动锁、Focus Trap（Tab/Shift+Tab 循环）、Esc 关闭与关闭后焦点归还

import {
  useState,
  useEffect,
  useCallback,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react'
import IconClose from '../../assets/icon/close.svg?react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ')

/** 模块级打开栈：保证叠层 Modal 仅栈顶响应 Esc 与 Focus Trap */
const openModalStack: string[] = []

/** 模块级 body 滚动锁引用计数：防止叠层/非 LIFO 关闭导致 overflow 锁定残留 */
let scrollLockCount = 0
let initialBodyOverflow: string | null = null

function pushOpenModal(id: string): void {
  const existingIndex = openModalStack.indexOf(id)
  if (existingIndex !== -1) {
    openModalStack.splice(existingIndex, 1)
  }
  openModalStack.push(id)
}

function removeOpenModal(id: string): boolean {
  const index = openModalStack.indexOf(id)
  if (index === -1) return false
  const wasTopmost = index === openModalStack.length - 1
  openModalStack.splice(index, 1)
  return wasTopmost
}

function isTopmostModal(id: string): boolean {
  return openModalStack.length > 0 && openModalStack[openModalStack.length - 1] === id
}

function acquireBodyScrollLock(): void {
  if (scrollLockCount === 0) {
    initialBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  scrollLockCount += 1
}

function releaseBodyScrollLock(): void {
  if (scrollLockCount === 0) return
  scrollLockCount -= 1
  if (scrollLockCount === 0) {
    document.body.style.overflow = initialBodyOverflow ?? ''
    initialBodyOverflow = null
  }
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
  return candidates.filter((el) => {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false
    if (el.closest('[hidden], [aria-hidden="true"]')) return false
    const style = window.getComputedStyle(el)
    return style.display !== 'none' && style.visibility !== 'hidden'
  })
}

export interface ModalProps {
  /** 是否可见（受控模式） */
  open?: boolean
  /** 可见状态变化回调 */
  onOpenChange?: (open: boolean) => void
  /** 模态框标题 */
  title?: ReactNode
  /** 无标题时的无障碍标签 */
  ariaLabel?: string
  /** 关联描述元素 ID */
  ariaDescribedBy?: string
  /** 打开时优先聚焦的元素引用 */
  initialFocusRef?: RefObject<HTMLElement | null>
  /** 模态框内容 */
  children: ReactNode
  /** 是否显示关闭按钮 */
  showClose?: boolean
  /** 点击遮罩层是否关闭 */
  maskClosable?: boolean
  /** 自定义外层容器类名 */
  className?: string
  /** 自定义对话框面板类名 */
  contentClassName?: string
  /** 自定义遮罩类名 */
  maskClassName?: string
  /** 桌面端宽度（移动端自动限宽为 calc(100vw - 24px)） */
  width?: string | number
}

export function Modal({
  open: controlledOpen,
  onOpenChange,
  title,
  ariaLabel,
  ariaDescribedBy,
  initialFocusRef,
  children,
  showClose = true,
  maskClosable = true,
  className = '',
  contentClassName = '',
  maskClassName = '',
  width = '520px',
}: ModalProps) {
  const [internalOpen, setInternalOpen] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const modalId = useId()
  const titleId = useId()

  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : internalOpen

  const setOpen = useCallback(
    (newOpen: boolean) => {
      if (!isControlled) {
        setInternalOpen(newOpen)
      }
      onOpenChange?.(newOpen)
    },
    [isControlled, onOpenChange],
  )

  // 叠层栈注册 + 引用计数滚动锁 + Focus 管理（打开入栈聚焦，关闭出栈释放并归还焦点）
  useEffect(() => {
    if (!open) return

    const previousActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    pushOpenModal(modalId)
    acquireBodyScrollLock()

    const dialogEl = dialogRef.current
    if (dialogEl) {
      const explicitTarget = initialFocusRef?.current
      if (explicitTarget && dialogEl.contains(explicitTarget)) {
        explicitTarget.focus()
      } else {
        const autoFocusTarget = dialogEl.querySelector<HTMLElement>('[autofocus]')
        if (autoFocusTarget) {
          autoFocusTarget.focus()
        } else {
          const focusables = getFocusableElements(dialogEl)
          if (focusables.length > 0) {
            focusables[0].focus()
          } else {
            dialogEl.focus()
          }
        }
      }
    }

    return () => {
      const wasTopmost = removeOpenModal(modalId)
      releaseBodyScrollLock()
      if (wasTopmost && previousActive && previousActive.isConnected) {
        previousActive.focus()
      }
    }
  }, [open, modalId, initialFocusRef])

  // 键盘事件：仅栈顶 Modal 响应 Esc 关闭与 Tab / Shift+Tab 焦点陷阱循环
  useEffect(() => {
    if (!open) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopmostModal(modalId)) return

      if (event.key === 'Escape') {
        event.stopImmediatePropagation()
        event.stopPropagation()
        setOpen(false)
        return
      }

      if (event.key !== 'Tab') return
      const dialogEl = dialogRef.current
      if (!dialogEl) return

      const focusables = getFocusableElements(dialogEl)
      if (focusables.length === 0) {
        event.preventDefault()
        dialogEl.focus()
        return
      }

      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null

      if (event.shiftKey) {
        if (!active || active === first || active === dialogEl || !dialogEl.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else {
        if (!active || active === last || !dialogEl.contains(active)) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, modalId, setOpen])

  // 点击遮罩层关闭
  const handleMaskClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (maskClosable && e.target === e.currentTarget) {
      setOpen(false)
    }
  }

  if (!open) return null

  const widthValue = typeof width === 'number' ? `${width}px` : width

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 ${className}`}
      onClick={handleMaskClick}
    >
      {/* 遮罩层 */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 bg-[var(--color-backdrop)] backdrop-blur-[2px] transition-opacity duration-150 ${maskClassName}`}
      />

      {/* 对话框面板：桌面按 width 渲染，移动端限宽 calc(100vw - 24px) */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? ariaLabel ?? '对话框' : undefined}
        aria-describedby={ariaDescribedBy}
        tabIndex={-1}
        className={`relative z-10 w-[calc(100vw-24px)] max-w-[calc(100vw-24px)] max-h-[90dvh] rounded-xl border border-border-base bg-bg-canvas text-text-primary shadow-lg transition-all duration-150 focus:outline-none ${contentClassName}`}
        style={{ width: widthValue }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        {(title || showClose) && (
          <div className="flex items-center justify-between gap-3 border-b border-border-light px-5 py-4 sm:px-6">
            {title && (
              <h3 id={titleId} className="text-base font-semibold leading-6 text-text-primary">
                {title}
              </h3>
            )}
            {showClose && (
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="ml-auto inline-flex min-h-10 min-w-10 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40"
                aria-label="关闭"
              >
                <IconClose className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* 内容区域 */}
        <div className="overflow-y-auto px-4 py-4 sm:px-6 max-h-[calc(90dvh-76px)] safe-bottom">
          {children}
        </div>
      </div>
    </div>
  )
}

export default Modal
