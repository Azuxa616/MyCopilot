// MarkdownRenderer - Markdown渲染组件
// 使用react-markdown渲染Markdown内容，支持代码高亮、GFM语法、XSS 清洗与 `::visual[assetId]` 内联可视化图解

import { memo, useMemo, type ComponentProps } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypePrismPlus from 'rehype-prism-plus'
// Components
import { markdownComponents } from './components'
import VisualCard from '../WidgetSandboxHost/VisualCard'
import { splitMarkdownVisualSegments } from './utils'
// Styles
import 'prismjs/themes/prism-tomorrow.css'

/**
 * 紧跟 rehypeRaw 之后的安全清洗白名单：
 * 剥离 <script>/<iframe>/<object>/<embed>/<svg>/on* 事件属性与危险协议，
 * 同时保留 GFM 表格/任务列表、代码高亮、`<details open>/<summary>`、`<kbd>`、`<sub>`/`<sup>`
 * 以及历史 `<pluginId>:card` 围栏块所需的 `language-*` 类名。
 */
const markdownSanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    details: [...(defaultSchema.attributes?.details ?? []), 'open'],
  },
}

type MarkdownRehypePlugins = NonNullable<ComponentProps<typeof ReactMarkdown>['rehypePlugins']>
type MarkdownRemarkPlugins = NonNullable<ComponentProps<typeof ReactMarkdown>['remarkPlugins']>

const REMARK_PLUGINS: MarkdownRemarkPlugins = [remarkGfm]
const REHYPE_PLUGINS: MarkdownRehypePlugins = [
  rehypeRaw,
  [rehypeSanitize, markdownSanitizeSchema],
  [rehypePrismPlus, { ignoreMissing: true }],
]

export interface VisualInlineMeta {
  assetId: string
  title?: string
  summary?: string
  initHeight?: number
}

export interface MarkdownRendererProps {
  content: string
  /** 从 timeline 预提取的首帧可视化元数据（按 assetId 索引，防虚拟滚动首帧高度跳变）。 */
  visualMetaMap?: Record<string, VisualInlineMeta>
}

function ReactMarkdownRenderer({ content, visualMetaMap }: MarkdownRendererProps) {
  const segments = useMemo(() => splitMarkdownVisualSegments(content), [content])

  if (!content || segments.length === 0) {
    return null
  }

  return (
    <div className="flex flex-col gap-2 text-[13px] font-normal leading-relaxed text-text-primary">
      {segments.map((segment, index) => {
        if (segment.type === 'visual') {
          const meta = visualMetaMap?.[segment.assetId]
          return (
            <VisualCard
              key={`visual-${segment.assetId}`}
              assetId={segment.assetId}
              initialTitle={meta?.title}
              initialSummary={meta?.summary}
              initialHeight={meta?.initHeight}
            />
          )
        }
        return (
          <ReactMarkdown
            key={`md-${index}`}
            remarkPlugins={REMARK_PLUGINS}
            rehypePlugins={REHYPE_PLUGINS}
            components={markdownComponents}
          >
            {segment.content}
          </ReactMarkdown>
        )
      })}
    </div>
  )
}

export default memo(ReactMarkdownRenderer)
