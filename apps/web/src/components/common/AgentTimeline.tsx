// AgentTimeline - assistant 消息的「过程时间线」渲染
// 设计参考：ChatGPT "Thought for Xs" 折叠胶囊 / claude.ai 流式思考折叠区 /
// Cursor 工具卡片。思考（reasoning）、每轮前导文本（lead）、工具调用（tool）
// 统一为时间线条目：流式时活跃条目默认展开实时滚动，完成后全部折叠为
// 单行摘要（含状态与耗时）——正文气泡只承载最终回答。
// 数据来源：流式期间 sessionStore 维护的 message.timeline（live 路径），
// 刷新后 utils/timeline.ts 从服务端消息重建（rebuild 路径）。

import { useState } from 'react'
import type { TimelineEntry } from '../../types/timeline'
import QuestionCard, { parseQuestionCardAnswer, parseQuestionCardSpec } from '../QuestionCard'
import type { QuestionCardState } from '../QuestionCard'
import { useSessionStore } from '../../store/sessionStore'
import IconChevronRight from '../../assets/icon/chevron-right.svg?react'
import { showMessageAlert } from './Alert/alertUtils'
import PluginCardHost from '../PluginCardHost'
import { extractCardPayload } from '../PluginCardHost/parse'
import {
  parseReadVisualResult,
  parseRenderVisualResult,
  parseVisualToolArgs,
} from '../WidgetSandboxHost/bridge'

/** 折叠指示箭头（与 ToolCallsBlock 的 chevron 同款，旋转过渡）。 */
function Chevron({ expanded }: { expanded: boolean }) {
  return (
    <IconChevronRight
      className={`ml-auto shrink-0 w-3 h-3 text-text-tertiary transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`}
      aria-hidden
    />
  )
}

/** running 状态的小号旋转指示（与 ToolCallProgress 的 spinner 样式一致）。 */
function RunningSpinner() {
  return (
    <span
      className="inline-block w-3 h-3 border-2 border-primary-400 border-t-transparent rounded-full animate-spin shrink-0"
      aria-hidden
    />
  )
}

/** 耗时格式化：<1s 与 ≥1s 均保留一位小数（如 "0.8s" / "2.1s"）。 */
function formatDuration(startedAt: number, endedAt: number): string {
  return `${((endedAt - startedAt) / 1000).toFixed(1)}s`
}

/** 将 JSON 字符串参数美化；解析失败时回退到原始字符串。 */
function prettyPrintJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

/** reasoning 条目：可折叠。折叠摘要 = 🧠 + 文案（思考中…/思考过程）；展开 = 推理文本。 */
function ReasoningEntry({ entry, live }: { entry: Extract<TimelineEntry, { kind: 'reasoning' }>; live: boolean }) {
  const thinking = live && !entry.done
  // live 且仍在思考 → 默认展开（用户手动收起后尊重选择，初始值不随 prop 变化）
  const [expanded, setExpanded] = useState(thinking)

  return (
    <div className="rounded-r-md border-l-2 border-primary-200 bg-primary-50/60 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-left text-[11px] text-text-tertiary hover:bg-bg-hover/40"
        aria-expanded={expanded}
        aria-label={expanded ? '收起思考过程' : '展开思考过程'}
      >
        {thinking ? <RunningSpinner /> : <span className="shrink-0" aria-hidden>🧠</span>}
        <span className="font-medium shrink-0">{thinking ? '思考中…' : '思考过程'}</span>
        <Chevron expanded={expanded} />
      </button>
      {expanded && (
        <div className="px-3 pb-2 pt-0.5 border-t border-primary-100/80">
          <p className="m-0 whitespace-pre-wrap wrap-break-word text-[12px] leading-relaxed text-text-secondary">
            {entry.text}
          </p>
        </div>
      )}
    </div>
  )
}

