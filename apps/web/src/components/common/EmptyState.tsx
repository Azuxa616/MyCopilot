// EmptyState - 全站统一空态原语（DESIGN.md §4）
// 40px 浅色圆形图标座 + 14px/600 标题 + 13px 说明 + 可选主操作按钮，兼容既有 EmptyStateProps

import type { ReactNode } from 'react'
import { Inbox } from 'lucide-react'
import { Button } from './Button'

export interface EmptyStateProps {
  /** 图标内容；未传时展示默认 Inbox 图标，显式传 null 时隐藏图标座 */
  icon?: ReactNode | null
  /** 主标题（14px / 600） */
  title: string
  /** 一行辅助说明（13px text-text-secondary） */
  description?: string
  /** 主操作按钮文案（需配合 onAction 使用） */
  actionLabel?: string
  /** 主操作按钮点击回调 */
  onAction?: () => void
  /** 自定义操作区插槽（优先于 actionLabel + onAction） */
  action?: ReactNode
  /** 自定义容器类名 */
  className?: string
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  action,
  className = '',
}: EmptyStateProps) {
  const showIcon = icon !== null

  return (
    <div
      className={`flex flex-col items-center justify-center gap-2.5 rounded-lg border border-dashed border-border-base bg-bg-primary/60 px-6 py-10 text-center ${className}`}
    >
      {showIcon && (
        <div
          aria-hidden="true"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-border-light bg-bg-tertiary text-text-secondary"
        >
          {icon ?? <Inbox className="h-5 w-5" />}
        </div>
      )}
      <h3 className="text-sm font-semibold leading-5 text-text-primary">{title}</h3>
      {description && (
        <p className="max-w-sm text-[13px] leading-5 text-text-secondary">{description}</p>
      )}
      {action ? (
        <div className="mt-1.5">{action}</div>
      ) : (
        actionLabel &&
        onAction && (
          <div className="mt-1.5">
            <Button variant="primary" size="md" onClick={onAction}>
              {actionLabel}
            </Button>
          </div>
        )
      )}
    </div>
  )
}

export default EmptyState
