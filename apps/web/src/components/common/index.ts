// common/index.ts - 全站通用 UI 原语统一导出入口（DESIGN.md §4）

export { Button, type ButtonProps, type ButtonSize, type ButtonVariant } from './Button'
export { Input, type InputProps } from './Input'
export { Textarea, type TextareaProps } from './Textarea'
export { Select, type SelectProps } from './Select'
export { FormField, formControlClassName, type FormFieldProps } from './FormField'
export { Switch, type SwitchProps } from './Switch'
export {
  Badge,
  ProviderTypeBadge,
  StatusBadge,
  type BadgeProps,
  type BadgeVariant,
} from './Badge'
export {
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  type CardPadding,
  type CardProps,
  type CardSectionProps,
  type CardSurface,
} from './Card'
export { Modal, type ModalProps } from './Modal'
export { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog'
export {
  Popover,
  type PopoverPlacement,
  type PopoverProps,
  type PopoverTrigger,
} from './Popover'
export {
  computePopoverPosition,
  type PopoverCoordinates,
  type RectLike,
  type ViewportSize,
} from './popoverPosition'
export { AlertContainer } from './Alert'
export { showMessageAlert, type AlertItem, type AlertType } from './Alert/alertUtils'
export { EmptyState, type EmptyStateProps } from './EmptyState'
export {
  Skeleton,
  SkeletonCard,
  SkeletonList,
  SkeletonText,
  type SkeletonCardProps,
  type SkeletonListProps,
  type SkeletonProps,
  type SkeletonTextProps,
  type SkeletonVariant,
} from './Skeleton'
export { Toolbar, type ToolbarProps } from './Toolbar'
export { ThemeToggle, type ThemeToggleProps } from './ThemeToggle'
