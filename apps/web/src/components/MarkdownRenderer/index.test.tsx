// MarkdownRenderer 测试：img referrerPolicy + 通用插件卡片围栏块拦截。
// PluginCardHost 的渲染握手细节由其自身测试覆盖；此处 mock api 让宿主渲染 iframe。

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { ReactElement } from 'react'
import MarkdownRenderer from './index'

const { fetchPluginFrontendMock, fetchVisualAssetMock } = vi.hoisted(() => ({
  fetchPluginFrontendMock: vi.fn(),
  fetchVisualAssetMock: vi.fn(),
}))

vi.mock('../../api', () => ({
  api: {
    fetchPluginFrontend: fetchPluginFrontendMock,
    fetchVisualAsset: fetchVisualAssetMock,
  },
}))

// svgr 的 ?react 资产在 jsdom 下无法解析，mock 为空组件（旧语言回退代码框时用到复制按钮图标）。
vi.mock('../../assets/icon/copy.svg?react', () => ({ default: () => null }))

// React 19 requires this flag for act() to work correctly.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function renderAsync(ui: ReactElement): Promise<{
  container: HTMLElement
  unmount: () => void
}> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(ui)
  })
  return {
    container,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

describe('MarkdownRenderer img', () => {
  it('外链图片带 referrerPolicy=no-referrer（防图床防盗链 403）', async () => {
    const { container, unmount } = await renderAsync(
      <MarkdownRenderer
        content={
          '![封面](https://i2.hdslb.com/bfs/archive/1539eda078e41a9cdcd5509091bf391d3b1503f9.jpg)'
        }
      />,
    )
    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(img?.getAttribute('alt')).toBe('封面')
    expect(img?.getAttribute('loading')).toBe('lazy')
    unmount()
  })
})

describe('MarkdownRenderer 插件卡片围栏块（<pluginId>:card）', () => {
  beforeEach(() => {
    fetchPluginFrontendMock.mockReset()
    fetchPluginFrontendMock.mockResolvedValue('<!doctype html><html><body>r</body></html>')
  })

  it('合法围栏块渲染为插件卡片宿主，且不包代码框', async () => {
    const { container, unmount } = await renderAsync(
      <MarkdownRenderer content={'```demo-plugin:card\n{"cards":[{"bvid":"BV1"}]}\n```'} />,
    )
    const host = container.querySelector('[data-testid="plugin-card-host"]')
    expect(host).not.toBeNull()
    expect(host?.getAttribute('data-plugin-id')).toBe('demo-plugin')
    // 不应出现代码框（复制按钮 / data-language 头）
    expect(container.querySelector('[data-language]')).toBeNull()
    expect(container.querySelector('button[aria-label="复制代码"]')).toBeNull()
    unmount()
  })

  it('载荷非法 JSON 仍交给渲染器；旧 bilibili-card 语言不拦截（无兼容垫片）', async () => {
    const { container, unmount } = await renderAsync(
      <MarkdownRenderer content={'```demo-plugin:card\nnot-json\n```'} />,
    )
    expect(container.querySelector('[data-testid="plugin-card-host"]')).not.toBeNull()
    unmount()

    const { container: c2, unmount: u2 } = await renderAsync(
      <MarkdownRenderer content={'```bilibili-card\n{}\n```'} />,
    )
    expect(c2.querySelector('[data-testid="plugin-card-host"]')).toBeNull()
    expect(c2.querySelector('code')).not.toBeNull()
    u2()
  })

  it('入口拉取失败时渲染兜底卡片', async () => {
    fetchPluginFrontendMock.mockRejectedValue(new Error('409'))
    // 用独立插件 id，避免撞上模块级渲染器缓存（demo-plugin 已在前序用例缓存成功）
    const { container, unmount } = await renderAsync(
      <MarkdownRenderer content={'```ghost-plugin:card\n{}\n```'} />,
    )
    expect(container.querySelector('[data-testid="plugin-card-fallback"]')).not.toBeNull()
    unmount()
  })
})

describe('MarkdownRenderer XSS 安全清洗与合法语法保留', () => {
  it('彻底剥离 script/iframe/object/embed/svg/事件属性与 javascript 协议', async () => {
    const xssPayload = [
      '安全文本',
      '<script>window.__pwned = 1</script>',
      '<iframe src="https://evil.example"></iframe>',
      '<object data="https://evil.example/a.swf"></object>',
      '<embed src="https://evil.example/b.swf" />',
      '<svg onload="alert(1)"><circle cx="10" cy="10" r="5" /></svg>',
      '<img src="https://example.com/pic.png" alt="ok" onerror="alert(1)" />',
      '<a href="javascript:alert(1)">恶意链接</a>',
    ].join('\n\n')

    const { container, unmount } = await renderAsync(<MarkdownRenderer content={xssPayload} />)

    expect(container.textContent).toContain('安全文本')
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('object')).toBeNull()
    expect(container.querySelector('embed')).toBeNull()
    expect(container.querySelector('svg')).toBeNull()

    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('onerror')).toBeNull()

    const link = container.querySelector('a')
    expect(link?.getAttribute('href') ?? '').not.toContain('javascript:')
    unmount()
  })

  it('保留 GFM 表格/列表、代码高亮与 details/summary/kbd/sub/sup', async () => {
    const richMd = [
      '| 列A | 列B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '- 项目一',
      '- 项目二',
      '',
      '```ts',
      'const x: number = 42',
      '```',
      '',
      '<details open><summary>展开说明</summary>内部细节</details>',
      '',
      '快捷键 <kbd>Ctrl</kbd> 与化学式 H<sub>2</sub>O、公式 x<sup>2</sup>。',
    ].join('\n')

    const { container, unmount } = await renderAsync(<MarkdownRenderer content={richMd} />)

    expect(container.querySelector('table')).not.toBeNull()
    expect(container.querySelectorAll('li')).toHaveLength(2)
    expect(container.querySelector('[data-language="typescript"]')).not.toBeNull()
    const details = container.querySelector('details')
    expect(details).not.toBeNull()
    expect(details?.hasAttribute('open')).toBe(true)
    expect(container.querySelector('summary')?.textContent).toBe('展开说明')
    expect(container.querySelector('kbd')?.textContent).toBe('Ctrl')
    expect(container.querySelector('sub')?.textContent).toBe('2')
    expect(container.querySelector('sup')?.textContent).toBe('2')
    unmount()
  })
})

