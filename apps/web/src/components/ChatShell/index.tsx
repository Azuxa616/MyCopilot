// ChatShell - Chat interface
// Contains message input area and conversation display area

import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
// Components
import Sender from '../Sender'
import EmptyChatView from './EmptyChatView'
import LoadingChatView from './LoadingChatView'
import MessageList from './MessageList'
// Hooks
import { useMessageVirtualizer } from './hooks/useMessageVirtualizer'
import { useAutoScroll } from './hooks/useAutoScroll'
import { useMessageRegenerate } from './hooks/useMessageRegenerate'
import { useJobStream, TERMINAL_JOB_STATUSES } from './hooks/useJobStream'
// Store
import { useSessionStore } from '../../store/sessionStore'
import { useConfigStore } from '../../store/configStore'
import { NEW_SESSION_SENTINEL } from '../../store/sessionStore'
// Layout
import { useMobileDrawer } from '../../views/mobileDrawerContext'
// Utils
import { attachTimelines, asTimelineMessages } from '../../utils/timeline'
// API
import { api } from '../../api'
import type { Model, Provider } from '@my-copilot/shared'
import { showMessageAlert } from '../common/Alert/alertUtils'
// Assets
import IconMenu from '../../assets/icon/menu.svg?react'

export default function ChatShell() {
  const { openMobileDrawer } = useMobileDrawer()
  const selectedSessionId = useSessionStore((state) => state.selectedSessionId)
  const currentSession = useSessionStore((state) => state.currentSession)
  const messagesCache = useSessionStore((state) => state.messagesCache)
  const isLoadingMessages = useSessionStore((state) => state.isLoadingMessages)
  const loadSessionMessages = useSessionStore((state) => state.loadSessionMessages)
  const updateSession = useSessionStore((state) => state.updateSession)
  const pendingModelId = useSessionStore((state) => state.pendingModelId)
  const setPendingModelId = useSessionStore((state) => state.setPendingModelId)
  const activeJobId = useSessionStore((state) => state.activeJobId)
  const setActiveJobId = useSessionStore((state) => state.setActiveJobId)

  // Get messages for current session from cache, grouped into "timeline +
  // final answer" per assistant turn:
  //  - intermediate rounds (assistant with toolCalls, role='tool' results) are
  //    folded into a timeline attached to the terminal assistant message
  //    (rebuilt from DB rows after refresh; live timeline preserved as-is)
  //  - the terminal assistant message keeps only the final answer as content
  const messages = useMemo(
    () =>
      selectedSessionId
        ? attachTimelines(asTimelineMessages(messagesCache[selectedSessionId] || []))
        : [],
    [messagesCache, selectedSessionId],
  )

  // Chat content scroll container
  const messagesContainerRef = useRef<HTMLDivElement | null>(null)

  // Virtual scroller
  const virtualizer = useMessageVirtualizer({
    messages,
    containerRef: messagesContainerRef,
  })

  // Auto-scroll logic
  useAutoScroll({
    messagesLength: messages.length,
    sessionId: currentSession?.id,
    virtualizer,
    containerRef: messagesContainerRef,
  })

  // Message regeneration logic
  const { handleRegenerate } = useMessageRegenerate()

  // Background job progress (async send mode) — subscribes via SSE while activeJobId is set.
  const { job, isConnected, error } = useJobStream(activeJobId)

  // Model selector state
  const [allModels, setAllModels] = useState<Model[]>([])
  const [providersMap, setProvidersMap] = useState<Record<string, Provider>>({})
  const [isLoadingModels, setIsLoadingModels] = useState(false)

  const authToken = useConfigStore((state) => state.authToken)

  const loadModels = useCallback(async () => {
    setIsLoadingModels(true)
    try {
      // demo 角色（DEMO_TOKEN）访问 /api/providers 会返回 403；模型列表是聊天的关键路径，
      // 不能因 providers 拉取失败而整体失败——失败时降级为空列表，下拉框仅显示模型名。
      const [models, providers] = await Promise.all([
        api.fetchAllModels(),
        api.fetchProviders().catch(() => [] as Provider[]),
      ])
      setAllModels(models)
      const map: Record<string, Provider> = {}
      for (const p of providers) {
        map[p.id] = p
      }
      setProvidersMap(map)
    } catch (error) {
      console.error('Failed to load models:', error)
    } finally {
      setIsLoadingModels(false)
    }
  }, [])

  // Load models when authToken becomes available (same pattern as Layout session loading).
  // On first visit, authToken is null on mount → loadModels would fail. After token entry,
  // this effect re-fires and populates the model dropdown.
  useEffect(() => {
    if (!authToken) return
    loadModels()
  }, [authToken, loadModels])

  // Auto-select first model when models load and no model is selected
  useEffect(() => {
    if (allModels.length > 0 && !currentSession?.modelId && !pendingModelId) {
      const firstModelId = allModels[0].id
      if (selectedSessionId === NEW_SESSION_SENTINEL) {
        setPendingModelId(firstModelId)
      } else if (selectedSessionId) {
        updateSession(selectedSessionId, { modelId: firstModelId })
      }
    }
  }, [allModels, currentSession?.modelId, pendingModelId, selectedSessionId, setPendingModelId, updateSession])

  // Effective model ID: pending for new session, bound model for existing session
  const effectiveModelId = selectedSessionId === NEW_SESSION_SENTINEL
    ? pendingModelId
    : currentSession?.modelId

  const handleModelChange = async (modelId: string) => {
    try {
      if (selectedSessionId === NEW_SESSION_SENTINEL) {
        setPendingModelId(modelId || null)
      } else if (selectedSessionId) {
        await updateSession(selectedSessionId, { modelId: modelId || null })
      }
    } catch (error) {
      console.error('Failed to update session model:', error)
      showMessageAlert.error('切换模型失败')
    }
  }

  // Load messages when selected session changes (skip pending session)
  useEffect(() => {
    if (selectedSessionId && selectedSessionId !== NEW_SESSION_SENTINEL && !currentSession) {
      loadSessionMessages(selectedSessionId)
    }
  }, [selectedSessionId, currentSession, loadSessionMessages])

  // 页面刷新或切换会话：从 pending 审批还原提问/确认，重连本 Run 的事件缓冲。
  // 仅依赖 currentSession?.id 与 authToken，避免流式创建/更新会话对象引用时误触发重连。
  const currentSessionId = currentSession?.id
  useEffect(() => {
    if (!currentSessionId || !authToken) return
    const ac = new AbortController()
    void useSessionStore.getState().restoreSessionLiveState(currentSessionId, ac.signal)
    return () => {
      ac.abort()
    }
  }, [currentSessionId, authToken])

  // When the background job reaches a terminal state, refresh the session's
  // messages from the server and clear the active job id. The cache is dropped
  // first because sendMessage added a placeholder assistant message; without
  // invalidation, loadSessionMessages would short-circuit on the stale cache.
  useEffect(() => {
    if (!job || !TERMINAL_JOB_STATUSES.includes(job.status)) return
    if (selectedSessionId && selectedSessionId !== NEW_SESSION_SENTINEL) {
      useSessionStore.setState((state) => {
        const nextCache = { ...state.messagesCache }
        delete nextCache[selectedSessionId]
        return { messagesCache: nextCache }
      })
      loadSessionMessages(selectedSessionId)
    }
    setActiveJobId(null)
  }, [job, selectedSessionId, loadSessionMessages, setActiveJobId])

  const hasNoModel = selectedSessionId === NEW_SESSION_SENTINEL
    ? !pendingModelId
    : !!currentSession && currentSession.modelId === null

  // Status text for the background job progress bar.
  const jobStatusText = error
    ? '连接异常，重试中...'
    : !isConnected
      ? '连接中...'
      : !job
        ? '处理中...'
        : job.status === 'pending'
          ? '排队中...'
          : job.status === 'running'
            ? '处理中...'
            : job.status === 'done'
              ? '已完成'
              : job.status === 'failed'
                ? '处理失败'
                : job.status === 'cancelled'
                  ? '已取消'
                  : '处理中...'

  return (
    <div className="flex flex-col h-full w-full">
      {/* Model selector bar */}
      <div className="shrink-0 border-b border-border-base bg-bg-elevated">
        <div className="chat-surface flex items-center gap-3 py-2">
          <button
            type="button"
            onClick={openMobileDrawer}
            className="md:hidden shrink-0 p-1.5 -ml-1 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
            aria-label="打开会话侧栏"
          >
            <IconMenu className="w-5 h-5" />
          </button>
          <span className="text-sm text-text-secondary shrink-0">模型</span>
          {isLoadingModels ? (
            <span className="text-sm text-text-tertiary">加载中...</span>
          ) : (
            <select
              value={effectiveModelId || ''}
              onChange={(e) => handleModelChange(e.target.value)}
              className="flex-1 min-w-0 max-w-xs px-3 py-1.5 text-sm text-text-primary bg-bg-primary border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-all"
            >
              <option value="">请选择模型</option>
              {allModels.map((model) => {
                const provider = providersMap[model.providerId]
                const label = provider
                  ? `${provider.name} / ${model.displayName || model.name}`
                  : model.displayName || model.name
                return (
                  <option key={model.id} value={model.id}>
                    {label}
                  </option>
                )
              })}
            </select>
          )}
        </div>
      </div>

      {/* Background job progress bar (async send mode) */}
      {activeJobId && (
        <div className="shrink-0 border-b border-border-base bg-primary-50">
          <div className="chat-surface flex items-center gap-2 py-2 text-sm text-primary-700">
            <span className="inline-block w-3.5 h-3.5 border-2 border-primary-500 border-t-transparent rounded-full animate-spin shrink-0" />
            <span>{jobStatusText}</span>
          </div>
        </div>
      )}

      {/* Content area */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {!selectedSessionId || !currentSession || messages.length === 0 ? (
          <div className="chat-surface flex h-full flex-col">
            {hasNoModel && (
              <div className="-mx-3 sm:-mx-4 md:-mx-6 shrink-0 px-3 sm:px-4 md:px-6 py-3 bg-warning-50 border-b border-warning-200 text-sm text-warning-700">
                {selectedSessionId === NEW_SESSION_SENTINEL
                  ? '请先选择模型再开始对话，或前往配置'
                  : '当前 session 未绑定模型，请选择或'}
                <a href="/settings/providers" className="underline font-medium ml-1" onClick={(e) => { e.preventDefault(); window.location.href = '/settings/providers'; }}>
                  前往配置
                </a>
              </div>
            )}
            <EmptyChatView />
          </div>
        ) : isLoadingMessages ? (
          <LoadingChatView />
        ) : (
          <div className="chat-surface flex h-full flex-col gap-4 pb-3 md:gap-6 md:pb-6">
            {hasNoModel && (
              <div className="-mx-3 sm:-mx-4 md:-mx-6 shrink-0 px-3 sm:px-4 md:px-6 py-3 bg-warning-50 border-b border-warning-200 text-sm text-warning-700">
                当前 session 未绑定模型，请选择或
                <a href="/settings/providers" className="underline font-medium ml-1" onClick={(e) => { e.preventDefault(); window.location.href = '/settings/providers'; }}>
                  前往配置
                </a>
              </div>
            )}
            <MessageList
              messages={messages}
              virtualizer={virtualizer}
              containerRef={messagesContainerRef}
              onRegenerate={handleRegenerate}
            />
            <div className="shrink-0">
              <Sender />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
