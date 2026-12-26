// Switch - 全站唯一标准开关组件（DESIGN.md §4）
// 支持 role="switch"、aria-checked、focus-visible 与向后兼容 props

import type { MouseEvent } from 'react'

export interface SwitchProps {
  /** 当前开关状态（推荐；同时向后兼容 `checked` 别名） */
  value?: boolean
  /** `value` 的兼容别名 */
  checked?: boolean
  /** 状态变更回调（推荐；同时向后兼容 `onChange` 别名） */
  onValueChange?: (value: boolean) => void
  /** `onValueChange` 的兼容别名 */
  onChange?: (value: boolean) => void
  disabled?: boolean
  ariaLabel?: string
  stopPropagation?: boolean
  /** 激活态语义色：默认 primary（也可传 success 兼容既有调用方） */
  tone?: 'success' | 'primary'
  className?: string
}

export function Switch({
  value,
  checked,
  onValueChange,
  onChange,
  disabled = false,
  ariaLabel,
  stopPropagation = false,
  tone = 'primary',
  className = '',
}: SwitchProps) {
  const isChecked = value ?? checked ?? false

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) {
      e.stopPropagation()
    }
    if (disabled) return
    const next = !isChecked
    onValueChange?.(next)
    onChange?.(next)
  }

  const activeBg = tone === 'success' ? 'bg-success-500' : 'bg-primary-500'

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isChecked}
      aria-label={ariaLabel}
      disabled={disabled}
      title={isChecked ? '开启' : '关闭'}
      onClick={handleClick}
      className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 disabled:cursor-not-allowed disabled:opacity-50 ${
        isChecked ? activeBg : 'bg-border-strong'
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
          isChecked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  )
}

export default Switch
