// MessageCard.visual.test.tsx — 正文内联混排、弱模型漏锚点自动外显与刷新重连回放测试（Issue #17）

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, waitFor } from '@testing-library/react'
import { MessageRole, MessageStatus, type VisualAssetPayload } from '@my-copilot/shared'
import MessageCard from '../MessageCard'
import { attachTimelines } from '../../../utils/timeline'
import type { MessageWithTimeline } from '../../../types/timeline'
import { clearVisualAssetCache } from '../../WidgetSandboxHost/VisualCard'

const { fetchVisualAssetMock, fetchPluginFrontendMock } = vi.hoisted(() => ({
  fetchVisualAssetMock: vi.fn(),
  fetchPluginFrontendMock: vi.fn(),
}))

vi.mock('../../../api', () => ({
  api: {
    fetchVisualAsset: fetchVisualAssetMock,
    fetchPluginFrontend: fetchPluginFrontendMock,
  },
}))

vi.mock('../Avatar', () => ({ default: () => null }))
vi.mock('../MessageActions', () => ({ default: () => null }))
vi.mock('../../../assets/icon/retry.svg?react', () => ({ default: () => null }))
vi.mock('../../../assets/icon/copy.svg?react', () => ({ default: () => null }))
vi.mock('../../../assets/icon/chevron-right.svg?react', () => ({ default: () => null }))
vi.mock('../../../assets/img/avatar-user.png', () => ({ default: 'avatar-user' }))
vi.mock('../../../assets/img/avatar-ai.svg', () => ({ default: 'avatar-ai' }))

function makeVisualPayload(id: string, title: string, initHeight = 380): VisualAssetPayload {
  return {
    assetId: id,
    title,
    summary: `${title}摘要`,
    initHeight,
    mimeType: 'text/html',
    html: `<!doctype html><html><body><svg><text>${title}</text></svg></body></html>`,
    createdAt: 1700000000000,
  }
}

