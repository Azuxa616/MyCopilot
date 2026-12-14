import { isValidElement, type ReactNode } from 'react'
import { languageAliasMap } from './constants'

/**
 * 合并 classNames
 */
export const cx = (...classNames: Array<string | undefined | null | false>) =>
  classNames.filter(Boolean).join(' ')

/**
 * 从 React children 中递归提取纯文本。
 * rehype/prism 管线可能把 code 块内容包进多层元素（span 等），
 * String()/join() 无法取出，必须递归收集字符串叶子。
 */
export function childrenToText(children: ReactNode): string {
  if (typeof children === 'string') return children
  if (typeof children === 'number') return String(children)
  if (Array.isArray(children)) return children.map(childrenToText).join('')
  if (isValidElement(children)) {
    const props = children.props as { children?: ReactNode }
    return childrenToText(props.children)
  }
  return ''
}

export const extractLanguage = (className?: string) => {
  if (!className) {
    return 'text'
  }
  const match = /language-([\w-]+)/.exec(className)
  if (!match) {
    return 'text'
  }

  const raw = match[1]?.toLowerCase() ?? 'text'
  return languageAliasMap[raw] ?? raw
}

export type MarkdownVisualSegment =
  | { type: 'markdown'; content: string }
  | { type: 'visual'; assetId: string }

/** 独立行可视化锚点：`::visual[<assetId>]`（最多允许 3 个前导空格；4 空格缩进代码块忽略）。 */
const VISUAL_ANCHOR_LINE_RE = /^[ ]{0,3}::visual\[([A-Za-z0-9_-]{1,128})\][ \t]*$/
const FENCE_OPEN_RE = /^[ ]{0,3}(`{3,}|~{3,})/

/**
 * 将 Markdown 正文按独立行 `::visual[<assetId>]` 拆分为正文段与内联图解锚点段。
 * - 严格忽略围栏代码块（``` / ~~~）、4 空格缩进代码块与行内代码（`::visual[...]`）
 * - 同一 assetId 仅保留首次出现，防止重复挂载
 */
export function splitMarkdownVisualSegments(content: string): MarkdownVisualSegment[] {
  if (!content) return []
  if (!content.includes('::visual[')) {
    return [{ type: 'markdown', content }]
  }

  const lines = content.split(/\r?\n/)
  const segments: MarkdownVisualSegment[] = []
  const mdBuffer: string[] = []
  const seenAssetIds = new Set<string>()

  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0

  const flushMarkdown = () => {
    if (mdBuffer.length === 0) return
    const joined = mdBuffer.join('\n')
    mdBuffer.length = 0
    if (joined.trim().length > 0) {
      segments.push({ type: 'markdown', content: joined })
    }
  }

  for (const line of lines) {
    if (fenceChar !== null) {
      mdBuffer.push(line)
      const closeRe = new RegExp(`^[ ]{0,3}${fenceChar}{${fenceLen},}[ \\t]*$`)
      if (closeRe.test(line)) {
        fenceChar = null
        fenceLen = 0
      }
      continue
    }

    const openMatch = FENCE_OPEN_RE.exec(line)
    if (openMatch) {
      const marker = openMatch[1]
      const char = marker[0] as '`' | '~'
      const rest = line.slice(openMatch[0].length)
      if (char === '~' || !rest.includes('`')) {
        fenceChar = char
        fenceLen = marker.length
        mdBuffer.push(line)
        continue
      }
    }

    const anchorMatch = VISUAL_ANCHOR_LINE_RE.exec(line)
    if (anchorMatch) {
      const assetId = anchorMatch[1]
      flushMarkdown()
      if (!seenAssetIds.has(assetId)) {
        seenAssetIds.add(assetId)
        segments.push({ type: 'visual', assetId })
      }
      continue
    }

    mdBuffer.push(line)
  }

  flushMarkdown()
  return segments
}

/** 提取正文实际会内联渲染的唯一可视化 assetId 列表（忽略代码块与行内代码内的锚点）。 */
export function extractVisualAnchorIds(content: string): string[] {
  return splitMarkdownVisualSegments(content)
    .filter((seg): seg is { type: 'visual'; assetId: string } => seg.type === 'visual')
    .map((seg) => seg.assetId)
}

