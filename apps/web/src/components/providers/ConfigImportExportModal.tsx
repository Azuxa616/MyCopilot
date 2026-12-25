// ConfigImportExportModal - 服务商与模型配置 JSON 导出（默认脱敏）与去重导入弹窗

import { useRef, useState, type ChangeEvent } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileJson, Upload } from 'lucide-react'
import {
  PROVIDER_CONFIG_EXPORT_VERSION,
  type ImportProviderConfigResult,
  type ProviderConfigExportPayload,
} from '@my-copilot/shared'
import { api } from '../../api'
import Modal from '../common/Modal'
import { showMessageAlert } from '../common/Alert/alertUtils'

export interface ConfigImportExportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  providerCount: number
  onImported: () => void | Promise<void>
}

interface ParsedImportPreview {
  fileName: string
  payload: ProviderConfigExportPayload
  providerCount: number
  modelCount: number
}

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text()
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(new Error('读取文件失败'))
    reader.readAsText(file)
  })
}

function isExportPayloadShape(value: unknown): value is ProviderConfigExportPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const obj = value as Record<string, unknown>
  return obj.version === PROVIDER_CONFIG_EXPORT_VERSION && Array.isArray(obj.providers)
}

const MAX_IMPORT_FILE_BYTES = 1024 * 1024 // 1 MiB（与后端 MAX_IMPORT_BODY_BYTES 对齐）
const OBJECT_URL_REVOKE_DELAY_MS = 1000

function triggerJsonDownload(payload: ProviderConfigExportPayload, includeSecrets: boolean): void {
  const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const suffix = includeSecrets ? 'with-secrets' : 'redacted'
  const fileName = `mycopilot-providers-${dateStamp}-${suffix}.json`
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.setTimeout(() => {
    URL.revokeObjectURL(url)
  }, OBJECT_URL_REVOKE_DELAY_MS)
}

export default function ConfigImportExportModal(props: ConfigImportExportModalProps) {
  const { open, onOpenChange } = props
  const bodyKey = open ? 'open' : 'closed'

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="配置导入 / 导出"
      width="580px"
    >
      {open && <ConfigImportExportModalBody key={bodyKey} {...props} />}
    </Modal>
  )
}