describe('MessageCard 可视化内联混排、外显兜底与刷新回放', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearVisualAssetCache()
    fetchVisualAssetMock.mockImplementation(async (assetId: string) =>
      makeVisualPayload(assetId, `图解-${assetId}`, 400),
    )
  })

  afterEach(() => {
    cleanup()
  })

  it('::visual[assetId] 段落内联混排，且不与外显兜底重复渲染', async () => {
    const toolResult = JSON.stringify([
      {
        type: 'text',
        text: JSON.stringify({
          kind: 'visual',
          assetId: 'vis-inline-1',
          title: 'HTTP 握手时序',
          summary: '演示三次握手',
          initHeight: 420,
          anchor: '::visual[vis-inline-1]',
        }),
      },
    ])

    const msg: MessageWithTimeline = {
      id: 'm-assistant-1',
      sessionId: 's1',
      role: MessageRole.ASSISTANT,
      content: '第一段原理讲解：\n\n::visual[vis-inline-1]\n\n第二段结论总结。',
      attachments: [],
      status: MessageStatus.SENT,
      createdAt: 1700000001000,
      timeline: [
        {
          kind: 'tool',
          id: 'tc-1',
          name: 'render_visual',
          status: 'done',
          args: JSON.stringify({ title: 'HTTP 握手时序', html: '<svg/>' }),
          result: toolResult,
          startedAt: 1700000000000,
          endedAt: 1700000000500,
        },
      ],
    }

    const { container } = render(<MessageCard message={msg} />)

    // 同一 assetId 只渲染 1 张卡片，且不在 fallback 列表重复挂载
    const cards = container.querySelectorAll('[data-testid="visual-card"]')
    expect(cards).toHaveLength(1)
    expect(cards[0]?.getAttribute('data-asset-id')).toBe('vis-inline-1')
    expect(container.querySelector('[data-testid="visual-fallback-list"]')).toBeNull()

    // 首帧即使用 timeline 预提取的 initHeight (420px) 与标题
    expect(cards[0]?.textContent).toContain('HTTP 握手时序')

    await waitFor(() => {
      expect(container.querySelector('[data-testid="widget-sandbox-host"]')).not.toBeNull()
    })
  })

  it('弱模型正文漏写 ::visual[assetId] 锚点时，自动外显于正文区', async () => {
    const toolResult = JSON.stringify([
      {
        type: 'text',
        text: JSON.stringify({
          kind: 'visual',
          assetId: 'vis-omit-1',
          title: '红黑树旋转',
          summary: '左旋过程演示',
          initHeight: 340,
          anchor: '::visual[vis-omit-1]',
        }),
      },
    ])

    const msg: MessageWithTimeline = {
      id: 'm-assistant-2',
      sessionId: 's1',
      role: MessageRole.ASSISTANT,
      content: '我为你生成了一张红黑树旋转动画，请查看。',
      attachments: [],
      status: MessageStatus.SENT,
      createdAt: 1700000002000,
      timeline: [
        {
          kind: 'tool',
          id: 'tc-2',
          name: 'render_visual',
          status: 'done',
          args: JSON.stringify({ title: '红黑树旋转', html: '<svg/>' }),
          result: toolResult,
          startedAt: 1700000001000,
          endedAt: 1700000001500,
        },
      ],
    }

    const { container } = render(<MessageCard message={msg} />)

    const fallbackList = container.querySelector('[data-testid="visual-fallback-list"]')
    expect(fallbackList).not.toBeNull()
    const cards = fallbackList?.querySelectorAll('[data-testid="visual-card"]')
    expect(cards).toHaveLength(1)
    expect(cards?.[0]?.getAttribute('data-asset-id')).toBe('vis-omit-1')

    await waitFor(() => {
      expect(fetchVisualAssetMock).toHaveBeenCalledWith('vis-omit-1')
    })
  })

  it('页面刷新经 attachTimelines 重建后正确回放可视化图解（含漏锚点外显）', async () => {
    const toolResult = JSON.stringify([
      {
        type: 'text',
        text: JSON.stringify({
          kind: 'visual',
          assetId: 'vis-replay-1',
          title: '事件循环队列',
          summary: '微任务与宏任务调度',
          initHeight: 360,
          anchor: '::visual[vis-replay-1]',
        }),
      },
    ])

    // 模拟服务端按 created_at 返回的消息序列（终态消息 + 中间 toolCall + tool 结果）
    const rebuilt = attachTimelines([
      {
        id: 'u1',
        sessionId: 's1',
        role: MessageRole.USER,
        content: '画一下 JS 事件循环',
        attachments: [],
        status: MessageStatus.SENT,
        createdAt: 1000,
      },
      {
        id: 'a-final',
        sessionId: 's1',
        role: MessageRole.ASSISTANT,
        content: '事件循环包含调用栈与微任务队列：\n\n::visual[vis-replay-1]\n\n微任务优先执行。',
        attachments: [],
        status: MessageStatus.SENT,
        createdAt: 1001,
      },
      {
        id: 'a-step1',
        sessionId: 's1',
        role: MessageRole.ASSISTANT,
        content: '',
        attachments: [],
        status: MessageStatus.SENT,
        toolCalls: [
          {
            id: 'call-vis-1',
            name: 'render_visual',
            arguments: JSON.stringify({ title: '事件循环队列', html: '<svg/>' }),
          },
        ],
        createdAt: 1002,
      },
      {
        id: 't-step1',
        sessionId: 's1',
        role: MessageRole.TOOL,
        content: toolResult,
        toolCallId: 'call-vis-1',
        attachments: [],
        status: MessageStatus.SENT,
        createdAt: 1003,
      },
    ])

    const assistantMsg = rebuilt.find((m) => m.id === 'a-final')!
    expect(assistantMsg.timeline).toHaveLength(1)

    const { container } = render(<MessageCard message={assistantMsg} />)
    const cards = container.querySelectorAll('[data-testid="visual-card"]')
    expect(cards).toHaveLength(1)
    expect(cards[0]?.getAttribute('data-asset-id')).toBe('vis-replay-1')

    await waitFor(() => {
      expect(container.querySelector('[data-testid="widget-sandbox-host"]')).not.toBeNull()
    })
  })
})