describe('MarkdownRenderer ::visual[assetId] 内联混排', () => {
  beforeEach(() => {
    fetchVisualAssetMock.mockReset()
    fetchVisualAssetMock.mockResolvedValue({
      assetId: 'vis-md-1',
      title: '波动演示',
      summary: '正弦波传播',
      initHeight: 360,
      mimeType: 'text/html',
      html: '<!doctype html><html><body><svg/></body></html>',
      createdAt: 1,
    })
  })

  it('独立行 ::visual[id] 内联挂载 VisualCard，代码块与行内代码内严格忽略，重复锚点去重', async () => {
    const md = [
      '前导文字，行内代码 `::visual[vis-inline-ignored]` 不应渲染。',
      '',
      '```markdown',
      '::visual[vis-fence-ignored]',
      '```',
      '',
      '::visual[vis-md-1]',
      '',
      '::visual[vis-md-1]',
      '',
      '后续总结段落。',
    ].join('\n')

    const { container, unmount } = await renderAsync(<MarkdownRenderer content={md} />)

    const cards = container.querySelectorAll('[data-testid="visual-card"]')
    expect(cards).toHaveLength(1)
    expect(cards[0]?.getAttribute('data-asset-id')).toBe('vis-md-1')
    expect(container.textContent).toContain('::visual[vis-inline-ignored]')
    expect(container.textContent).toContain('::visual[vis-fence-ignored]')
    expect(container.textContent).toContain('后续总结段落。')
    unmount()
  })
})

