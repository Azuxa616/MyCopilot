// ConfirmModal - 基于 common/ConfirmDialog 的向后兼容薄包装
// 保留原有默认 props（danger = true, confirmLabel = '确认删除'），确保 ProviderWorkbench 零改动全兼容

import { ConfirmDialog, type ConfirmDialogProps } from '../common/ConfirmDialog'

export type ConfirmModalProps = ConfirmDialogProps

export default function ConfirmModal({
  danger = true,
  confirmLabel = '确认删除',
  ...rest
}: ConfirmModalProps) {
  return <ConfirmDialog danger={danger} confirmLabel={confirmLabel} {...rest} />
}
