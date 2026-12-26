import type { HTMLAttributes, ReactNode } from 'react'

export type CardSurface = 'primary' | 'canvas'
export type CardPadding = 'none' | 'sm' | 'md'

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** 表面层级：primary（暖纸卡片底）或 canvas（主画布底） */
  surface?: CardSurface
  /** 内边距预设：桌面 20px / 移动 16px（md），或 sm / none */
  padding?: CardPadding
  /** 可交互态：悬停时边框提升至 border-strong */
  interactive?: boolean
  children: ReactNode
}

const SURFACE_CLASSES: Record<CardSurface, string> = {
  primary: 'bg-bg-primary',
  canvas: 'bg-bg-canvas',
}

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: '',
  sm: 'p-3 sm:p-4',
  md: 'p-4 sm:p-5',
}

/**
 * 统一克制平面卡片原语（1px 边框 + shadow-none，DESIGN.md §4）
 */
export function Card({
  surface = 'primary',
  padding = 'md',
  interactive = false,
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={`rounded-lg border border-border-base shadow-none ${SURFACE_CLASSES[surface]} ${PADDING_CLASSES[padding]} ${
        interactive
          ? 'transition-colors duration-150 hover:border-border-strong cursor-pointer'
          : ''
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  )
}

export interface CardSectionProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode
}

export function CardHeader({ className = '', children, ...rest }: CardSectionProps) {
  return (
    <div
      className={`flex items-center justify-between gap-3 border-b border-border-light px-4 py-3 sm:px-5 ${className}`}
      {...rest}
    >
      {children}
    </div>
  )
}

export function CardBody({ className = '', children, ...rest }: CardSectionProps) {
  return (
    <div className={`p-4 sm:p-5 ${className}`} {...rest}>
      {children}
    </div>
  )
}

export function CardFooter({ className = '', children, ...rest }: CardSectionProps) {
  return (
    <div
      className={`flex items-center justify-end gap-2 border-t border-border-light bg-bg-secondary/60 px-4 py-3 sm:px-5 rounded-b-lg ${className}`}
      {...rest}
    >
      {children}
    </div>
  )
}

export default Card
