import { useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { ASK_USER_MAX_TIMEOUT_MS } from '@my-copilot/shared'
import { api } from '../../api'
import Switch from '../../components/common/Switch'
import { showMessageAlert } from '../../components/common/Alert/alertUtils'
import { useConfigStore } from '../../store/configStore'

const MAX_TIMEOUT_SECONDS = Math.floor(ASK_USER_MAX_TIMEOUT_MS / 1000)

export function GeneralSettingsPage() {
  // Auth Token state (migrated from ProvidersPage per L2 frozen spec §3.4)
  const authToken = useConfigStore((state) => state.authToken)
  const submitAuthToken = useConfigStore((state) => state.submitAuthToken)
  const clearAuthToken = useConfigStore((state) => state.clearAuthToken)
  const [tokenInput, setTokenInput] = useState(authToken ?? '')
  const [showToken, setShowToken] = useState(false)
  const [savingToken, setSavingToken] = useState(false)

  // Ask-user timeout state
  const [enabled, setEnabled] = useState(false)
  const [seconds, setSeconds] = useState('300')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setTokenInput(authToken ?? '')
  }, [authToken])

  useEffect(() => {
    void api.fetchAskUserSettings().then((settings) => {
      setEnabled(settings.timeoutMs !== null)
      if (settings.timeoutMs !== null) setSeconds(String(Math.floor(settings.timeoutMs / 1000)))
    }).catch(() => {
      showMessageAlert.error('加载问答卡片设置失败')
    }).finally(() => {
      setLoading(false)
    })
  }, [])

  const handleSaveToken = async () => {
    const trimmed = tokenInput.trim()
    if (!trimmed) return
    setSavingToken(true)
    try {
      await submitAuthToken(trimmed)
      const nextError = useConfigStore.getState().tokenError
      if (nextError) {
        showMessageAlert.error(nextError)
      } else {
        showMessageAlert.success('访问凭证已保存')
      }
    } finally {
      setSavingToken(false)
    }
  }

  const handleClearToken = () => {
    clearAuthToken()
    setTokenInput('')
    showMessageAlert.success('访问凭证已清除')
  }

  const duration = Number(seconds)
  const valid = !enabled || (Number.isInteger(duration) && duration >= 1 && duration <= MAX_TIMEOUT_SECONDS)

  const save = async () => {
    if (!valid) return
    setSaving(true)
    try {
      await api.saveAskUserSettings(enabled ? duration * 1000 : null)
      showMessageAlert.success('问答卡片超时设置已保存')
    } catch {
      showMessageAlert.error('保存问答卡片设置失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="flex flex-col gap-5" aria-labelledby="general-settings-title">
      <div>
        <h1 id="general-settings-title" className="text-xl font-semibold text-text-primary">通用设置</h1>
        <p className="mt-1 text-sm text-text-tertiary">管理访问凭证与人机协作全局默认行为。</p>
      </div>

      {/* 访问凭证 (Auth Token) 卡片 — 从原模型服务页迁入 */}
      <div className="rounded-lg border border-border-base bg-bg-primary p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-medium text-text-primary">访问凭证 (Auth Token)</h2>
            <p className="mt-1 text-xs text-text-tertiary">
              从服务端启动日志获取 AUTH_TOKEN 并粘贴至下方，用于解锁设置中心与管理接口。
            </p>
          </div>
          <span
            className={`shrink-0 px-2.5 py-0.5 text-xs font-medium rounded-full border ${
              authToken
                ? 'bg-success/10 text-success-dark border-success-light'
                : 'bg-warning/10 text-warning-dark border-warning-light'
            }`}
          >
            {authToken ? '已配置管理凭证' : '未配置凭证'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <input
              type={showToken ? 'text' : 'password'}
              value={tokenInput}
              onChange={(event) => setTokenInput(event.target.value)}
              placeholder="粘贴服务端 AUTH_TOKEN"
              aria-label="访问凭证 (Auth Token)"
              className="w-full rounded-lg border border-border-base bg-bg-elevated pl-3 pr-10 py-2 text-sm font-mono text-text-primary placeholder:text-text-tertiary focus:border-primary-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowToken((prev) => !prev)}
              aria-label={showToken ? '隐藏凭证' : '显示凭证'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-text-tertiary hover:text-text-primary rounded transition-colors"
            >
              {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <button
            type="button"
            disabled={!tokenInput.trim() || savingToken}
            onClick={() => { void handleSaveToken() }}
            className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-text-inverse hover:bg-primary-600 transition-colors disabled:opacity-50"
          >
            {savingToken ? '保存中…' : '保存凭证'}
          </button>
          <button
            type="button"
            disabled={!authToken}
            onClick={handleClearToken}
            className="rounded-lg border border-border-base bg-bg-elevated px-4 py-2 text-sm text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-50"
          >
            清除凭证
          </button>
        </div>
      </div>

      {/* 问答卡片等待超时卡片 */}
      <div className="rounded-lg border border-border-base bg-bg-primary p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-medium text-text-primary">问答卡片等待超时</h2>
            <p className="mt-1 text-xs text-text-tertiary">关闭后，Agent 会等待你回答，不会因页面刷新而中止。</p>
          </div>
          <Switch value={enabled} onValueChange={setEnabled} ariaLabel="开启问答卡片等待超时" />
        </div>
        <label className="flex flex-col gap-1.5 text-sm text-text-primary">
          <span>超时时间（秒）</span>
          <input
            type="number"
            min={1}
            max={MAX_TIMEOUT_SECONDS}
            step={1}
            value={seconds}
            disabled={!enabled || loading}
            onChange={(event) => setSeconds(event.target.value)}
            className="w-48 rounded-lg border border-border-base bg-bg-elevated px-3 py-2 text-sm focus:border-primary-500 focus:outline-none disabled:opacity-50"
          />
          {!valid && <span className="text-xs text-error-dark">请输入 1 至 {MAX_TIMEOUT_SECONDS} 之间的整数秒数。</span>}
        </label>
        <div>
          <button
            type="button"
            disabled={!valid || loading || saving}
            onClick={() => { void save() }}
            className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-text-inverse hover:bg-primary-600 disabled:opacity-50"
          >
            {saving ? '保存中…' : '保存设置'}
          </button>
        </div>
      </div>
    </section>
  )
}
