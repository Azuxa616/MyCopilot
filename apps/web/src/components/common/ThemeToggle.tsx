import { useRef, type KeyboardEvent } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme, type ThemeMode } from '../../theme'

export interface ThemeToggleProps {
  /** 受控主题模式；省略时直接联动全局 useTheme() */
  value?: ThemeMode
  /** 受控变更回调；省略时直接调用 setThemeMode */
  onChange?: (mode: ThemeMode) => void
  /** 尺寸变体 */
  size?: 'sm' | 'md'
  /** 无障碍分组标签 */
  ariaLabel?: string
  /** 自定义容器类名 */
  className?: string
}

interface ThemeOption {
  value: ThemeMode
  label: string
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
]

function ThemeOptionIcon({ mode }: { mode: ThemeMode }) {
  switch (mode) {
    case 'light':
      return <Sun className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
    case 'dark':
      return <Moon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
    case 'system':
      return <Monitor className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
  }
}

/**
 * 紧凑三态主题分段器（浅色 / 深色 / 跟随系统）。
 * 遵循 WAI-ARIA radiogroup 键盘导航规范，供通用设置页及顶栏复用。
 */
export function ThemeToggle({
  value,
  onChange,
  size = 'md',
  ariaLabel = '主题模式',
  className = '',
}: ThemeToggleProps) {
  const { mode: storeMode, setMode } = useTheme()
  const activeMode = value ?? storeMode
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([])

  const selectMode = (nextMode: ThemeMode) => {
    if (onChange) {
      onChange(nextMode)
    } else {
      setMode(nextMode)
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let targetIndex: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      targetIndex = (currentIndex + 1) % THEME_OPTIONS.length
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      targetIndex = (currentIndex - 1 + THEME_OPTIONS.length) % THEME_OPTIONS.length
    } else if (event.key === 'Home') {
      targetIndex = 0
    } else if (event.key === 'End') {
      targetIndex = THEME_OPTIONS.length - 1
    }

    if (targetIndex === null) return
    event.preventDefault()
    const nextOption = THEME_OPTIONS[targetIndex]
    selectMode(nextOption.value)
    buttonRefs.current[targetIndex]?.focus()
  }

  const sizeClass =
    size === 'sm'
      ? 'min-h-9 sm:min-h-0 sm:h-7 px-2.5 text-xs'
      : 'min-h-10 sm:min-h-0 sm:h-8 px-3 text-[13px]'

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-0.5 rounded-md border border-border-base bg-bg-secondary p-0.5 ${className}`}
    >
      {THEME_OPTIONS.map((option, index) => {
        const isSelected = activeMode === option.value
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonRefs.current[index] = el
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => selectMode(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 ${sizeClass} ${
              isSelected
                ? 'bg-bg-canvas text-text-primary shadow-sm'
                : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover/60'
            }`}
          >
            <ThemeOptionIcon mode={option.value} />
            <span>{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export default ThemeToggle
