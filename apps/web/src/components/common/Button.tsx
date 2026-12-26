import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { Loader2 } from 'lucide-react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** 视觉变体：主按钮 / 次按钮 / 透明幽灵 / 危险操作 */
  variant?: ButtonVariant
  /** 尺寸：sm(28px) / md(34px) / lg(40px)，移动端自动保障 ≥40px 触控热区 */
  size?: ButtonSize
  /** 加载中状态：自动禁用并展示旋转指示器 */
  loading?: boolean
  /** 仅图标模式（正方形） */
  iconOnly?: boolean
  /** 左侧图标插槽 */
  leftIcon?: ReactNode
  /** 右侧图标插槽 */
  rightIcon?: ReactNode
  /** 按钮元素引用 */
  ref?: Ref<HTMLButtonElement>
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-primary-500 text-text-inverse border-transparent hover:bg-primary-600 active:bg-primary-700',
  secondary:
    'bg-bg-canvas text-text-primary border-border-base hover:bg-bg-hover hover:border-border-strong',
  ghost:
    'bg-transparent text-text-secondary border-transparent hover:bg-bg-hover hover:text-text-primary',
  danger:
    'bg-error-500 text-text-inverse border-transparent hover:bg-error-600 active:bg-error-700',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-10 sm:min-h-0 sm:h-7 px-2.5 text-xs gap-1.5',
  md: 'min-h-10 sm:min-h-0 sm:h-[34px] px-3.5 text-[13px] gap-1.5',
  lg: 'h-10 px-4 text-sm gap-2',
}

const ICON_ONLY_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-w-10 min-h-10 sm:min-w-0 sm:min-h-0 sm:w-7 sm:h-7 p-0',
  md: 'min-w-10 min-h-10 sm:min-w-0 sm:min-h-0 sm:w-[34px] sm:h-[34px] p-0',
  lg: 'w-10 h-10 p-0',
}

/**
 * 统一按钮原语（DESIGN.md §4）
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  iconOnly = false,
  leftIcon,
  rightIcon,
  disabled = false,
  type = 'button',
  className = '',
  children,
  ref,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading
  const sizeClass = iconOnly ? ICON_ONLY_SIZE_CLASSES[size] : SIZE_CLASSES[size]

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center rounded-md border font-medium whitespace-nowrap select-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${sizeClass} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        leftIcon
      )}
      {children}
      {!loading && rightIcon}
    </button>
  )
}

export default Button
