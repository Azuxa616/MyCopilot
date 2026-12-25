// ProviderWorkbench - 主从双栏模型服务与模型管理工作台（1:1 对齐 docs/DESIGN-provider-workbench.md）

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowUpDown,
  Download,
  Eye,
  EyeOff,
  MessageSquare,
  Plus,
  Search,
  Server,
  Star,
  Trash2,
  X,
  Zap,
} from 'lucide-react'
import {
  getProviderPreset,
  resolveProviderEndpoints,
  type ApiPathMode,
  type CreateModelParams,
  type FetchedModelItem,
  type Model,
  type ModelCapabilities,
  type ModelTestChatResult,
  type Provider,
  type ProviderPreset,
  type ProviderTestResult,
  type ProviderType,
  type UpdateModelParams,
} from '@my-copilot/shared'
import { api } from '../../api'
import { describeVisionCapability } from '../../utils/capability'
import { getRelativeTime } from '../../utils/time'
import Switch from '../common/Switch'
import { ProviderTypeBadge } from '../common/Badge'
import { showMessageAlert } from '../common/Alert/alertUtils'
import ModelFormModal from '../ModelFormModal'
import ConfigImportExportModal from './ConfigImportExportModal'
import ConfirmModal from './ConfirmModal'
import EndpointPreviewBox from './EndpointPreviewBox'
import ExtraHeadersEditor from './ExtraHeadersEditor'
import {
  headerRowsToRecord,
  recordToHeaderRows,
  type HeaderRow,
} from './extraHeadersUtils'
import FetchModelsModal from './FetchModelsModal'
import PresetPickerModal from './PresetPickerModal'

interface ConnectionFormState {
  name: string
  type: ProviderType
  baseUrl: string
  apiKeyInput: string
  clearApiKey: boolean
  presetId?: string
  apiPathMode: ApiPathMode
  headerRows: HeaderRow[]
}

interface DraftProviderState {
  presetId: string
  label: string
}

type HealthStatus = 'idle' | 'ok' | 'error'

function getProviderAvatarClass(type: ProviderType): string {
  switch (type) {
    case 'ollama':
      return 'bg-success/10 text-success-dark'
    case 'anthropic':
      return 'bg-warning/15 text-warning-dark'
    case 'gemini':
      return 'bg-violet-100 text-violet-700'
    default:
      return 'bg-primary-50 text-primary-600'
  }
}

const PROTOCOL_HELPER_TEXT: Record<ProviderType, string> = {
  openai: 'OpenAI Chat Completions 兼容协议（Authorization: Bearer），支持多数云端与本地兼容网关。',
  anthropic: 'Anthropic 原生 Messages API（x-api-key + anthropic-version），支持流式、工具调用与图片输入。',
  gemini: 'Google Gemini 原生协议（x-goog-api-key Header），支持 generateContent SSE、函数调用与多模态图片。',
  ollama: 'Ollama 本地原生协议（/api/chat + /api/tags），免 API Key 即可使用。',
}

const BASE_URL_PLACEHOLDER: Record<ProviderType, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  ollama: 'http://localhost:11434',
}

const API_KEY_PLACEHOLDER: Record<ProviderType, string> = {
  openai: '请输入 API Key（如 sk-...）',
  anthropic: '请输入 Anthropic API Key（如 sk-ant-...）',
  gemini: '请输入 Google AI Studio API Key（如 AIza...）',
  ollama: '本地/免鉴权服务可留空',
}

function getProviderAbbr(provider: { name: string; presetId?: string }): string {
  const preset = getProviderPreset(provider.presetId)
  if (preset) return preset.abbr
  const cleaned = provider.name.replace(/[^A-Za-z0-9\u4e00-\u9fa5]/g, '').trim()
  if (!cleaned) return 'AI'
  return cleaned.slice(0, 2).toUpperCase()
}

function isLocalBaseUrl(url: string): boolean {
  try {
    const host = new URL(url.trim()).hostname.toLowerCase().replace(/\.+$/, '')
    return (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '127.0.0.1' ||
      host.startsWith('127.') ||
      host === '[::1]' ||
      host === '::1' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    )
  } catch {
    return false
  }
}

