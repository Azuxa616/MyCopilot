import Modal from '../common/Modal'

export interface ConfirmModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  detail?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  loading?: boolean
  onConfirm: () => void | Promise<void>
}

export default function ConfirmModal({
  open,
  onOpenChange,
  title,
  description,
  detail,
  confirmLabel = '确认删除',
  cancelLabel = '取消',
  danger = true,
  loading = false,
  onConfirm,
}: ConfirmModalProps) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={title} width="440px">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-text-primary leading-relaxed">{description}</p>
        {detail && (
          <div className="rounded-lg border border-warning-light bg-warning/10 px-3 py-2.5 text-xs text-warning-dark leading-relaxed">
            {detail}
          </div>
        )}
        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => onOpenChange(false)}
            className="px-4 py-2 text-sm text-text-primary bg-bg-secondary border border-border-base rounded-lg hover:bg-bg-hover transition-colors disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => { void onConfirm() }}
            className={`px-4 py-2 text-sm font-medium text-text-inverse rounded-lg transition-colors disabled:opacity-50 ${
              danger
                ? 'bg-error hover:bg-error-dark'
                : 'bg-primary-500 hover:bg-primary-600'
            }`}
          >
            {loading ? '处理中…' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  )
}
