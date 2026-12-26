// Alert - 全局提示原语（DESIGN.md §4）
// 不透明高对比表面 + 左侧 3px 语义色条 + 图标 + 文案 + 手动关闭按钮 + aria-live="polite" + z-60

import { useEffect, useState, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
// Types
import type { AlertType, AlertItem as AlertEntry } from './alertUtils'
// Utils
import { removeAlert, addListener, removeListener, getAlerts } from './alertUtils'
// Assets
import IconSuccess from '../../../assets/icon/success.svg?react'
import IconError from '../../../assets/icon/error.svg?react'
import IconWarning from '../../../assets/icon/warning.svg?react'
import IconInfo from '../../../assets/icon/info.svg?react'

const EXIT_ANIMATION_MS = 180

const ACCENT_BORDER_CLASSES: Record<AlertType, string> = {
  success: 'border-l-success-500',
  error: 'border-l-error-500',
  warning: 'border-l-warning-500',
  info: 'border-l-info-500',
}

const ICON_COLOR_CLASSES: Record<AlertType, string> = {
  success: 'text-success-500',
  error: 'text-error-500',
  warning: 'text-warning-500',
  info: 'text-info-500',
}

function TypeIcon({ type }: { type: AlertType }) {
  const iconClass = `w-4 h-4 shrink-0 ${ICON_COLOR_CLASSES[type]}`
  switch (type) {
    case 'success':
      return <IconSuccess className={iconClass} aria-hidden="true" />
    case 'error':
      return <IconError className={iconClass} aria-hidden="true" />
    case 'warning':
      return <IconWarning className={iconClass} aria-hidden="true" />
    case 'info':
      return <IconInfo className={iconClass} aria-hidden="true" />
  }
}

function AlertToastItem({
  alert,
  onRemove,
}: {
  alert: AlertEntry
  onRemove: (id: string) => void
}) {
  const [isVisible, setIsVisible] = useState(false)
  const [isExiting, setIsExiting] = useState(false)
  const removeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dismissedRef = useRef(false)

  const triggerDismiss = useCallback(
    (immediate = false) => {
      if (dismissedRef.current) return
      dismissedRef.current = true
      if (immediate) {
        onRemove(alert.id)
        return
      }
      setIsExiting(true)
      removeTimerRef.current = setTimeout(() => {
        onRemove(alert.id)
      }, EXIT_ANIMATION_MS)
    },
    [alert.id, onRemove],
  )

  useEffect(() => {
    const enterTimer = setTimeout(() => setIsVisible(true), 10)
    const duration = alert.duration ?? 3000
    const exitTimer =
      duration > 0
        ? setTimeout(() => {
            triggerDismiss(false)
          }, duration)
        : null

    return () => {
      clearTimeout(enterTimer)
      if (exitTimer !== null) clearTimeout(exitTimer)
      if (removeTimerRef.current !== null) clearTimeout(removeTimerRef.current)
    }
  }, [alert.duration, triggerDismiss])

  return (
    <div
      data-alert-type={alert.type}
      className={`w-full max-w-[500px] overflow-hidden rounded-lg border border-border-base border-l-[3px] bg-bg-canvas px-3.5 py-2.5 text-text-primary shadow-lg transition-all duration-150 ${
        ACCENT_BORDER_CLASSES[alert.type]
      } ${isVisible && !isExiting ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'} ${
        isExiting ? 'scale-95' : 'scale-100'
      }`}
      role="alert"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex items-center">
          <TypeIcon type={alert.type} />
        </span>
        <span className="flex-1 text-[13px] font-medium leading-5 text-text-primary break-words">
          {alert.message}
        </span>
        <button
          type="button"
          onClick={() => triggerDismiss(true)}
          aria-label="关闭提示"
          className="-mr-1 -mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-text-tertiary transition-colors duration-150 hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

/** 全局 Toast 容器（置顶居中，z-60，aria-live="polite"） */
export function AlertContainer() {
  const [alertList, setAlertList] = useState<AlertEntry[]>([])

  useEffect(() => {
    const listener = (newAlerts: AlertEntry[]) => {
      setAlertList(newAlerts)
    }
    addListener(listener)
    const initTimer = setTimeout(() => {
      setAlertList(getAlerts())
    }, 0)

    return () => {
      clearTimeout(initTimer)
      removeListener(listener)
    }
  }, [])

  const handleRemove = useCallback((id: string) => {
    removeAlert(id)
  }, [])

  if (alertList.length === 0) return null

  return createPortal(
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed top-4 left-1/2 z-[60] flex w-full max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-2.5 px-2 sm:px-4"
    >
      {alertList.map((alert) => (
        <div key={alert.id} className="pointer-events-auto w-full flex justify-center">
          <AlertToastItem alert={alert} onRemove={handleRemove} />
        </div>
      ))}
    </div>,
    document.body,
  )
}

export default AlertContainer
