import { useId, type Ref, type SelectHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** 校验错误提示 */
  error?: string
  /** 无错误文案时手动标记错误态 */
  invalid?: boolean
  /** 外层容器类名 */
  containerClassName?: string
  /** 下拉框引用 */
  ref?: Ref<HTMLSelectElement>
}

/**
 * 统一下拉选择器原语（与 Input 同高 36px，自定义线性下拉箭头，完整适配暗色表面）
 */
export function Select({
  error,
  invalid = false,
  containerClassName = '',
  className = '',
  children,
  'aria-describedby': ariaDescribedBy,
  ref,
  ...rest
}: SelectProps) {
  const generatedErrorId = useId()
  const hasError = Boolean(error) || invalid
  const errorId = error ? generatedErrorId : undefined
  const describedBy = [ariaDescribedBy, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className={`w-full ${containerClassName}`}>
      <div className="relative">
        <select
          ref={ref}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          className={`h-9 w-full appearance-none rounded-md border bg-bg-canvas pl-3 pr-8 text-[13px] text-text-primary transition-colors duration-150 focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-bg-secondary disabled:opacity-50 ${
            hasError
              ? 'border-error-500 focus:border-error-500 focus:ring-2 focus:ring-error-50 focus-visible:ring-2 focus-visible:ring-error-500/40'
              : 'border-border-base hover:border-border-strong focus:border-primary-500 focus:ring-2 focus:ring-primary-50 focus-visible:ring-2 focus-visible:ring-primary-500/40'
          } ${className}`}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary"
          aria-hidden="true"
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs leading-4 text-error-700">
          {error}
        </p>
      )}
    </div>
  )
}

export default Select
