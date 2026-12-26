import { useId, type ReactNode } from 'react'
import { Button } from './Button'
import { Modal } from './Modal'

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 对话框标题 */
  title: string
  /** 核心确认说明 */
  description: ReactNode
  /** 可选补充详情插槽（支持权限清单、级联影响范围等自定义节点或纯文本） */
  detail?: ReactNode
  /** 确认按钮文案 */
  confirmLabel?: string
  /** 取消按钮文案 */
  cancelLabel?: string
  /** 危险操作变体（使用红色确认按钮与警告详情框） */
  danger?: boolean
  /** 异步确认处理中状态 */
  loading?: boolean
  /** 点击确认回调 */
  onConfirm: () => void | Promise<void>
}

/**
 * 全局受控确认对话框原语（DESIGN.md §4，替代原生 window.confirm）
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  detail,
  confirmLabel,
  cancelLabel = '取消',
  danger = false,
  loading = false,
  onConfirm,
}: ConfirmDialogProps) {
  const descriptionId = useId()
  const resolvedConfirmLabel = confirmLabel ?? (danger ? '确认删除' : '确认')

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (loading && !nextOpen) return
        onOpenChange(nextOpen)
      }}
      title={title}
      ariaDescribedBy={descriptionId}
      maskClosable={!loading}
      showClose={!loading}
      width="440px"
    >
      <div className="flex flex-col gap-4">
        <div id={descriptionId} className="text-sm text-text-primary leading-relaxed">
          {description}
        </div>
        {detail && (
          <div
            className={`rounded-lg border px-3 py-2.5 text-xs leading-relaxed ${
              danger
                ? 'border-warning-200 bg-warning-50 text-warning-700'
                : 'border-border-light bg-bg-secondary text-text-secondary'
            }`}
          >
            {detail}
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2.5 pt-2">
          <Button
            variant="secondary"
            size="md"
            disabled={loading}
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            size="md"
            loading={loading}
            onClick={() => {
              void onConfirm()
            }}
          >
            {loading ? '处理中…' : resolvedConfirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export default ConfirmDialog
