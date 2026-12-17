// Switch - 开关组件
// 用于切换布尔值的开关控件，支持无障碍 role="switch"、禁用态与点击事件控制

import type { MouseEvent } from 'react'

export interface SwitchProps {
  value: boolean
  onValueChange?: (value: boolean) => void
  disabled?: boolean
  ariaLabel?: string
  stopPropagation?: boolean
  tone?: 'success' | 'primary'
}

export default function Switch({
  value,
  onValueChange,
  disabled = false,
  ariaLabel,
  stopPropagation = false,
  tone = 'success',
}: SwitchProps) {
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) {
      e.stopPropagation()
    }
    if (disabled) return
    onValueChange?.(!value)
  }

  const activeBg = tone === 'primary' ? 'bg-primary-500' : 'bg-success'

  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={ariaLabel}
      disabled={disabled}
      title={value ? '开启' : '关闭'}
      onClick={handleClick}
      className={`w-10 h-5.5 rounded-full relative shrink-0 transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 disabled:opacity-50 disabled:cursor-not-allowed ${
        value ? activeBg : 'bg-border-dark'
      }`}
    >
      <div
        className={`w-4.5 h-4.5 bg-bg-elevated rounded-full absolute top-0.5 transition-transform duration-200 shadow-sm ${
          value ? 'translate-x-5' : 'translate-x-0.5'
        }`}
      />
    </button>
  )
}