function ConfigImportExportModalBody({
  onOpenChange,
  providerCount,
  onImported,
}: ConfigImportExportModalProps) {
  const [includeSecrets, setIncludeSecrets] = useState(false)
  const [exporting, setExporting] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const [parseError, setParseError] = useState<string | null>(null)
  const [preview, setPreview] = useState<ParsedImportPreview | null>(null)
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<ImportProviderConfigResult | null>(null)

  const handleExport = async () => {
    setExporting(true)
    try {
      const payload = await api.exportProviderConfig(includeSecrets)
      triggerJsonDownload(payload, includeSecrets)
      showMessageAlert.success(
        includeSecrets
          ? `已导出 ${payload.providers.length} 个服务商配置（含明文密钥）`
          : `已导出 ${payload.providers.length} 个服务商配置（已脱敏）`,
      )
    } catch (error) {
      console.error('Failed to export provider config:', error)
      showMessageAlert.error(error instanceof Error ? error.message : '导出配置失败')
    } finally {
      setExporting(false)
    }
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]
    setImportResult(null)
    setParseError(null)
    setPreview(null)
    if (!file) return

    try {
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        setParseError('配置文件大小超过 1 MiB 上限，请精简后重试。')
        return
      }
      const rawText = await readFileAsText(file)
      const parsed: unknown = JSON.parse(rawText)
      if (!isExportPayloadShape(parsed)) {
        setParseError(
          `配置文件格式不正确：仅支持 version = ${PROVIDER_CONFIG_EXPORT_VERSION} 且包含 providers 数组的标准导出 JSON。`,
        )
        return
      }
      const modelCount = parsed.providers.reduce(
        (sum, p) => sum + (Array.isArray(p?.models) ? p.models.length : 0),
        0,
      )
      setPreview({
        fileName: file.name,
        payload: parsed,
        providerCount: parsed.providers.length,
        modelCount,
      })
    } catch {
      setParseError('无法解析所选 JSON 文件，请确认文件内容为合法 JSON。')
    } finally {
      // 重置 input.value，确保用户可重新选择同名文件
      input.value = ''
    }
  }

  const handleImport = async () => {
    if (!preview) return
    setImporting(true)
    setImportResult(null)
    setParseError(null)
    try {
      const result = await api.importProviderConfig(preview.payload)
      if (result.importedProviders > 0 || result.importedModels > 0) {
        await onImported()
      }
      if (result.errors.length === 0) {
        showMessageAlert.success(
          `导入完成：新增 ${result.importedProviders} 个服务商、${result.importedModels} 个模型，跳过 ${result.skippedProviders + result.skippedModels} 个重复项`,
        )
        setPreview(null)
        setImportResult(null)
        onOpenChange(false)
      } else {
        setImportResult(result)
        setParseError(
          `导入未完全成功：新增 ${result.importedProviders} 个服务商、${result.importedModels} 个模型，${result.errors.length} 项被拒绝或校验失败。`,
        )
      }
    } catch (error) {
      console.error('Failed to import provider config:', error)
      const msg = error instanceof Error ? error.message : '导入配置失败'
      setParseError(msg)
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* ─── 导出配置 ─── */}
      <section className="rounded-xl border border-border-base bg-bg-primary p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-primary-500" />
            <h3 className="text-sm font-semibold text-text-primary">导出配置</h3>
          </div>
          <span className="text-xs text-text-tertiary">当前共 {providerCount} 个服务商</span>
        </div>

        <p className="text-xs text-text-secondary leading-relaxed">
          将所有模型服务商及其关联模型导出为结构化 JSON 文件（默认脱敏，不包含明文 API Key 与敏感请求头）。
        </p>

        <label className="inline-flex items-center gap-2 text-xs text-text-primary select-none cursor-pointer w-fit">
          <input
            type="checkbox"
            checked={includeSecrets}
            onChange={(e) => setIncludeSecrets(e.target.checked)}
            className="rounded border-border-base accent-primary-500"
          />
          <span>包含明文 API Key 与敏感请求头</span>
        </label>

        {includeSecrets && (
          <div
            data-testid="export-secrets-warning"
            className="rounded-lg border border-warning-light bg-warning/10 px-3 py-2 flex items-start gap-2 text-xs text-warning-dark"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              安全风险提示：导出的 JSON 将包含明文 API Key 与敏感请求头，请妥善保存在受信环境中，切勿提交到公开仓库或分享给他人。
            </span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={exporting}
            onClick={() => {
              void handleExport()
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-primary-500 text-text-inverse hover:bg-primary-600 transition-colors disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? '导出中…' : '导出 JSON 文件'}
          </button>
        </div>
      </section>

      {/* ─── 导入配置 ─── */}
      <section className="rounded-xl border border-border-base bg-bg-primary p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Upload className="w-4 h-4 text-primary-500" />
          <h3 className="text-sm font-semibold text-text-primary">导入配置</h3>
        </div>

        <p className="text-xs text-text-secondary leading-relaxed">
          选择之前导出的 JSON 配置文件。导入时自动跳过已存在的重复服务商与重复模型，对地址执行 SSRF 安全校验，且脱敏占位符不会被写入为明文密钥。
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            aria-label="选择配置文件"
            onChange={(e) => {
              void handleFileChange(e)
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-border-base bg-bg-elevated text-text-primary hover:bg-bg-hover transition-colors"
          >
            <FileJson className="w-3.5 h-3.5 text-primary-500" />
            选择 JSON 文件
          </button>
          {preview && (
            <span
              data-testid="import-file-preview"
              className="text-xs text-text-secondary font-mono truncate"
            >
              {preview.fileName} · {preview.providerCount} 个服务商 / {preview.modelCount} 个模型
              {preview.payload.includeSecrets ? '（含明文）' : '（已脱敏）'}
            </span>
          )}
        </div>

        {parseError && (
          <div
            data-testid="import-parse-error"
            className="rounded-lg border border-error-light bg-error/10 px-3 py-2 text-xs text-error-dark"
          >
            {parseError}
          </div>
        )}

        {importResult && (
          <div
            data-testid="import-result-summary"
            className="rounded-lg border border-border-base bg-bg-elevated p-3 flex flex-col gap-2 text-xs"
          >
            <div className="flex items-center gap-1.5 font-medium text-text-primary">
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
              <span>导入执行摘要</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-text-secondary">
              <span>新增服务商：{importResult.importedProviders}</span>
              <span>跳过重复服务商：{importResult.skippedProviders}</span>
              <span>新增模型：{importResult.importedModels}</span>
              <span>跳过重复模型：{importResult.skippedModels}</span>
            </div>
            {importResult.errors.length > 0 && (
              <div className="mt-1 rounded-md border border-error-light bg-error/10 p-2.5 flex flex-col gap-1 text-error-dark">
                <span className="font-medium">
                  以下 {importResult.errors.length} 项被拒绝或校验失败：
                </span>
                <ul className="list-disc pl-4 space-y-0.5">
                  {importResult.errors.map((err, idx) => (
                    <li key={`${err.providerIndex}-${err.field ?? 'row'}-${idx}`}>
                      {err.providerName ?? `#${err.providerIndex + 1}`}
                      {err.field ? ` (${err.field})` : ''}：{err.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="px-3.5 py-2 text-xs rounded-lg border border-border-base bg-bg-elevated text-text-primary hover:bg-bg-hover transition-colors"
          >
            关闭
          </button>
          <button
            type="button"
            disabled={!preview || importing}
            onClick={() => {
              void handleImport()
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-primary-500 text-text-inverse hover:bg-primary-600 transition-colors disabled:opacity-45"
          >
            <Upload className="w-3.5 h-3.5" />
            {importing ? '导入中…' : '确认导入'}
          </button>
        </div>
      </section>
    </div>
  )
}