/** lead 条目：不可折叠的单行弱化文本（某轮工具调用的前导语）。 */
function LeadEntry({ entry }: { entry: Extract<TimelineEntry, { kind: 'lead' }> }) {
  return (
    <div className="flex items-center gap-1.5 px-2.5 py-1 min-w-0" title={entry.text}>
      <span className="shrink-0 text-[11px]" aria-hidden>💬</span>
      <span className="truncate text-[12px] text-text-tertiary">{entry.text}</span>
    </div>
  )
}

/** 结果展示文本：超过约 2000 字符截断并追加标记。 */
function truncateResult(result: string): string {
  return result.length > 2000 ? `${result.slice(0, 2000)}\n…（结果已截断）` : result
}

/** ask_user 条目：以工具参数为卡片数据源，按 toolCallId 映射各自独立挂起态。 */
function AskUserEntry({ entry, live }: { entry: Extract<TimelineEntry, { kind: 'tool' }>; live: boolean }) {
  const spec = parseQuestionCardSpec(entry.args)
  const answer = parseQuestionCardAnswer(entry.result)
  const pendingQuestion = useSessionStore((s) => s.pendingQuestions[entry.id] ?? null)
  const isSending = useSessionStore((s) => s.isSending)
  const submitQuestionAnswer = useSessionStore((s) => s.submitQuestionAnswer)
  const [submitting, setSubmitting] = useState(false)

  if (!spec) return <ToolEntry entry={entry} live={false} />

  const state: QuestionCardState = answer
    ? answer.status
    : submitting
      ? 'submitting'
      : pendingQuestion
        ? 'interactive'
        : live && isSending && entry.status === 'running'
          ? 'generating'
          : 'stale'

  const handleActionError = (err: unknown, fallbackMsg: string): void => {
    const status =
      typeof err === 'object' && err !== null
        ? ((err as { status?: unknown }).status ?? (err as { code?: unknown }).code)
        : undefined
    if (status === 404) {
      showMessageAlert.warning('该提问已过期或已失效')
    } else {
      showMessageAlert.error(fallbackMsg)
    }
  }

  const submit = async (payload: { status: 'answered'; answers: Parameters<typeof submitQuestionAnswer>[1]['answers'] }) => {
    if (!pendingQuestion) return
    setSubmitting(true)
    try {
      await submitQuestionAnswer(pendingQuestion.approvalId, payload)
    } catch (err) {
      handleActionError(err, '提交回答失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  const skip = async () => {
    if (!pendingQuestion) return
    setSubmitting(true)
    try {
      await submitQuestionAnswer(pendingQuestion.approvalId, {
        status: 'skipped',
        answers: spec.questions.map((_, index) => ({ index, status: 'skipped', selections: [] })),
      })
    } catch (err) {
      handleActionError(err, '跳过提问失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <QuestionCard
      spec={spec}
      answer={answer}
      state={state}
      expiresAt={pendingQuestion ? pendingQuestion.expiresAt : 0}
      submitting={submitting}
      onSubmit={(payload) => { void submit(payload) }}
      onSkip={() => { void skip() }}
    />
  )
}

/** 字节数紧凑格式化（用于可视化工具摘要行）。 */
function formatByteSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`
}

/**
 * render_visual / read_visual_asset 专用简洁时间线条目：
 * 展示状态、标题与元数据摘要，绝不将数 KB HTML 源码直接倾倒进时间线展开区。
 */
function VisualToolEntry({
  entry,
  live,
}: {
  entry: Extract<TimelineEntry, { kind: 'tool' }>
  live: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const isRunning = entry.status === 'running'
  const isRender = entry.name === 'render_visual'
  const argsSummary = parseVisualToolArgs(entry.args)
  const renderResult =
    isRender && !entry.isError ? parseRenderVisualResult(entry.result) : null
  const readResult =
    !isRender && !entry.isError ? parseReadVisualResult(entry.result) : null

  const title =
    renderResult?.title ??
    readResult?.title ??
    argsSummary?.title ??
    argsSummary?.assetId ??
    ''
  const summary = renderResult?.summary ?? readResult?.summary ?? argsSummary?.summary
  const assetId = renderResult?.assetId ?? readResult?.assetId ?? argsSummary?.assetId
  const htmlBytes = readResult?.htmlBytes ?? argsSummary?.htmlBytes
  const initHeight = renderResult?.initHeight ?? argsSummary?.initHeight
  const hasDetail = Boolean(
    title || summary || assetId || htmlBytes !== undefined || entry.isError,
  )

  const duration =
    entry.endedAt !== undefined ? formatDuration(entry.startedAt, entry.endedAt) : null

  return (
    <div
      className="rounded-md border border-border-light bg-bg-secondary/60 overflow-hidden"
      data-testid="visual-timeline-entry"
      {...(live && isRunning ? { role: 'status' as const } : {})}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        disabled={!hasDetail}
        className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-left text-[12px] text-text-secondary hover:bg-bg-hover/50 disabled:cursor-default disabled:hover:bg-transparent"
        aria-expanded={expanded}
        aria-label={
          hasDetail ? `展开工具 ${entry.name} 的摘要信息` : `工具 ${entry.name}（无详情）`
        }
      >
        <span className="shrink-0" aria-hidden>
          {isRender ? '🎨' : '🔎'}
        </span>
        <span className="font-mono shrink-0">{entry.name}</span>
        {title && (
          <span className="truncate text-[11px] text-text-tertiary">· {title}</span>
        )}
        {isRunning ? (
          <RunningSpinner />
        ) : entry.status === 'error' ? (
          <span
            className="shrink-0 text-error-600 text-[11px] leading-none font-bold"
            aria-hidden
          >
            ✗
          </span>
        ) : (
          <span
            className="shrink-0 text-success-dark text-[11px] leading-none font-bold"
            aria-hidden
          >
            ✓
          </span>
        )}
        {duration && (
          <span className="shrink-0 text-[10px] text-text-tertiary font-mono">
            {duration}
          </span>
        )}
        {hasDetail && <Chevron expanded={expanded} />}
      </button>
      {expanded && hasDetail && (
        <div className="px-2.5 pb-2 pt-1.5 bg-bg-tertiary/40 border-t border-border-light flex flex-col gap-1 text-[11px] text-text-secondary">
          {title && (
            <div>
              <span className="text-text-tertiary">标题：</span>
              <span>{title}</span>
            </div>
          )}
          {summary && (
            <div>
              <span className="text-text-tertiary">摘要：</span>
              <span>{summary}</span>
            </div>
          )}
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-text-tertiary font-mono">
            {assetId && <span>assetId: {assetId}</span>}
            {renderResult?.anchor && <span>anchor: {renderResult.anchor}</span>}
            {initHeight !== undefined && <span>initHeight: {initHeight}px</span>}
            {htmlBytes !== undefined && <span>源码: {formatByteSize(htmlBytes)}</span>}
          </div>
          {entry.isError && entry.result && (
            <div className="mt-1 rounded border border-error-200 bg-error-50 p-1.5 text-error-700 font-mono whitespace-pre-wrap">
              {truncateResult(entry.result)}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** tool 条目：可折叠。折叠摘要 = 🔧 + 工具名 + 状态图标 + 耗时；展开 = 参数 + 结果。 */
function ToolEntry({ entry, live }: { entry: Extract<TimelineEntry, { kind: 'tool' }>; live: boolean }) {
  const isRunning = entry.status === 'running'
  const hasDetail = entry.args !== undefined || entry.result !== undefined
  // 工具结果内含 ```<pluginId>:card 围栏块时，结果区改为插件沙箱卡片（历史
  // 回放也默认展开——卡片即结果本体，不依赖 agent 是否把围栏块抄进回复）。
  const cardBlock =
    entry.result !== undefined && !entry.isError ? extractCardPayload(entry.result) : null
  const hasCards = cardBlock !== null
  // live 且仍在执行且确有详情 → 默认展开；历史回放默认折叠（卡片除外）
  const [expanded, setExpanded] = useState((live && isRunning && hasDetail) || hasCards)

  const duration = entry.endedAt !== undefined
    ? formatDuration(entry.startedAt, entry.endedAt)
    : null

  return (
    <div
      className="rounded-md border border-border-light bg-bg-secondary/60 overflow-hidden"
      {...(live && isRunning ? { role: 'status' as const } : {})}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        disabled={!hasDetail}
        className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-left text-[12px] text-text-secondary hover:bg-bg-hover/50 disabled:cursor-default disabled:hover:bg-transparent"
        aria-expanded={expanded}
        aria-label={hasDetail ? `展开工具 ${entry.name || '…'} 的调用详情` : `工具 ${entry.name}（无详情）`}
      >
        <span className="shrink-0" aria-hidden>🔧</span>
        <span className="font-mono truncate">{entry.name || '…'}</span>
        {isRunning ? (
          <RunningSpinner />
        ) : entry.status === 'error' ? (
          <span className="shrink-0 text-error-600 text-[11px] leading-none font-bold" aria-hidden>✗</span>
        ) : (
          <span className="shrink-0 text-success-dark text-[11px] leading-none font-bold" aria-hidden>✓</span>
        )}
        {duration && (
          <span className="shrink-0 text-[10px] text-text-tertiary font-mono">{duration}</span>
        )}
        {hasDetail && <Chevron expanded={expanded} />}
      </button>
      {expanded && hasDetail && (
        <div className="px-2.5 pb-2.5 pt-1 bg-bg-tertiary/40 border-t border-border-light flex flex-col gap-2">
          {entry.args !== undefined && (
            <div className="flex flex-col gap-1">
              <span className="text-[10px] text-text-tertiary">参数</span>
              <pre className="m-0 max-h-[160px] overflow-auto font-mono text-[11px] leading-relaxed text-text-secondary">
                {prettyPrintJson(entry.args)}
              </pre>
            </div>
          )}
          {entry.result !== undefined && (
            <div className={`flex flex-col gap-1 rounded-md p-1.5 ${entry.isError ? 'border border-error-200 bg-error-50' : ''}`}>
              {hasCards && cardBlock ? (
                // 插件沙箱卡片（渲染器由插件提供，宿主不含插件特化逻辑）
                <PluginCardHost pluginId={cardBlock.pluginId} payload={cardBlock.payload} />
              ) : (
                <>
                  <span className={`text-[10px] ${entry.isError ? 'text-error-700' : 'text-text-tertiary'}`}>
                    {entry.isError ? '结果（错误）' : '结果'}
                  </span>
                  <pre className={`m-0 max-h-[200px] overflow-auto font-mono text-[11px] leading-relaxed ${entry.isError ? 'text-error-700' : 'text-text-secondary'}`}>
                    {truncateResult(entry.result)}
                  </pre>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export interface AgentTimelineProps {
  /** 时间线条目（有序：按发生顺序）。 */
  entries: TimelineEntry[]
  /** 流式进行中（当前消息 sending）：running 的 tool 条目与未完成 reasoning 默认展开。 */
  live?: boolean
}

/**
 * 过程时间线。entries 为空数组或 undefined 时不渲染。
 * 纵向排列（gap 6px），供 MessageCard 在正文之上挂载。
 */
export default function AgentTimeline({ entries, live = false }: AgentTimelineProps) {
  if (!entries || entries.length === 0) return null

  return (
    <div className="flex flex-col gap-1.5" aria-label="执行过程时间线">
      {entries.map((entry) => {
        switch (entry.kind) {
          case 'reasoning':
            return <ReasoningEntry key={entry.id} entry={entry} live={live} />
          case 'lead':
            return <LeadEntry key={entry.id} entry={entry} />
          case 'tool':
            if (entry.name === 'ask_user') {
              return <AskUserEntry key={entry.id} entry={entry} live={live} />
            }
            if (entry.name === 'render_visual' || entry.name === 'read_visual_asset') {
              return <VisualToolEntry key={entry.id} entry={entry} live={live} />
            }
            return <ToolEntry key={entry.id} entry={entry} live={live} />
        }
      })}
    </div>
  )
}