function formatTokenCount(value: number): string {
  if (value >= 1_000_000) {
    const m = value / 1_000_000
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`
  }
  if (value >= 1_000) {
    const k = value / 1_000
    return `${Number.isInteger(k) ? k : k.toFixed(0)}K`
  }
  return String(value)
}

function formatTestErrorMessage(result: ProviderTestResult, baseUrl: string): string {
  if (result.errorClass === 'auth') {
    return '鉴权失败 (401)：API Key 无效或已过期，请核对密钥'
  }
  if (result.errorClass === 'notfound') {
    return '路径不存在 (404)：请检查 Base URL，或在高级设置中切换路径模式'
  }
  if (result.errorClass === 'network') {
    if (result.message?.toLowerCase().includes('not allowed') || result.message?.toLowerCase().includes('blocked')) {
      return `SSRF 策略拦截：${result.message}`
    }
    if (isLocalBaseUrl(baseUrl)) {
      return '连接失败：本地服务端口未响应，请确认对应服务已启动'
    }
    return `连接失败：${result.message || '目标地址不可达'}`
  }
  return result.message || '连接探测失败'
}

function createFormFromProvider(provider: Provider): ConnectionFormState {
  return {
    name: provider.name,
    type: provider.type,
    baseUrl: provider.baseUrl,
    apiKeyInput: '',
    clearApiKey: false,
    presetId: provider.presetId,
    apiPathMode: provider.apiPathMode ?? 'auto',
    headerRows: recordToHeaderRows(provider.extraHeaders),
  }
}

function createFormFromPreset(preset: ProviderPreset): ConnectionFormState {
  return {
    name: preset.id === 'custom-openai' ? '' : preset.label,
    type: preset.type,
    baseUrl: preset.defaultBaseUrl,
    apiKeyInput: '',
    clearApiKey: false,
    presetId: preset.id,
    apiPathMode: preset.defaultApiPathMode,
    headerRows: [],
  }
}

export function ProviderWorkbench() {
  const { id: routeProviderId } = useParams<{ id?: string }>()
  const navigate = useNavigate()

  // Core data
  const [providers, setProviders] = useState<Provider[]>([])
  const [modelsByProvider, setModelsByProvider] = useState<Record<string, Model[]>>({})
  const [defaultModelId, setDefaultModelId] = useState<string | null>(null)
  const [loadingProviders, setLoadingProviders] = useState(true)
  const [loadingModelsFor, setLoadingModelsFor] = useState<string | null>(null)

  // Selection & draft state
  const [selectedId, setSelectedId] = useState<string | null>(routeProviderId ?? null)
  const [draft, setDraft] = useState<DraftProviderState | null>(null)
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(routeProviderId))

  // Search & filter
  const [providerQuery, setProviderQuery] = useState('')
  const [modelQuery, setModelQuery] = useState('')

  // Connection form state
  const [form, setForm] = useState<ConnectionFormState | null>(null)
  const [showApiKey, setShowApiKey] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [savingProvider, setSavingProvider] = useState(false)

  // Connectivity test & health
  const [testingConnection, setTestingConnection] = useState(false)
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null)
  const [healthByProvider, setHealthByProvider] = useState<Record<string, HealthStatus>>({})

  // Per-model test-chat state
  const [testingChatModelIds, setTestingChatModelIds] = useState<Set<string>>(() => new Set())
  const [chatTestResults, setChatTestResults] = useState<Record<string, ModelTestChatResult>>({})

  // Modals
  const [presetModalOpen, setPresetModalOpen] = useState(false)
  const [importExportModalOpen, setImportExportModalOpen] = useState(false)
  const [modelModalOpen, setModelModalOpen] = useState(false)
  const [modelModalMode, setModelModalMode] = useState<'create' | 'edit'>('create')
  const [editingModel, setEditingModel] = useState<Model | undefined>(undefined)

  // Fetch models modal
  const [fetchModalOpen, setFetchModalOpen] = useState(false)
  const [fetchingRemoteModels, setFetchingRemoteModels] = useState(false)
  const [remoteModelsError, setRemoteModelsError] = useState<string | null>(null)
  const [remoteModels, setRemoteModels] = useState<FetchedModelItem[]>([])
  const [importingModels, setImportingModels] = useState(false)

  // Controlled delete confirmation modal (ZERO window.confirm!)
  const [confirmTarget, setConfirmTarget] = useState<
    | { kind: 'provider'; provider: Provider }
    | { kind: 'model'; model: Model }
    | null
  >(null)
  const [deletingTarget, setDeletingTarget] = useState(false)

  // Input refs for post-preset auto-focus
  const nameInputRef = useRef<HTMLInputElement>(null)
  const baseUrlInputRef = useRef<HTMLInputElement>(null)
  const apiKeyInputRef = useRef<HTMLInputElement>(null)

  // Track hydrated provider ID & async request sequences to prevent dirty-form wipes and stale race writes
  const hydratedProviderIdRef = useRef<string | null>(null)
  const testSeqRef = useRef(0)
  const fetchSeqRef = useRef(0)
  const activeContextKey = draft ? `draft:${draft.presetId}` : (selectedId ?? '')
  const activeContextKeyRef = useRef(activeContextKey)
  useEffect(() => {
    activeContextKeyRef.current = activeContextKey
  }, [activeContextKey])

  const selectedProvider = useMemo(
    () => (draft ? null : providers.find((p) => p.id === selectedId) ?? null),
    [draft, providers, selectedId],
  )

  const currentModels = useMemo(
    () => (selectedProvider ? modelsByProvider[selectedProvider.id] ?? [] : []),
    [modelsByProvider, selectedProvider],
  )

  const loadModelsForProvider = useCallback(async (providerId: string) => {
    setLoadingModelsFor(providerId)
    try {
      const models = await api.fetchModelsByProvider(providerId)
      setModelsByProvider((prev) => ({ ...prev, [providerId]: models }))
    } catch (error) {
      console.error('Failed to load models:', error)
      showMessageAlert.error('加载模型列表失败')
    } finally {
      setLoadingModelsFor((prev) => (prev === providerId ? null : prev))
    }
  }, [])

  // Initial load: providers + default model
  const loadInitialData = useCallback(async () => {
    setLoadingProviders(true)
    try {
      const [list, defSetting] = await Promise.all([
        api.fetchProviders(),
        api.fetchDefaultModel().catch(() => ({ modelId: null })),
      ])
      setProviders(list)
      setDefaultModelId(defSetting.modelId)

      // Preload model counts for all providers in background
      await Promise.all(
        list.map(async (p) => {
          try {
            const models = await api.fetchModelsByProvider(p.id)
            setModelsByProvider((prev) => ({ ...prev, [p.id]: models }))
          } catch {
            // Non-blocking background count load
          }
        }),
      )
    } catch (error) {
      console.error('Failed to load providers:', error)
      showMessageAlert.error('加载模型服务失败')
    } finally {
      setLoadingProviders(false)
    }
  }, [])

  useEffect(() => {
    void loadInitialData()
  }, [loadInitialData])

  // Sync route :id or auto-select first enabled/existing provider once loaded.
  // Only hydrate form when the selected provider ID actually changes (never wipe unsaved edits
  // when toggling a provider Switch in the left pane).
  useEffect(() => {
    if (draft) return
    if (routeProviderId) {
      setSelectedId(routeProviderId)
      setMobileDetailOpen(true)
      const matched = providers.find((p) => p.id === routeProviderId)
      if (matched && hydratedProviderIdRef.current !== matched.id) {
        hydratedProviderIdRef.current = matched.id
        setForm(createFormFromProvider(matched))
        setTestResult(null)
        setFormError(null)
      }
      return
    }
    if (providers.length === 0) {
      hydratedProviderIdRef.current = null
      setSelectedId(null)
      setForm(null)
      return
    }
    const currentStillExists = selectedId && providers.some((p) => p.id === selectedId)
    if (!currentStillExists) {
      const firstPreferred = providers.find((p) => p.enabled) ?? providers[0]!
      hydratedProviderIdRef.current = firstPreferred.id
      setSelectedId(firstPreferred.id)
      setForm(createFormFromProvider(firstPreferred))
      setTestResult(null)
      setFormError(null)
    }
  }, [routeProviderId, providers, draft, selectedId])

  // Ensure form stays hydrated when selectedProvider arrives after initial route mount
  useEffect(() => {
    if (!draft && selectedProvider && !form) {
      hydratedProviderIdRef.current = selectedProvider.id
      setForm(createFormFromProvider(selectedProvider))
    }
  }, [draft, selectedProvider, form])

  // Compute dirty state
  const isDirty = useMemo(() => {
    if (!form) return false
    if (draft) return true
    if (!selectedProvider) return false

    const { record: nextHeaders } = headerRowsToRecord(form.headerRows)
    const origHeaders = selectedProvider.extraHeaders ?? {}
    const headersChanged = JSON.stringify(nextHeaders) !== JSON.stringify(origHeaders)

    return (
      form.name.trim() !== selectedProvider.name ||
      form.type !== selectedProvider.type ||
      form.baseUrl.trim() !== selectedProvider.baseUrl ||
      form.apiKeyInput.trim().length > 0 ||
      form.clearApiKey ||
      form.apiPathMode !== (selectedProvider.apiPathMode ?? 'auto') ||
      headersChanged
    )
  }, [draft, form, selectedProvider])

  const headerValidation = useMemo(
    () => (form ? headerRowsToRecord(form.headerRows) : { record: {}, hasErrors: false }),
    [form],
  )

  const handleSelectProvider = (provider: Provider) => {
    testSeqRef.current += 1
    fetchSeqRef.current += 1
    activeContextKeyRef.current = provider.id
    setTestingConnection(false)
    setFetchingRemoteModels(false)
    hydratedProviderIdRef.current = provider.id
    setDraft(null)
    setSelectedId(provider.id)
    setForm(createFormFromProvider(provider))
    setShowApiKey(false)
    setFormError(null)
    setTestResult(null)
    setModelQuery('')
    setMobileDetailOpen(true)
    navigate(`/settings/providers/${provider.id}`, { replace: true })
    if (!modelsByProvider[provider.id]) {
      void loadModelsForProvider(provider.id)
    }
  }

  const handleSelectPreset = (preset: ProviderPreset) => {
    testSeqRef.current += 1
    fetchSeqRef.current += 1
    activeContextKeyRef.current = `draft:${preset.id}`
    setTestingConnection(false)
    setFetchingRemoteModels(false)
    hydratedProviderIdRef.current = null
    setDraft({ presetId: preset.id, label: preset.label })
    setSelectedId(null)
    setForm(createFormFromPreset(preset))
    setShowApiKey(false)
    setFormError(null)
    setTestResult(null)
    setModelQuery('')
    setMobileDetailOpen(true)

    // Focus first field needing user input after render
    setTimeout(() => {
      if (!preset.defaultBaseUrl) {
        if (preset.id === 'custom-openai') {
          nameInputRef.current?.focus()
        } else {
          baseUrlInputRef.current?.focus()
        }
      } else if (preset.requiresApiKey) {
        apiKeyInputRef.current?.focus()
      } else {
        baseUrlInputRef.current?.focus()
      }
    }, 0)
  }

  const handleDiscardDraft = () => {
    testSeqRef.current += 1
    fetchSeqRef.current += 1
    setTestingConnection(false)
    setFetchingRemoteModels(false)
    setDraft(null)
    setTestResult(null)
    setFormError(null)
    const fallback = providers.find((p) => p.enabled) ?? providers[0]
    if (fallback) {
      hydratedProviderIdRef.current = fallback.id
      setSelectedId(fallback.id)
      setForm(createFormFromProvider(fallback))
      navigate(`/settings/providers/${fallback.id}`, { replace: true })
    } else {
      hydratedProviderIdRef.current = null
      setSelectedId(null)
      setForm(null)
      navigate('/settings/providers', { replace: true })
    }
  }

  const validateConnectionForm = (state: ConnectionFormState): string | null => {
    if (!state.name.trim()) return '服务商名称不能为空'
    if (state.name.trim().length > 100) return '服务商名称不能超过 100 个字符'
    if (!state.baseUrl.trim()) return '接口根地址 (Base URL) 不能为空'
    if (!/^https?:\/\//i.test(state.baseUrl.trim())) {
      return 'Base URL 必须以 http:// 或 https:// 开头'
    }
    const { hasErrors } = headerRowsToRecord(state.headerRows)
    if (hasErrors) return '自定义请求头存在校验错误，请展开高级连接设置修正'
    return null
  }

  const saveCurrentForm = async (): Promise<Provider | null> => {
    if (!form) return null
    const err = validateConnectionForm(form)
    if (err) {
      setFormError(err)
      showMessageAlert.error(err)
      return null
    }
    setFormError(null)
    setSavingProvider(true)

    try {
      const { record: extraHeaders } = headerRowsToRecord(form.headerRows)
      if (draft) {
        const created = await api.createProvider({
          name: form.name.trim(),
          type: form.type,
          baseUrl: form.baseUrl.trim(),
          apiKey: form.apiKeyInput.trim(),
          enabled: true,
          presetId: form.presetId,
          apiPathMode: form.apiPathMode,
          ...(Object.keys(extraHeaders).length > 0 ? { extraHeaders } : {}),
        })
        setProviders((prev) => [created, ...prev])
        setModelsByProvider((prev) => ({ ...prev, [created.id]: [] }))
        hydratedProviderIdRef.current = created.id
        setDraft(null)
        setSelectedId(created.id)
        setForm(createFormFromProvider(created))
        navigate(`/settings/providers/${created.id}`, { replace: true })
        showMessageAlert.success('服务商创建成功')
        return created
      }

      if (!selectedProvider) return null
      const updated = await api.updateProvider(selectedProvider.id, {
        name: form.name.trim(),
        type: form.type,
        baseUrl: form.baseUrl.trim(),
        ...(form.clearApiKey
          ? { clearApiKey: true }
          : form.apiKeyInput.trim()
            ? { apiKey: form.apiKeyInput.trim() }
            : {}),
        apiPathMode: form.apiPathMode,
        extraHeaders,
      })
      setProviders((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setForm(createFormFromProvider(updated))
      showMessageAlert.success('服务商配置已保存')
      return updated
    } catch (error) {
      console.error('Failed to save provider:', error)
      const message = error instanceof Error ? error.message : '保存服务商失败'
      setFormError(message)
      showMessageAlert.error(message)
      return null
    } finally {
      setSavingProvider(false)
    }
  }

  const handleToggleProviderEnabled = async (provider: Provider, nextEnabled: boolean) => {
    try {
      const updated = await api.updateProvider(provider.id, { enabled: nextEnabled })
      setProviders((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      if (!nextEnabled && defaultModelId) {
        const providerModels = modelsByProvider[provider.id] ?? []
        if (providerModels.some((m) => m.id === defaultModelId)) {
          const refreshed = await api.fetchDefaultModel().catch(() => ({ modelId: null }))
          setDefaultModelId(refreshed.modelId)
        }
      }
      showMessageAlert.success(nextEnabled ? `已启用 ${provider.name}` : `已停用 ${provider.name}`)
    } catch (error) {
      console.error('Failed to toggle provider enabled:', error)
      showMessageAlert.error('切换服务商启停状态失败')
    }
  }

  const handleTestDraftConnection = async () => {
    if (!form) return
    if (!form.baseUrl.trim() || !/^https?:\/\//i.test(form.baseUrl.trim())) {
      const msg = '请先输入有效的 http:// 或 https:// Base URL'
      setFormError(msg)
      showMessageAlert.error(msg)
      return
    }
    if (headerValidation.hasErrors) {
      const msg = '自定义请求头存在校验错误，请先修正'
      setFormError(msg)
      showMessageAlert.error(msg)
      return
    }
    setFormError(null)
    setTestingConnection(true)
    setTestResult(null)
    const reqSeq = ++testSeqRef.current
    const ctxKey = activeContextKeyRef.current
    const testedProviderId = selectedProvider?.id
    try {
      const result = await api.testDraftProvider({
        type: form.type,
        baseUrl: form.baseUrl.trim(),
        apiKey: form.clearApiKey ? '' : form.apiKeyInput.trim() || undefined,
        clearApiKey: form.clearApiKey || undefined,
        apiPathMode: form.apiPathMode,
        extraHeaders: headerValidation.record,
        providerId: testedProviderId,
      })
      if (reqSeq !== testSeqRef.current || ctxKey !== activeContextKeyRef.current) {
        return
      }
      setTestResult(result)
      if (testedProviderId) {
        setHealthByProvider((prev) => ({
          ...prev,
          [testedProviderId]: result.success ? 'ok' : 'error',
        }))
      }
    } catch (error) {
      if (reqSeq !== testSeqRef.current || ctxKey !== activeContextKeyRef.current) {
        return
      }
      const fallback: ProviderTestResult = {
        success: false,
        errorClass: 'unknown',
        message: error instanceof Error ? error.message : '连接探测失败',
      }
      setTestResult(fallback)
      if (testedProviderId) {
        setHealthByProvider((prev) => ({ ...prev, [testedProviderId]: 'error' }))
      }
    } finally {
      if (reqSeq === testSeqRef.current && ctxKey === activeContextKeyRef.current) {
        setTestingConnection(false)
      }
    }
  }

  // Remote models fetch (works in both saved and draft modes)
  const triggerFetchRemoteModels = async () => {
    if (!form) return
    if (!form.baseUrl.trim() || !/^https?:\/\//i.test(form.baseUrl.trim())) {
      const msg = '请先输入有效的 http:// 或 https:// Base URL 再拉取模型'
      setFormError(msg)
      showMessageAlert.error(msg)
      return
    }
    if (headerValidation.hasErrors) {
      const msg = '自定义请求头存在校验错误，请先修正'
      setFormError(msg)
      showMessageAlert.error(msg)
      return
    }

    const reqSeq = ++fetchSeqRef.current
    const ctxKey = activeContextKeyRef.current
    setFetchModalOpen(true)
    setFetchingRemoteModels(true)
    setRemoteModelsError(null)
    setRemoteModels([])

    try {
      const items =
        selectedProvider && !isDirty
          ? await api.fetchRemoteModels(selectedProvider.id)
          : await api.fetchRemoteModelsDraft({
              type: form.type,
              baseUrl: form.baseUrl.trim(),
              apiKey: form.clearApiKey ? '' : form.apiKeyInput.trim() || undefined,
              clearApiKey: form.clearApiKey || undefined,
              apiPathMode: form.apiPathMode,
              extraHeaders: headerValidation.record,
              providerId: selectedProvider?.id,
            })
      if (reqSeq !== fetchSeqRef.current || ctxKey !== activeContextKeyRef.current) {
        return
      }
      setRemoteModels(items)
    } catch (error) {
      if (reqSeq !== fetchSeqRef.current || ctxKey !== activeContextKeyRef.current) {
        return
      }
      setRemoteModelsError(error instanceof Error ? error.message : '拉取远端模型失败')
    } finally {
      if (reqSeq === fetchSeqRef.current && ctxKey === activeContextKeyRef.current) {
        setFetchingRemoteModels(false)
      }
    }
  }

  const handleConfirmBatchImport = async (selected: FetchedModelItem[]) => {
    if (selected.length === 0) return
    setImportingModels(true)
    try {
      // 草稿态导入前先校验并保存服务商，再调用批量导入接口
      let targetProvider = selectedProvider
      if (draft || !targetProvider) {
        targetProvider = await saveCurrentForm()
        if (!targetProvider) {
          return
        }
      }

      const result = await api.batchCreateModels(
        targetProvider.id,
        selected.map((item) => ({
          name: item.id,
          displayName: item.name !== item.id ? item.name : undefined,
          enabled: true,
        })),
      )

      setModelsByProvider((prev) => {
        const existing = prev[targetProvider!.id] ?? []
        return {
          ...prev,
          [targetProvider!.id]: [...result.created, ...existing],
        }
      })

      const summary =
        result.skipped.length > 0
          ? `已导入 ${result.created.length} 个模型，跳过 ${result.skipped.length} 个已存在项`
          : `已成功导入 ${result.created.length} 个模型`
      showMessageAlert.success(summary)
      setFetchModalOpen(false)
    } catch (error) {
      console.error('Batch import failed:', error)
      showMessageAlert.error(error instanceof Error ? error.message : '批量导入模型失败')
    } finally {
      setImportingModels(false)
    }
  }

  // Model CRUD & ops
  const handleModelSubmit = async (
    params: Omit<CreateModelParams, 'providerId'> | UpdateModelParams,
  ): Promise<boolean> => {
    let targetProvider = selectedProvider
    if (draft || !targetProvider) {
      targetProvider = await saveCurrentForm()
      if (!targetProvider) return false
    }

    try {
      if (modelModalMode === 'create') {
        const created = await api.createModel(
          targetProvider.id,
          params as Omit<CreateModelParams, 'providerId'>,
        )
        setModelsByProvider((prev) => ({
          ...prev,
          [targetProvider!.id]: [created, ...(prev[targetProvider!.id] ?? [])],
        }))
        showMessageAlert.success('模型创建成功')
      } else if (editingModel) {
        const updated = await api.updateModel(editingModel.id, params as UpdateModelParams)
        setModelsByProvider((prev) => ({
          ...prev,
          [targetProvider!.id]: (prev[targetProvider!.id] ?? []).map((m) =>
            m.id === updated.id ? updated : m,
          ),
        }))
        showMessageAlert.success('模型更新成功')
      }
      return true
    } catch (error) {
      console.error('Failed to save model:', error)
      showMessageAlert.error(error instanceof Error ? error.message : '保存模型失败')
      return false
    }
  }

  const handleModelUpdated = useCallback((updated: Model) => {
    setModelsByProvider((prev) => ({
      ...prev,
      [updated.providerId]: (prev[updated.providerId] ?? []).map((m) =>
        m.id === updated.id ? updated : m,
      ),
    }))
  }, [])

  const handleToggleModelEnabled = async (model: Model, nextEnabled: boolean) => {
    try {
      const updated = await api.updateModel(model.id, { enabled: nextEnabled })
      handleModelUpdated(updated)
      if (!nextEnabled && defaultModelId === model.id) {
        const refreshed = await api.fetchDefaultModel().catch(() => ({ modelId: null }))
        setDefaultModelId(refreshed.modelId)
      }
      showMessageAlert.success(nextEnabled ? `已启用 ${model.name}` : `已停用 ${model.name}`)
    } catch (error) {
      console.error('Failed to toggle model enabled:', error)
      showMessageAlert.error('切换模型启停状态失败')
    }
  }

  const handleSetDefaultModel = async (model: Model) => {
    try {
      const saved = await api.saveDefaultModel(model.id)
      setDefaultModelId(saved.modelId)
      showMessageAlert.success(`已将 ${model.displayName || model.name} 设为全局默认模型`)
    } catch (error) {
      console.error('Failed to set default model:', error)
      showMessageAlert.error(error instanceof Error ? error.message : '设置全局默认模型失败')
    }
  }

  const handleTestModelChat = async (model: Model) => {
    setTestingChatModelIds((prev) => new Set(prev).add(model.id))
    try {
      const result = await api.testModelChat(model.id)
      setChatTestResults((prev) => ({ ...prev, [model.id]: result }))
    } catch (error) {
      setChatTestResults((prev) => ({
        ...prev,
        [model.id]: {
          success: false,
          latencyMs: 0,
          errorClass: 'unknown',
          message: error instanceof Error ? error.message : '对话测试失败',
        },
      }))
    } finally {
      setTestingChatModelIds((prev) => {
        const next = new Set(prev)
        next.delete(model.id)
        return next
      })
    }
  }

  const handleConfirmDelete = async () => {
    if (!confirmTarget) return
    setDeletingTarget(true)
    try {
      if (confirmTarget.kind === 'provider') {
        const target = confirmTarget.provider
        await api.deleteProvider(target.id)
        const nextList = providers.filter((p) => p.id !== target.id)
        setProviders(nextList)
        setModelsByProvider((prev) => {
          const next = { ...prev }
          delete next[target.id]
          return next
        })
        if (defaultModelId && (modelsByProvider[target.id] ?? []).some((m) => m.id === defaultModelId)) {
          setDefaultModelId(null)
        }
        const nextSelected = nextList.find((p) => p.enabled) ?? nextList[0] ?? null
        hydratedProviderIdRef.current = nextSelected?.id ?? null
        setSelectedId(nextSelected?.id ?? null)
        setForm(nextSelected ? createFormFromProvider(nextSelected) : null)
        navigate(nextSelected ? `/settings/providers/${nextSelected.id}` : '/settings/providers', {
          replace: true,
        })
        showMessageAlert.success(`已删除服务商 ${target.name}`)
      } else {
        const target = confirmTarget.model
        await api.deleteModel(target.id)
        setModelsByProvider((prev) => ({
          ...prev,
          [target.providerId]: (prev[target.providerId] ?? []).filter((m) => m.id !== target.id),
        }))
        if (defaultModelId === target.id) {
          setDefaultModelId(null)
        }
        showMessageAlert.success(`已删除模型 ${target.name}`)
      }
      setConfirmTarget(null)
    } catch (error) {
      console.error('Failed to delete target:', error)
      showMessageAlert.error('删除失败')
    } finally {
      setDeletingTarget(false)
    }
  }

  // Filtered lists
  const filteredProviders = useMemo(() => {
    const keyword = providerQuery.trim().toLowerCase()
    if (!keyword) return providers
    return providers.filter(
      (p) =>
        p.name.toLowerCase().includes(keyword) ||
        p.baseUrl.toLowerCase().includes(keyword) ||
        p.type.toLowerCase().includes(keyword),
    )
  }, [providers, providerQuery])

  const filteredModels = useMemo(() => {
    const keyword = modelQuery.trim().toLowerCase()
    if (!keyword) return currentModels
    return currentModels.filter(
      (m) =>
        m.name.toLowerCase().includes(keyword) ||
        (m.displayName ?? '').toLowerCase().includes(keyword),
    )
  }, [currentModels, modelQuery])

  const currentEndpoints = useMemo(
    () =>
      form
        ? resolveProviderEndpoints(form.type, form.baseUrl, form.apiPathMode)
        : resolveProviderEndpoints('openai', '', 'auto'),
    [form],
  )

  // API Key 4-state status pill
  const activePreset = getProviderPreset(form?.presetId)
  const isKeyOptional = Boolean(
    form &&
      (form.type === 'ollama' ||
        activePreset?.requiresApiKey === false ||
        isLocalBaseUrl(form.baseUrl)),
  )
  const hasSavedApiKey = Boolean(selectedProvider?.apiKey)
  const enabledModelsCount = currentModels.filter((m) => m.enabled).length

  return (
    <div className="w-full h-full flex flex-col md:flex-row overflow-hidden">
      {/* ─── 左栏：Provider Master List ─── */}
      <section
        aria-label="模型服务列表"
        className={`${
          mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } w-full md:w-[240px] lg:w-[300px] xl:w-[320px] shrink-0 h-full bg-bg-primary border-r border-border-base flex-col overflow-hidden`}
      >
        <div className="shrink-0 p-4 border-b border-border-light flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold text-text-primary">模型服务</h1>
              <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-bg-tertiary text-text-secondary">
                {providers.length}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setImportExportModalOpen(true)}
                title="导入或导出服务商配置 JSON"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-border-base bg-bg-elevated text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                导入/导出
              </button>
              <button
                type="button"
                onClick={() => setPresetModalOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-primary-500 text-text-inverse hover:bg-primary-600 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                添加
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-text-tertiary absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={providerQuery}
              onChange={(e) => setProviderQuery(e.target.value)}
              placeholder="搜索服务商名称或地址..."
              aria-label="搜索服务商"
              className="w-full pl-8 pr-3 py-1.5 text-xs text-text-primary bg-bg-elevated border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2">
          {/* 新建草稿占位项 */}
          {draft && form && (
            <div
              role="button"
              tabIndex={0}
              onClick={() => setMobileDetailOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setMobileDetailOpen(true)
              }}
              className="p-3 rounded-xl border border-dashed border-primary-400 bg-bg-elevated border-l-[3px] border-l-primary-500 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-primary-50 text-primary-600 text-xs font-semibold flex items-center justify-center shrink-0">
                  {getProviderAbbr({ name: form.name || draft.label, presetId: draft.presetId })}
                </span>
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-medium text-text-primary truncate">
                    {form.name.trim() || draft.label}
                  </span>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="px-1.5 py-0.5 text-[10px] rounded-full border border-primary-200 bg-primary-50 text-primary-600 font-medium">
                      新建草稿
                    </span>
                    <ProviderTypeBadge type={form.type} />
                  </div>
                </div>
              </div>
            </div>
          )}

          {loadingProviders ? (
            <div className="py-8 text-center text-xs text-text-tertiary">加载服务商列表...</div>
          ) : providers.length === 0 && !draft ? (
            <div className="py-10 px-3 text-center text-xs text-text-tertiary">
              尚未添加任何模型服务商，请点击上方「+ 添加」开始配置。
            </div>
          ) : filteredProviders.length === 0 && !draft ? (
            <div className="py-8 px-3 text-center flex flex-col items-center gap-2">
              <span className="text-xs text-text-tertiary">没有匹配「{providerQuery}」的服务商</span>
              <button
                type="button"
                onClick={() => setProviderQuery('')}
                className="text-xs text-primary-600 hover:text-primary-700 font-medium"
              >
                清除过滤
              </button>
            </div>
          ) : (
            filteredProviders.map((provider) => {
              const isSelected = !draft && provider.id === selectedProvider?.id
              const models = modelsByProvider[provider.id]
              const enabledCount = models ? models.filter((m) => m.enabled).length : null
              const health: HealthStatus = provider.enabled
                ? healthByProvider[provider.id] ?? 'idle'
                : 'idle'
              const healthDotClass =
                health === 'ok'
                  ? 'bg-success'
                  : health === 'error'
                    ? 'bg-error'
                    : 'bg-border-dark'

              return (
                <div
                  key={provider.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectProvider(provider)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      handleSelectProvider(provider)
                    }
                  }}
                  className={`p-3 rounded-xl border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-bg-elevated border-primary-400 border-l-[3px] border-l-primary-500 shadow-xs'
                      : 'bg-transparent border-border-light hover:bg-bg-elevated/70 hover:border-border-base'
                  } ${provider.enabled ? '' : 'opacity-65'}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative shrink-0">
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-semibold ${getProviderAvatarClass(
                          provider.type,
                        )}`}
                      >
                        {getProviderAbbr(provider)}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`w-2.5 h-2.5 rounded-full border-2 border-bg-elevated absolute -right-0.5 -bottom-0.5 ${healthDotClass}`}
                      />
                    </div>

                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-medium text-text-primary truncate">
                          {provider.name}
                        </span>
                        {isSelected && isDirty && (
                          <span
                            title="有未保存修改"
                            className="w-2 h-2 rounded-full bg-warning shrink-0"
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-text-tertiary">
                        <ProviderTypeBadge type={provider.type} />
                        {models && (
                          <span className="truncate">
                            · {enabledCount}/{models.length} 启用
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <Switch
                    value={provider.enabled}
                    tone="primary"
                    stopPropagation
                    ariaLabel={`启用或停用 ${provider.name}`}
                    onValueChange={(next) => {
                      void handleToggleProviderEnabled(provider, next)
                    }}
                  />
                </div>
              )
            })
          )}
        </div>
      </section>

      {/* ─── 右栏：Provider Detail Workbench ─── */}
      <section
        aria-label="服务商配置与模型工作台"
        className={`${
          mobileDetailOpen ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 h-full overflow-y-auto p-6 bg-bg-elevated flex-col gap-5`}
      >
        {/* 移动端返回按钮 */}
        <div className="md:hidden">
          <button
            type="button"
            onClick={() => setMobileDetailOpen(false)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-sm text-text-secondary hover:text-text-primary rounded-lg hover:bg-bg-hover transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            返回服务商列表
          </button>
        </div>

        {!form ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="max-w-md w-full rounded-2xl border-2 border-dashed border-border-dark bg-bg-primary p-8 flex flex-col items-center text-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-primary-50 text-primary-600 flex items-center justify-center">
                <Server className="w-6 h-6" />
              </div>
              <div className="flex flex-col gap-1">
                <h2 className="text-base font-semibold text-text-primary">
                  配置你的第一个模型服务商
                </h2>
                <p className="text-xs text-text-secondary leading-relaxed">
                  内置 OpenAI、DeepSeek、智谱 GLM、通义千问、Gemini、Ollama、LM Studio 等 11 项主流预设，支持实时路径预览与保存前连通探测。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPresetModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-primary-500 text-text-inverse hover:bg-primary-600 transition-colors"
              >
                <Plus className="w-4 h-4" />
                添加服务商
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* ─── 上半区：内联连接配置卡片（shrink-0 严防 Flex 裁切底栏） ─── */}
            <div
              data-testid="provider-connection-card"
              className="shrink-0 rounded-xl border border-border-base bg-bg-primary overflow-hidden flex flex-col"
            >
              {/* 卡片头部 */}
              <div className="px-5 py-3.5 border-b border-border-light flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-semibold shrink-0 ${getProviderAvatarClass(
                      form.type,
                    )}`}
                  >
                    {getProviderAbbr({ name: form.name || 'AI', presetId: form.presetId })}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <h2 className="text-base font-semibold text-text-primary truncate">
                      {form.name.trim() || (draft ? draft.label : '未命名服务商')}
                    </h2>
                    <span className="px-2 py-0.5 text-[11px] font-mono rounded bg-bg-tertiary text-text-tertiary">
                      {draft ? '新建草稿' : `/settings/providers/${selectedProvider?.id ?? ''}`}
                    </span>
                    {isDirty && (
                      <span className="px-2 py-0.5 text-[11px] font-medium rounded-full border border-warning-light bg-warning/10 text-warning-dark">
                        ● 未保存修改
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {selectedProvider && !draft && (
                    <>
                      <label className="inline-flex items-center gap-2 text-xs text-text-secondary">
                        <span>启用服务</span>
                        <Switch
                          value={selectedProvider.enabled}
                          tone="primary"
                          ariaLabel="启用服务"
                          onValueChange={(next) => {
                            void handleToggleProviderEnabled(selectedProvider, next)
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmTarget({ kind: 'provider', provider: selectedProvider })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-error-light bg-error/10 text-error-dark hover:bg-error/15 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        删除
                      </button>
                    </>
                  )}
                  {draft && (
                    <button
                      type="button"
                      onClick={handleDiscardDraft}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-border-base bg-bg-elevated text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
                    >
                      放弃草稿
                    </button>
                  )}
                </div>
              </div>

              {/* 表单主体 */}
              <div className="p-5 flex flex-col gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-text-secondary">
                    <span>
                      服务商名称 <span className="text-error">*</span>
                    </span>
                    <input
                      ref={nameInputRef}
                      type="text"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="例如：OpenAI Official"
                      className="px-3 py-2 text-sm font-normal text-text-primary bg-bg-elevated border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs font-medium text-text-secondary">
                    <span>
                      协议类型 <span className="text-error">*</span>
                    </span>
                    <select
                      aria-label="协议类型"
                      value={form.type}
                      onChange={(e) =>
                        setForm({ ...form, type: e.target.value as ProviderType })
                      }
                      className="px-3 py-2 text-sm font-normal text-text-primary bg-bg-elevated border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    >
                      <option value="openai">OpenAI 兼容 (openai)</option>
                      <option value="anthropic">Anthropic 原生 (anthropic)</option>
                      <option value="gemini">Google Gemini 原生 (gemini)</option>
                      <option value="ollama">Ollama 原生 (ollama)</option>
                    </select>
                    <span
                      data-testid="protocol-helper-text"
                      className="text-[11px] font-normal text-text-tertiary leading-relaxed"
                    >
                      {PROTOCOL_HELPER_TEXT[form.type]}
                    </span>
                  </label>
                </div>

                {/* API Key 四态明确反馈 */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="provider-api-key-input"
                      className="text-xs font-medium text-text-secondary"
                    >
                      API Key
                    </label>
                    {form.clearApiKey ? (
                      <span
                        data-testid="api-key-status-pill"
                        className="px-2 py-0.5 text-[11px] font-medium rounded-full border border-warning-light bg-warning/10 text-warning-dark"
                      >
                        待清空（保存后移除已有密钥）
                      </span>
                    ) : hasSavedApiKey && selectedProvider ? (
                      <span
                        data-testid="api-key-status-pill"
                        className="px-2 py-0.5 text-[11px] font-medium rounded-full border border-success-light bg-success/10 text-success-dark font-mono"
                      >
                        已配置 ({selectedProvider.apiKey})
                      </span>
                    ) : isKeyOptional ? (
                      <span
                        data-testid="api-key-status-pill"
                        className="px-2 py-0.5 text-[11px] font-medium rounded-full border border-border-base bg-bg-tertiary text-text-secondary"
                      >
                        未配置（本地/免鉴权服务可留空）
                      </span>
                    ) : (
                      <span
                        data-testid="api-key-status-pill"
                        className="px-2 py-0.5 text-[11px] font-medium rounded-full border border-warning-light bg-warning/10 text-warning-dark"
                      >
                        未配置
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input
                        id="provider-api-key-input"
                        ref={apiKeyInputRef}
                        type={showApiKey ? 'text' : 'password'}
                        value={form.apiKeyInput}
                        disabled={form.clearApiKey}
                        onChange={(e) =>
                          setForm({ ...form, apiKeyInput: e.target.value, clearApiKey: false })
                        }
                        placeholder={
                          form.clearApiKey
                            ? '已标记清空，点击保存生效'
                            : hasSavedApiKey
                              ? '留空保持现有密钥不变，输入新值可覆盖'
                              : isKeyOptional
                                ? '本地/免鉴权服务可留空'
                                : API_KEY_PLACEHOLDER[form.type]
                        }
                        className="w-full pl-3 pr-9 py-2 text-sm font-mono text-text-primary bg-bg-elevated border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:opacity-55"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((prev) => !prev)}
                        aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary"
                      >
                        {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {hasSavedApiKey && !form.clearApiKey && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, apiKeyInput: '', clearApiKey: true })}
                        className="px-3 py-2 text-xs rounded-lg border border-border-base bg-bg-elevated text-text-primary hover:bg-bg-hover transition-colors shrink-0"
                      >
                        清空 Key
                      </button>
                    )}
                    {form.clearApiKey && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, clearApiKey: false })}
                        className="px-3 py-2 text-xs rounded-lg border border-border-base bg-bg-elevated text-primary-600 hover:bg-bg-hover transition-colors shrink-0"
                      >
                        撤销清空
                      </button>
                    )}
                  </div>
                </div>

                {/* Base URL + 实时最终请求地址预览 */}
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-text-secondary">
                    <span>
                      接口根地址 (Base URL) <span className="text-error">*</span>
                    </span>
                    <input
                      ref={baseUrlInputRef}
                      type="text"
                      value={form.baseUrl}
                      onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                      placeholder={BASE_URL_PLACEHOLDER[form.type]}
                      className="px-3 py-2 text-sm font-mono font-normal text-text-primary bg-bg-elevated border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    />
                  </label>

                  <EndpointPreviewBox
                    type={form.type}
                    baseUrl={form.baseUrl}
                    apiPathMode={form.apiPathMode}
                  />
                </div>

                {/* 高级连接设置（路径模式 + 自定义请求头） */}
                <ExtraHeadersEditor
                  type={form.type}
                  apiPathMode={form.apiPathMode}
                  onApiPathModeChange={(mode) => setForm({ ...form, apiPathMode: mode })}
                  rows={form.headerRows}
                  onRowsChange={(rows) => setForm({ ...form, headerRows: rows })}
                />

                {formError && (
                  <div className="rounded-lg border border-error-light bg-error/10 px-3 py-2 text-xs text-error-dark">
                    {formError}
                  </div>
                )}
              </div>

              {/* 卡片操作底栏：测试连通 + 诊断条 + 重置/保存 */}
              <div className="px-5 py-3 border-t border-border-light bg-bg-secondary/70 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    disabled={testingConnection || !form.baseUrl.trim()}
                    onClick={() => {
                      void handleTestDraftConnection()
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-border-base bg-bg-elevated text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-50"
                  >
                    <Zap className="w-3.5 h-3.5 text-primary-500" />
                    {testingConnection ? '探测中...' : '测试连通'}
                  </button>

                  {testResult && (
                    <span
                      data-testid="connection-test-result"
                      className={`px-3 py-1 text-xs rounded-lg border ${
                        testResult.success
                          ? 'border-success-light bg-success/10 text-success-dark'
                          : 'border-error-light bg-error/10 text-error-dark'
                      }`}
                    >
                      {testResult.success
                        ? `✓ ${testResult.latencyMs ?? 0} ms · 连通正常${
                            testResult.modelCount !== undefined
                              ? `（远端返回 ${testResult.modelCount} 个模型）`
                              : ''
                          }`
                        : formatTestErrorMessage(testResult, form.baseUrl)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!isDirty || savingProvider}
                    onClick={() => {
                      if (draft) {
                        handleDiscardDraft()
                      } else if (selectedProvider) {
                        setForm(createFormFromProvider(selectedProvider))
                        setFormError(null)
                      }
                    }}
                    className="px-3.5 py-1.5 text-xs rounded-lg border border-border-base bg-bg-elevated text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-45"
                  >
                    重置修改
                  </button>
                  <button
                    type="button"
                    disabled={!isDirty || savingProvider || headerValidation.hasErrors}
                    onClick={() => {
                      void saveCurrentForm()
                    }}
                    className="px-4 py-1.5 text-xs font-medium rounded-lg bg-primary-500 text-text-inverse hover:bg-primary-600 transition-colors disabled:opacity-45"
                  >
                    {savingProvider ? '保存中…' : draft ? '创建服务商' : '保存配置'}
                  </button>
                </div>
              </div>
            </div>

            {/* ─── 下半区：模型管理同屏区 ─── */}
            <div className="flex flex-col gap-3">
              {/* 服务商停用级联警示条 */}
              {!draft && selectedProvider && !selectedProvider.enabled && (
                <div
                  data-testid="disabled-provider-banner"
                  className="rounded-lg border border-warning-light bg-warning/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-warning-dark"
                >
                  <span>
                    当前服务商处于停用状态，其下属模型不会出现在聊天页顶部选择器中。
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void handleToggleProviderEnabled(selectedProvider, true)
                    }}
                    className="px-2.5 py-1 rounded-md border border-warning-light bg-bg-elevated text-warning-dark font-medium hover:bg-bg-hover transition-colors"
                  >
                    立即启用
                  </button>
                </div>
              )}

              {/* 模型区顶栏 */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[200px]">
                  <h3 className="text-sm font-semibold text-text-primary">模型列表</h3>
                  <span className="px-2 py-0.5 text-xs rounded-full bg-bg-tertiary text-text-secondary">
                    {enabledModelsCount}/{currentModels.length} 启用
                  </span>
                  <div className="relative flex-1 max-w-xs min-w-[160px]">
                    <Search className="w-3.5 h-3.5 text-text-tertiary absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={modelQuery}
                      onChange={(e) => setModelQuery(e.target.value)}
                      placeholder="筛选模型标识或显示名称..."
                      aria-label="筛选模型"
                      className="w-full pl-8 pr-3 py-1.5 text-xs text-text-primary bg-bg-primary border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      void triggerFetchRemoteModels()
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-primary-500 text-text-inverse hover:bg-primary-600 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    从服务商拉取模型
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingModel(undefined)
                      setModelModalMode('create')
                      setModelModalOpen(true)
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg border border-border-base bg-bg-primary text-text-primary hover:bg-bg-hover transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    手动添加
                  </button>
                </div>
              </div>

              {/* 模型列表主体 */}
              {draft ? (
                <div className="rounded-xl border border-dashed border-border-base bg-bg-primary p-6 text-center text-xs text-text-secondary">
                  可直接点击右上角「从服务商拉取模型」预览远端模型列表（确认批量导入时将自动先保存当前草稿服务商），或先点「创建服务商」。
                </div>
              ) : loadingModelsFor === selectedProvider?.id ? (
                <div className="py-6 text-center text-xs text-text-tertiary">加载模型列表中...</div>
              ) : filteredModels.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border-base bg-bg-primary p-6 text-center text-xs text-text-secondary">
                  {currentModels.length === 0
                    ? '暂无模型。点击「从服务商拉取模型」一键批量导入，或点「+ 手动添加」。'
                    : `未找到匹配「${modelQuery}」的模型。`}
                </div>
              ) : (
                <div className="rounded-xl border border-border-base bg-bg-primary divide-y divide-border-light overflow-hidden">
                  {filteredModels.map((model) => {
                    const isDefault = defaultModelId === model.id
                    const isTestingChat = testingChatModelIds.has(model.id)
                    const chatResult = chatTestResults[model.id]
                    const canSetDefault =
                      Boolean(selectedProvider?.enabled) && model.enabled && !isDefault

                    return (
                      <div
                        key={model.id}
                        className={`px-4 py-3 flex flex-col gap-2 transition-colors hover:bg-bg-elevated/60 ${
                          model.enabled ? '' : 'opacity-65'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="text-sm font-mono font-medium text-text-primary truncate">
                              {model.name}
                            </span>
                            {model.displayName && (
                              <span className="text-xs text-text-secondary">
                                ({model.displayName})
                              </span>
                            )}
                            {isDefault && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-full border border-warning-light bg-warning/10 text-warning-dark">
                                <Star className="w-3 h-3 fill-current" />
                                全局默认
                              </span>
                            )}
                            <VisionTag capabilities={model.capabilities} />
                            {(model.contextWindow || model.maxOutputTokens) && (
                              <span className="px-2 py-0.5 text-[11px] font-mono rounded bg-bg-tertiary text-text-tertiary">
                                {[
                                  model.contextWindow
                                    ? `${formatTokenCount(model.contextWindow)} ctx`
                                    : null,
                                  model.maxOutputTokens
                                    ? `${formatTokenCount(model.maxOutputTokens)} out`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {canSetDefault && (
                              <button
                                type="button"
                                onClick={() => {
                                  void handleSetDefaultModel(model)
                                }}
                                className="px-2.5 py-1 text-xs rounded-lg text-text-secondary hover:text-primary-600 hover:bg-bg-hover transition-colors"
                              >
                                设为默认
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isTestingChat}
                              onClick={() => {
                                void handleTestModelChat(model)
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-border-base bg-bg-elevated text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-50"
                            >
                              <MessageSquare className="w-3 h-3" />
                              {isTestingChat ? '测试中...' : '对话测试'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingModel(model)
                                setModelModalMode('edit')
                                setModelModalOpen(true)
                              }}
                              className="px-2.5 py-1 text-xs rounded-lg border border-border-base bg-bg-elevated text-text-primary hover:bg-bg-hover transition-colors"
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmTarget({ kind: 'model', model })}
                              className="px-2.5 py-1 text-xs rounded-lg border border-error-light bg-error/10 text-error-dark hover:bg-error/15 transition-colors"
                            >
                              删除
                            </button>
                            <Switch
                              value={model.enabled}
                              tone="primary"
                              ariaLabel={`启用或停用模型 ${model.name}`}
                              onValueChange={(next) => {
                                void handleToggleModelEnabled(model, next)
                              }}
                            />
                          </div>
                        </div>

                        {/* 行内对话冒烟测试结果气泡 */}
                        {chatResult && (
                          <div
                            data-testid={`test-chat-result-${model.id}`}
                            className={`rounded-lg border px-3 py-1.5 text-xs flex items-center justify-between gap-2 ${
                              chatResult.success
                                ? 'border-success-light bg-success/10 text-success-dark'
                                : 'border-error-light bg-error/10 text-error-dark'
                            }`}
                          >
                            <span className="truncate">
                              {chatResult.success
                                ? `✓ ${chatResult.latencyMs} ms · 回复预览：“${chatResult.replyPreview ?? ''}”`
                                : `✕ ${chatResult.latencyMs} ms · ${chatResult.message || '对话测试失败'}`}
                            </span>
                            <button
                              type="button"
                              aria-label="关闭测试结果"
                              onClick={() => {
                                setChatTestResults((prev) => {
                                  const next = { ...prev }
                                  delete next[model.id]
                                  return next
                                })
                              }}
                              className="p-0.5 rounded hover:bg-bg-hover/60 shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* ─── 受控弹窗区 ─── */}
      <PresetPickerModal
        open={presetModalOpen}
        onOpenChange={setPresetModalOpen}
        onSelect={handleSelectPreset}
      />

      <ConfigImportExportModal
        open={importExportModalOpen}
        onOpenChange={setImportExportModalOpen}
        providerCount={providers.length}
        onImported={loadInitialData}
      />

      <FetchModelsModal
        open={fetchModalOpen}
        onOpenChange={setFetchModalOpen}
        providerName={form?.name.trim() || draft?.label || selectedProvider?.name || ''}
        modelsUrl={currentEndpoints.modelsUrl}
        loading={fetchingRemoteModels}
        error={remoteModelsError}
        items={remoteModels}
        importing={importingModels}
        onRetry={() => {
          void triggerFetchRemoteModels()
        }}
        onConfirmImport={handleConfirmBatchImport}
      />

      <ModelFormModal
        open={modelModalOpen}
        onOpenChange={setModelModalOpen}
        mode={modelModalMode}
        model={editingModel}
        onSubmit={handleModelSubmit}
        onModelUpdated={handleModelUpdated}
      />

      <ConfirmModal
        open={confirmTarget !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmTarget(null)
        }}
        title={confirmTarget?.kind === 'provider' ? '删除模型服务商' : '删除模型'}
        description={
          confirmTarget?.kind === 'provider'
            ? `确定要删除服务商「${confirmTarget.provider.name}」吗？此操作不可恢复。`
            : confirmTarget?.kind === 'model'
              ? `确定要删除模型「${confirmTarget.model.name}」吗？此操作不可恢复。`
              : ''
        }
        detail={
          confirmTarget?.kind === 'provider'
            ? `将同时级联删除该服务商下属的 ${(modelsByProvider[confirmTarget.provider.id] ?? []).length} 个模型；已绑定相关模型的历史会话会自动解绑，消息记录保持完整。`
            : '若历史会话引用了该模型，会话会自动解绑，消息记录保持完整。'
        }
        loading={deletingTarget}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}

/**
 * 正向能力 tag（只标「有什么」）：仅 vision=yes 时渲染「视觉」，
 * 来源与探测时间放 tooltip；不支持/未知在行内不显示（详情收口于 ModelFormModal）。
 */
function VisionTag({ capabilities }: { capabilities?: ModelCapabilities }) {
  const info = describeVisionCapability(capabilities)
  if (info.vision !== 'yes') return null
  const probedAt = capabilities?.probedAt
  const title = probedAt
    ? `图片输入：${info.label} · 更新于 ${getRelativeTime(probedAt)}（可在编辑中改判）`
    : `图片输入：${info.label}（可在编辑中改判）`
  return (
    <span
      title={title}
      className="px-2 py-0.5 text-[11px] rounded-full border border-primary-200 bg-primary-50 text-primary-600 font-medium"
    >
      视觉
    </span>
  )
}
