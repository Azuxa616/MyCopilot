import { useCallback, useEffect, useId, useRef, type ChangeEvent, type Ref, type TextareaHTMLAttributes } from 'react'

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** 校验错误提示 */
  error?: string
  /** 无错误文案时手动标记错误态 */
  invalid?: boolean
  /** 启用 1–maxRows 自动增高 */
  autoResize?: boolean
  /** 自动增高最大行数（默认 8） */
  maxRows?: number
  /** 外层容器类名 */
  containerClassName?: string
  /** 文本域引用 */
  ref?: Ref<HTMLTextAreaElement>
}

const DEFAULT_LINE_HEIGHT_PX = 21
const VERTICAL_PADDING_PX = 16

/**
 * 统一多行文本域原语（支持错误态与 1–8 行自适应增高，DESIGN.md §4）
 */
export function Textarea({
  error,
  invalid = false,
  autoResize = false,
  maxRows = 8,
  rows = 3,
  containerClassName = '',
  className = '',
  onChange,
  value,
  'aria-describedby': ariaDescribedBy,
  ref,
  ...rest
}: TextareaProps) {
  const generatedErrorId = useId()
  const innerRef = useRef<HTMLTextAreaElement | null>(null)
  const hasError = Boolean(error) || invalid
  const errorId = error ? generatedErrorId : undefined
  const describedBy = [ariaDescribedBy, errorId].filter(Boolean).join(' ') || undefined

  const syncHeight = useCallback(() => {
    const el = innerRef.current
    if (!autoResize || !el) return
    el.style.height = 'auto'
    const computedLineHeight = Number.parseFloat(window.getComputedStyle(el).lineHeight)
    const lineHeight = Number.isFinite(computedLineHeight)
      ? computedLineHeight
      : DEFAULT_LINE_HEIGHT_PX
    const maxHeight = Math.round(lineHeight * maxRows + VERTICAL_PADDING_PX)
    const nextHeight = Math.min(Math.max(el.scrollHeight, 36), maxHeight)
    el.style.height = `${nextHeight}px`
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden'
  }, [autoResize, maxRows])

  useEffect(() => {
    syncHeight()
  }, [value, syncHeight])

  const mergedRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      innerRef.current = node
      if (typeof ref === 'function') {
        ref(node)
      } else if (ref && typeof ref === 'object') {
        ;(ref as { current: HTMLTextAreaElement | null }).current = node
      }
    },
    [ref],
  )

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    onChange?.(event)
    syncHeight()
  }

  return (
    <div className={`w-full ${containerClassName}`}>
      <textarea
        ref={mergedRef}
        rows={rows}
        value={value}
        onChange={handleChange}
        aria-invalid={hasError || undefined}
        aria-describedby={describedBy}
        className={`min-h-9 w-full rounded-md border bg-bg-canvas px-3 py-2 text-[13px] leading-[1.6] text-text-primary placeholder:text-text-tertiary transition-colors duration-150 focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-bg-secondary disabled:opacity-50 ${
          autoResize ? 'resize-none' : 'resize-y'
        } ${
          hasError
            ? 'border-error-500 focus:border-error-500 focus:ring-2 focus:ring-error-50 focus-visible:ring-2 focus-visible:ring-error-500/40'
            : 'border-border-base hover:border-border-strong focus:border-primary-500 focus:ring-2 focus:ring-primary-50 focus-visible:ring-2 focus-visible:ring-primary-500/40'
        } ${className}`}
        {...rest}
      />
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs leading-4 text-error-700">
          {error}
        </p>
      )}
    </div>
  )
}

export default Textarea
