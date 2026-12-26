import { useId, type InputHTMLAttributes, type Ref } from 'react'

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** 校验错误提示（传入时自动渲染下方 12px 错误文案并切换红框） */
  error?: string
  /** 无错误文案时手动标记错误态 */
  invalid?: boolean
  /** 外层包裹容器类名 */
  containerClassName?: string
  /** 输入框引用 */
  ref?: Ref<HTMLInputElement>
}

/**
 * 统一单行文本输入框原语（高度 36px，DESIGN.md §4）
 */
export function Input({
  error,
  invalid = false,
  containerClassName = '',
  className = '',
  'aria-describedby': ariaDescribedBy,
  ref,
  ...rest
}: InputProps) {
  const generatedErrorId = useId()
  const hasError = Boolean(error) || invalid
  const errorId = error ? generatedErrorId : undefined
  const describedBy = [ariaDescribedBy, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className={`w-full ${containerClassName}`}>
      <input
        ref={ref}
        aria-invalid={hasError || undefined}
        aria-describedby={describedBy}
        className={`h-9 w-full rounded-md border bg-bg-canvas px-3 text-[13px] text-text-primary placeholder:text-text-tertiary transition-colors duration-150 focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-bg-secondary disabled:opacity-50 ${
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

export default Input
