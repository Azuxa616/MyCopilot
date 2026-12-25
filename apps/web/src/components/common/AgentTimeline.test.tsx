// AgentTimeline.test.tsx — Tests for AgentTimeline (过程时间线渲染).

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import AgentTimeline from './AgentTimeline'
import type { TimelineEntry } from '../../types/timeline'
import { useSessionStore } from '../../store/sessionStore'

// PluginCardHost 经 api 拉取插件渲染器；此处 mock 让宿主直接渲染 iframe。
vi.mock('../../api', () => ({
  api: {
    fetchPluginFrontend: vi.fn().mockResolvedValue('<!doctype html><html><body>r</body></html>'),
    submitQuestionAnswer: vi.fn().mockResolvedValue({ resolved: true }),
  },
}))

import { api } from '../../api'

// React 19 requires this flag for act() to work correctly.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Minimal render helper — mounts a React element into jsdom and returns the container. */
function renderTimeline(entries: TimelineEntry[], live = false) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(<AgentTimeline entries={entries} live={live} />)
  })
  return {
    container,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

const reasoning = (done: boolean): TimelineEntry => ({
  kind: 'reasoning', id: 'r-1', text: '先分析问题再调用工具', done,
})

const tool = (overrides: Partial<Extract<TimelineEntry, { kind: 'tool' }>> = {}): TimelineEntry => ({
  kind: 'tool', id: 'tc-1', name: 'resolve-library-id', status: 'done',
  startedAt: 1000, ...overrides,
})

describe('AgentTimeline', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useSessionStore.setState({
      isSending: false,
      pendingQuestions: {},
      pendingConfirmation: null,
    })
  })

  it('renders nothing when entries is empty', () => {
    const { container, unmount } = renderTimeline([])
    expect(container.innerHTML).toBe('')
    unmount()
  })

  it('reasoning：live 且未完成时显示"思考中…"且默认展开', () => {
    const { container, unmount } = renderTimeline([reasoning(false)], true)
    const header = screen.getByText('思考中…').closest('button') as HTMLButtonElement
    expect(header.getAttribute('aria-expanded')).toBe('true')
    expect(container.textContent).toContain('先分析问题再调用工具')
    unmount()
  })

  it('reasoning：历史回放显示"思考过程"且默认折叠', () => {
    const { container, unmount } = renderTimeline([reasoning(true)], false)
    const header = screen.getByText('思考过程').closest('button') as HTMLButtonElement
    expect(header.getAttribute('aria-expanded')).toBe('false')
    expect(container.textContent).not.toContain('先分析问题再调用工具')
    unmount()
  })

  it('lead：弱化单行文本直接可见', () => {
    const { container, unmount } = renderTimeline([
      { kind: 'lead', id: 'l-1', text: '好的，我来调用…' },
    ])
    expect(container.textContent).toContain('好的，我来调用…')
    unmount()
  })

  it('tool done：摘要含工具名、✓ 与耗时；历史默认折叠，点击展开参数与结果', () => {
    const { container, unmount } = renderTimeline([
      tool({
        status: 'done',
        args: '{"libraryName":"React"}',
        result: '[{"type":"text","text":"libs"}]',
        endedAt: 3100,
      }),
    ])

    // 摘要：名称 + ✓ + 耗时 2.1s
    expect(container.textContent).toContain('resolve-library-id')
    expect(container.textContent).toContain('✓')
    expect(container.textContent).toContain('2.1s')

    // 折叠时详情不可见
    const header = screen.getByText('resolve-library-id').closest('button') as HTMLButtonElement
    expect(header.getAttribute('aria-expanded')).toBe('false')
    expect(container.textContent).not.toContain('libraryName')

    // 展开后参数与结果可见
    act(() => {
      header.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(header.getAttribute('aria-expanded')).toBe('true')
    expect(container.textContent).toContain('libraryName')
    expect(container.textContent).toContain('libs')
    unmount()
  })

  it('tool error：摘要显示 ✗；展开后结果区带错误标识', () => {
    const { container, unmount } = renderTimeline([
      tool({ status: 'error', result: 'boom', isError: true, endedAt: 1200 }),
    ])

    expect(container.textContent).toContain('✗')
    const header = screen.getByText('resolve-library-id').closest('button') as HTMLButtonElement
    act(() => {
      header.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.textContent).toContain('结果（错误）')
    expect(container.textContent).toContain('boom')
    unmount()
  })

  it('tool running：live 时默认展开且行带 role=status', () => {
    const { container, unmount } = renderTimeline([
      tool({ status: 'running', args: '{"q":1}' }),
    ], true)

    const row = container.querySelector('[role="status"]')
    expect(row).not.toBeNull()
    const header = screen.getByText('resolve-library-id').closest('button') as HTMLButtonElement
    expect(header.getAttribute('aria-expanded')).toBe('true')
    expect(container.textContent).toContain('"q": 1')
    // running 且无 endedAt：不显示耗时
    expect(container.textContent).not.toMatch(/\d+\.\ds/)
    unmount()
  })

  it('结果超长截断：2000 字符后追加截断标记', () => {
    const long = 'x'.repeat(2500)
    const { container, unmount } = renderTimeline([
      tool({ result: long, endedAt: 1100 }),
    ])
    const header = screen.getByText('resolve-library-id').closest('button') as HTMLButtonElement
    act(() => {
      header.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.textContent).toContain('（结果已截断）')
    unmount()
  })

  it('无参数无结果的 running 条目：按钮禁用不可展开', () => {
    const { unmount } = renderTimeline([tool({ status: 'running' })], true)
    const header = screen.getByText('resolve-library-id').closest('button') as HTMLButtonElement
    expect(header.disabled).toBe(true)
    expect(header.getAttribute('aria-expanded')).toBe('false')
    unmount()
  })

  it('结果含 <pluginId>:card 围栏块：历史回放也默认展开并渲染插件卡片宿主', async () => {
    const payload = JSON.stringify({ cards: [{ bvid: 'BV1', title: 't' }] })
    const result = JSON.stringify([
      { type: 'text', text: `「Golang 教程」的搜索结果\n\`\`\`demo-plugin:card\n${payload}\n\`\`\`` },
    ])
    const { container, unmount } = renderTimeline([
      tool({ name: 'search_videos', status: 'done', args: '{"keyword":"Golang"}', result, endedAt: 2100 }),
    ])

    // 历史回放（live=false）也默认展开
    const header = screen.getByText('search_videos').closest('button') as HTMLButtonElement
    expect(header.getAttribute('aria-expanded')).toBe('true')

    // 插件卡片宿主已渲染（渲染握手细节归 PluginCardHost 自身测试）
    const host = container.querySelector('[data-testid="plugin-card-host"]')
    expect(host).not.toBeNull()
    expect(host?.getAttribute('data-plugin-id')).toBe('demo-plugin')
    // 只剩参数区的 <pre>（原始结果文本块不再渲染）
    expect(container.querySelectorAll('pre')).toHaveLength(1)
    unmount()
  })

  it('并行多张 ask_user 卡片均保持可交互并可独立提交', async () => {
    const specA = JSON.stringify({ questions: [{ question: '问题 A', mode: 'single', options: ['A1', 'A2'] }] })
    const specB = JSON.stringify({ questions: [{ question: '问题 B', mode: 'single', options: ['B1', 'B2'] }] })
    useSessionStore.setState({
      isSending: true,
      pendingQuestions: {
        'tc-q1': { approvalId: 'app-1', toolCallId: 'tc-q1', messageId: 'm1', expiresAt: 0 },
        'tc-q2': { approvalId: 'app-2', toolCallId: 'tc-q2', messageId: 'm1', expiresAt: 0 },
      },
    })

    const { unmount } = renderTimeline([
      tool({ id: 'tc-q1', name: 'ask_user', status: 'running', args: specA }),
      tool({ id: 'tc-q2', name: 'ask_user', status: 'running', args: specB }),
    ], true)

    // 两张卡片均处于 interactive 态，均可点击选项并提交
    expect(screen.getAllByRole('button', { name: '提交回答' })).toHaveLength(2)

    fireEvent.click(screen.getByText('A1').closest('label')!)
    fireEvent.click(screen.getAllByRole('button', { name: '提交回答' })[0]!)
    await act(async () => {
      await Promise.resolve()
    })

    expect(api.submitQuestionAnswer).toHaveBeenCalledWith('app-1', {
      status: 'answered',
      answers: [{ index: 0, status: 'answered', selections: ['A1'] }],
    })
    // 第二张卡片仍保留在 pendingQuestions 中
    expect(useSessionStore.getState().pendingQuestions['tc-q2']).toBeDefined()
    unmount()
  })

  it('非活跃流下未结算的 running ask_user 条目呈 stale 失效态而非永久旋转骨架', () => {
    const spec = JSON.stringify({ questions: [{ question: '问题 A', mode: 'single', options: ['A1', 'A2'] }] })
    useSessionStore.setState({ isSending: false, pendingQuestions: {} })
    const { container, unmount } = renderTimeline([
      tool({ id: 'tc-stale', name: 'ask_user', status: 'running', args: spec }),
    ], true)
    expect(container.textContent).toContain('该提问未获得回答')
    expect(container.textContent).not.toContain('正在生成问题卡片')
    unmount()
  })

  it('render_visual 与 read_visual_asset 展示简洁摘要态，不在时间线倾倒大段 HTML 源码', () => {
    const rawHtmlMarker = '<svg data-secret-huge-markup="SHOULD_NOT_DUMP_IN_TIMELINE"></svg>'
    const renderResult = JSON.stringify([
      {
        type: 'text',
        text: JSON.stringify({
          kind: 'visual',
          assetId: 'vis-tl-1',
          title: '快排分区动画',
          summary: '双指针划分过程',
          initHeight: 360,
          anchor: '::visual[vis-tl-1]',
        }),
      },
    ])
    const readResult = JSON.stringify([
      {
        type: 'text',
        text: JSON.stringify({
          assetId: 'vis-tl-1',
          title: '快排分区动画',
          summary: '双指针划分过程',
          initHeight: 360,
          mimeType: 'text/html',
          html: rawHtmlMarker,
          createdAt: 1,
        }),
      },
    ])

    const { container, unmount } = renderTimeline([
      tool({
        id: 'tc-rv',
        name: 'render_visual',
        status: 'done',
        args: JSON.stringify({ title: '快排分区动画', summary: '双指针划分过程', html: rawHtmlMarker }),
        result: renderResult,
        endedAt: 1800,
      }),
      tool({
        id: 'tc-read',
        name: 'read_visual_asset',
        status: 'done',
        args: JSON.stringify({ assetId: 'vis-tl-1' }),
        result: readResult,
        endedAt: 1900,
      }),
    ])

    const rows = container.querySelectorAll('[data-testid="visual-timeline-entry"]')
    expect(rows).toHaveLength(2)
    expect(container.textContent).toContain('快排分区动画')

    // 点击展开两条条目后仍不倾倒原始 HTML 源码
    rows.forEach((row) => {
      const btn = row.querySelector('button') as HTMLButtonElement
      act(() => {
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
    })
    expect(container.textContent).toContain('双指针划分过程')
    expect(container.textContent).toContain('::visual[vis-tl-1]')
    expect(container.textContent).not.toContain('SHOULD_NOT_DUMP_IN_TIMELINE')
    unmount()
  })
})
