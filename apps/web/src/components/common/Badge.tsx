// Badge - 全站统一语义胶囊徽章（DESIGN.md §4）
// 内建六种语义色变体（零硬编码 Tailwind 调色板），并保留 `colorClass` 向后兼容旧调用方

import type { ReactNode } from 'react'
import type { ProviderType } from '@my-copilot/shared'

export type BadgeVariant = 'neutral' | 'primary' | 'success' | 'warning' | 'error' | 'info'

export interface BadgeProps {
  children: ReactNode
  /** 语义色变体（推荐） */
  variant?: BadgeVariant
  /** 向后兼容旧调用方传入的自定义色板类名（新代码请使用 `variant`） */
  colorClass?: string
  /** 是否在文字前展示语义圆点 */
  dot?: boolean
  /** 额外类名 */
  className?: string
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-bg-tertiary text-text-secondary border-border-light',
  primary: 'bg-primary-50 text-primary-600 border-primary-200',
  success: 'bg-success-50 text-success-700 border-success-200',
  warning: 'bg-warning-50 text-warning-700 border-warning-200',
  error: 'bg-error-50 text-error-700 border-error-200',
  info: 'bg-info-50 text-info-700 border-info-200',
}

const DOT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-text-tertiary',
  primary: 'bg-primary-500',
  success: 'bg-success-500',
  warning: 'bg-warning-500',
  error: 'bg-error-500',
  info: 'bg-info-500',
}

/** 通用语义胶囊徽章 */
export function Badge({
  children,
  variant = 'neutral',
  colorClass,
  dot = false,
  className = '',
}: BadgeProps) {
  const toneClass = colorClass ? `border-transparent ${colorClass}` : VARIANT_CLASSES[variant]

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs leading-4 font-medium whitespace-nowrap ${toneClass} ${className}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLASSES[variant]}`}
        />
      )}
      {children}
    </span>
  )
}

const PROVIDER_TYPE_BADGE_VARIANTS: Record<ProviderType, BadgeVariant> = {
  openai: 'info',
  ollama: 'success',
  anthropic: 'warning',
  gemini: 'primary',
}

/** 服务商协议类型徽章（全部基于语义变体，自动适配 Light / Dark） */
export function ProviderTypeBadge({ type }: { type: ProviderType }) {
  return <Badge variant={PROVIDER_TYPE_BADGE_VARIANTS[type]}>{type}</Badge>
}

/** 启用/禁用状态徽章（全部基于语义变体，自动适配 Light / Dark） */
export function StatusBadge({ enabled }: { enabled: boolean }) {
  return (
    <Badge variant={enabled ? 'success' : 'neutral'} dot>
      {enabled ? '启用' : '禁用'}
    </Badge>
  )
}

export default Badge
