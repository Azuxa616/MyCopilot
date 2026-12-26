// Toolbar - 统一设置管理页头部模板原语（DESIGN.md §4）
// 左侧（标题 + 可选说明 + 可选计数胶囊），右侧（筛选区 + 次动作 + 主动作），375px 自动换行不溢出

import type { ReactNode } from 'react'

export interface ToolbarProps {
  /** 页面标题（20px / 600） */
  title: ReactNode
  /** 可选页面说明（13px text-text-secondary） */
  description?: ReactNode
  /** 可选计数胶囊（传入数字或自定义节点） */
  count?: number | ReactNode
  /** 右侧筛选区（搜索框、状态筛选等） */
  filters?: ReactNode
  /** 右侧次级操作按钮 */
  secondaryActions?: ReactNode
  /** 右侧主操作按钮 */
  primaryAction?: ReactNode
  /** 自定义右侧额外操作区 */
  actions?: ReactNode
  /** 容器类名 */
  className?: string
}

export function Toolbar({
  title,
  description,
  count,
  filters,
  secondaryActions,
  primaryAction,
  actions,
  className = '',
}: ToolbarProps) {
  const hasRightArea = Boolean(filters || secondaryActions || primaryAction || actions)

  return (
    <div
      className={`flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between ${className}`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold leading-7 text-text-primary">{title}</h1>
          {count !== undefined && count !== null && (
            <span className="inline-flex items-center rounded-full border border-border-light bg-bg-tertiary px-2 py-0.5 text-xs font-medium text-text-secondary">
              {count}
            </span>
          )}
        </div>
        {description && (
          <p className="mt-1 text-[13px] leading-5 text-text-secondary">{description}</p>
        )}
      </div>

      {hasRightArea && (
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
          {filters}
          {secondaryActions}
          {primaryAction}
          {actions}
        </div>
      )}
    </div>
  )
}

export default Toolbar
