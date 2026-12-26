// Skeleton - 中性柔和脉冲骨架屏原语（DESIGN.md §4，严格遵循 prefers-reduced-motion）

import type { HTMLAttributes } from 'react'

export type SkeletonVariant = 'text' | 'rect' | 'circle'

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /** 骨架形态：文本行 / 矩形块 / 圆形 */
  variant?: SkeletonVariant
}

const VARIANT_CLASSES: Record<SkeletonVariant, string> = {
  text: 'h-3.5 w-full rounded-sm',
  rect: 'h-20 w-full rounded-md',
  circle: 'h-10 w-10 rounded-full shrink-0',
}

/** 单条中性脉冲骨架元素 */
export function Skeleton({ variant = 'text', className = '', ...rest }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`bg-bg-tertiary animate-pulse motion-reduce:animate-none ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    />
  )
}

export interface SkeletonTextProps {
  /** 行数（默认 3） */
  lines?: number
  className?: string
}

/** 多行文本骨架组 */
export function SkeletonText({ lines = 3, className = '' }: SkeletonTextProps) {
  const safeLines = Math.max(1, lines)
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="加载中"
      className={`flex flex-col gap-2 ${className}`}
    >
      {Array.from({ length: safeLines }).map((_, index) => (
        <Skeleton
          key={index}
          variant="text"
          className={index === safeLines - 1 && safeLines > 1 ? 'w-2/3' : 'w-full'}
        />
      ))}
    </div>
  )
}

export interface SkeletonCardProps {
  className?: string
}

/** 卡片骨架形态（适配设置管理页卡片加载态） */
export function SkeletonCard({ className = '' }: SkeletonCardProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="加载中"
      className={`rounded-lg border border-border-base bg-bg-primary p-4 sm:p-5 ${className}`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          <Skeleton variant="text" className="h-4 w-36" />
          <Skeleton variant="text" className="h-5 w-14 rounded-full" />
        </div>
        <Skeleton variant="text" className="h-5 w-9 rounded-full shrink-0" />
      </div>
      <div className="mt-3 flex flex-col gap-2">
        <Skeleton variant="text" className="w-5/6" />
        <Skeleton variant="text" className="w-1/2" />
      </div>
    </div>
  )
}

export interface SkeletonListProps {
  /** 骨架卡片数量（默认 3） */
  count?: number
  className?: string
}

/** 列表骨架形态（替代设置页纯文本“加载中...”） */
export function SkeletonList({ count = 3, className = '' }: SkeletonListProps) {
  const safeCount = Math.max(1, count)
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="加载中"
      className={`flex flex-col gap-3 ${className}`}
    >
      {Array.from({ length: safeCount }).map((_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="rounded-lg border border-border-base bg-bg-primary p-4 sm:p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <Skeleton variant="text" className="h-4 w-36" />
              <Skeleton variant="text" className="h-5 w-14 rounded-full" />
            </div>
            <Skeleton variant="text" className="h-5 w-9 rounded-full shrink-0" />
          </div>
          <div className="mt-3 flex flex-col gap-2">
            <Skeleton variant="text" className="w-5/6" />
            <Skeleton variant="text" className="w-1/2" />
          </div>
        </div>
      ))}
    </div>
  )
}

export default Skeleton
