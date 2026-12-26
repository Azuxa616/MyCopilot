// FormField - 表单字段通用布局（标签 + 控件 + 校验错误）

import type { ReactNode } from 'react'

/** 既有表单控件通用样式（与 Input / Select 保持 36px 语义外观一致） */
export const formControlClassName =
  'w-full min-h-9 px-3 py-1.5 text-[13px] text-text-primary bg-bg-canvas border border-border-base rounded-md hover:border-border-strong focus:outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 transition-colors duration-150 placeholder:text-text-tertiary disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-bg-secondary'

export interface FormFieldProps {
  /** 标签文本；传入 `required` 时展示红色必填星号 */
  label: string
  required?: boolean
  /** 辅助说明文本 */
  hint?: string
  /** 校验错误消息；有值时渲染在控件下方 */
  error?: string
  /** 控件元素（input / select / textarea 等） */
  children: ReactNode
}

/**
 * 统一表单字段布局：标签（可选红星）→ 控件 → 辅助说明/错误提示。
 */
export function FormField({ label, required, hint, error, children }: FormFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-[13px] font-medium text-text-primary">
        {label} {required && <span className="text-error-500">*</span>}
      </label>
      {children}
      {hint && !error && <span className="text-xs text-text-tertiary">{hint}</span>}
      {error && (
        <span role="alert" className="text-xs text-error-700">
          {error}
        </span>
      )}
    </div>
  )
}
