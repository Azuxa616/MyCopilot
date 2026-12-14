import type { RenderVisualToolResult } from '@my-copilot/shared'

/** 沙箱 iframe 内嵌 CSP：零外联脚本/网络请求，仅放行 https:/data: 图片与内联样式脚本。 */
export const WIDGET_SANDBOX_CSP =
  "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"

/** 高度更新防抖阈值（px），对齐 L1 契约，防虚拟滚动高频重排抖动。 */
export const HEIGHT_EPSILON = 8

/** 握手超时（ms）。 */
export const WIDGET_RENDER_TIMEOUT_MS = 10_000

/** 对齐 apps/web/src/index.css 暖灰蓝主题的默认 CSS 变量表。 */
export const DEFAULT_WIDGET_THEME_VARS: Readonly<Record<string, string>> = {
  '--bg': '#FAF9F6',
  '--fg': '#2C3E50',
  '--card': '#FFFFFF',
  '--border': '#D5D5D0',
  '--accent': '#4A90E2',
  '--color-bg-primary': '#FAF9F6',
  '--color-bg-secondary': '#F5F5F0',
  '--color-bg-tertiary': '#EFEFEA',
  '--color-bg-elevated': '#FFFFFF',
  '--color-text-primary': '#2C3E50',
  '--color-text-secondary': '#5A6C7D',
  '--color-text-tertiary': '#8B9AAB',
  '--color-border-light': '#E5E5E5',
  '--color-border-base': '#D5D5D0',
  '--color-primary-500': '#4A90E2',
  '--color-primary-600': '#3A7BC8',
  '--color-success': '#52C41A',
  '--color-warning': '#FAAD14',
  '--color-error': '#FF4D4F',
}

/** 读取宿主当前主题 CSS 变量，缺省回退至暖灰蓝默认值。 */
export function readHostThemeVars(): Record<string, string> {
  const vars: Record<string, string> = { ...DEFAULT_WIDGET_THEME_VARS }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return vars
  }
  try {
    const computed = window.getComputedStyle(document.documentElement)
    for (const key of Object.keys(DEFAULT_WIDGET_THEME_VARS)) {
      const value = computed.getPropertyValue(key).trim()
      if (value) vars[key] = value
    }
    const bgPrimary = computed.getPropertyValue('--color-bg-primary').trim()
    const textPrimary = computed.getPropertyValue('--color-text-primary').trim()
    const bgElevated = computed.getPropertyValue('--color-bg-elevated').trim()
    const borderBase = computed.getPropertyValue('--color-border-base').trim()
    const primary500 = computed.getPropertyValue('--color-primary-500').trim()
    if (bgPrimary) vars['--bg'] = bgPrimary
    if (textPrimary) vars['--fg'] = textPrimary
    if (bgElevated) vars['--card'] = bgElevated
    if (borderBase) vars['--border'] = borderBase
    if (primary500) vars['--accent'] = primary500
  } catch {
    // 非浏览器环境或受限 DOM 时回退默认值
  }
  return vars
}

function escapeInlineJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
}

function sanitizeCssValue(value: string): string {
  return value.replace(/[;<>{}]/g, '').trim()
}

export function buildThemeStyleTag(vars: Record<string, string>): string {
  const decls = Object.entries(vars)
    .filter(([k]) => /^--[a-zA-Z0-9-]+$/.test(k))
    .map(([k, v]) => `  ${k}: ${sanitizeCssValue(v)};`)
    .join('\n')
  return `<style id="mycopilot-widget-theme">\n:root {\n${decls}\n}\n</style>`
}

/**
 * 生成 <80 行内联 `window.MyCopilotWidget` Bridge SDK：
 * - ResizeObserver + rAF 防抖自动上报高度（HEIGHT_EPSILON = 8）
 * - openUrl 交由宿主校验（仅放行 https://）
 * - theme:update 热更新 `:root` 变量并通知回调
 * - 捕获运行时 error / unhandledrejection 回报宿主
 */
export function buildBridgeScript(
  requestId: string,
  themeVars: Record<string, string>,
): string {
  const safeReqId = escapeInlineJson(requestId)
  const safeTheme = escapeInlineJson(themeVars)
  return `<script data-mycopilot-bridge="1">
(function () {
  'use strict';
  var REQ_ID = ${safeReqId}, EPS = ${HEIGHT_EPSILON}, theme = ${safeTheme};
  var listeners = [], lastH = 0, rafId = 0, readySent = false;
  function post(m) { m.requestId = REQ_ID; window.parent.postMessage(m, '*'); }
  function measure() {
    var b = document.body, d = document.documentElement;
    return (!b || !d) ? 0 : Math.ceil(Math.max(b.scrollHeight, b.offsetHeight, d.scrollHeight));
  }
  function emitHeight(force) {
    var h = measure();
    if (h > 0 && (force || Math.abs(h - lastH) > EPS)) {
      lastH = h;
      post({ type: 'widget:resize', height: h });
    }
  }
  function scheduleResize() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () { rafId = 0; emitHeight(false); });
  }
  function sendReady() {
    if (readySent) return;
    readySent = true;
    var h = measure();
    if (h > 0) lastH = h;
    post({ type: 'widget:ready', height: h });
    if (typeof ResizeObserver !== 'undefined' && document.body) {
      new ResizeObserver(scheduleResize).observe(document.body);
    }
  }
  window.MyCopilotWidget = {
    get theme() { return theme; },
    setHeight: function (h) {
      if (typeof h === 'number' && isFinite(h) && h > 0) {
        lastH = Math.ceil(h);
        post({ type: 'widget:resize', height: lastH });
      }
    },
    reportHeight: function () { emitHeight(true); },
    openUrl: function (u) { if (typeof u === 'string') post({ type: 'widget:open', url: u }); },
    onThemeChange: function (cb) { if (typeof cb === 'function') listeners.push(cb); }
  };
  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (!d || typeof d !== 'object' || d.requestId !== REQ_ID) return;
    if (d.type === 'theme:update' && d.vars && typeof d.vars === 'object') {
      theme = Object.assign({}, theme, d.vars);
      var r = document.documentElement;
      Object.keys(d.vars).forEach(function (k) {
        if (/^--[a-zA-Z0-9-]+$/.test(k)) r.style.setProperty(k, String(d.vars[k]));
      });
      listeners.forEach(function (fn) { try { fn(theme); } catch (_) {} });
    }
  });
  window.addEventListener('error', function (ev) {
    post({ type: 'widget:error', message: ev.message || 'Widget runtime error' });
  });
  window.addEventListener('unhandledrejection', function (ev) {
    var r = ev.reason;
    post({ type: 'widget:error', message: (r && r.message) ? r.message : String(r || 'Error') });
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sendReady, { once: true });
  else queueMicrotask(sendReady);
  window.addEventListener('load', function () { sendReady(); emitHeight(false); }, { once: true });
})();
</script>`
}

/**
 * 在注入 iframe srcDoc 前统一植入 CSP meta、主题 CSS 变量与 MyCopilotWidget Bridge SDK。
 */
export function buildSandboxedSrcDoc(
  rawHtml: string,
  options: { requestId: string; themeVars: Record<string, string> },
): string {
  const cspTag = `<meta http-equiv="Content-Security-Policy" content="${WIDGET_SANDBOX_CSP}">`
  const themeTag = buildThemeStyleTag(options.themeVars)
  const bridgeTag = buildBridgeScript(options.requestId, options.themeVars)
  const injection = `${cspTag}\n${themeTag}\n${bridgeTag}`

  const headOpenMatch = /<head\b[^>]*>/i.exec(rawHtml)
  if (headOpenMatch) {
    const idx = headOpenMatch.index + headOpenMatch[0].length
    return `${rawHtml.slice(0, idx)}\n${injection}\n${rawHtml.slice(idx)}`
  }

  const htmlOpenMatch = /<html\b[^>]*>/i.exec(rawHtml)
  if (htmlOpenMatch) {
    const idx = htmlOpenMatch.index + htmlOpenMatch[0].length
    return `${rawHtml.slice(0, idx)}\n<head>\n<meta charset="utf-8">\n${injection}\n</head>\n${rawHtml.slice(idx)}`
  }

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    injection,
    '</head>',
    '<body>',
    rawHtml,
    '</body>',
    '</html>',
  ].join('\n')
}

/** 解包工具结果（兼容直出 JSON 与 MCP `[{ type: 'text', text }]` 数组包装）。 */
function unwrapToolJson(raw: string | undefined): unknown {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      const joined = parsed
        .map((item) =>
          item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string'
            ? (item as { text: string }).text
            : '',
        )
        .join('\n')
        .trim()
      if (!joined) return null
      return JSON.parse(joined)
    }
    return parsed
  } catch {
    return null
  }
}

/** 从 timeline tool result 解析 `render_visual` 成功返回的元数据。 */
export function parseRenderVisualResult(
  raw: string | undefined,
): RenderVisualToolResult | null {
  const data = unwrapToolJson(raw)
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const obj = data as Record<string, unknown>
  if (
    obj.kind !== 'visual' ||
    typeof obj.assetId !== 'string' ||
    obj.assetId.length === 0 ||
    typeof obj.title !== 'string' ||
    typeof obj.summary !== 'string' ||
    typeof obj.initHeight !== 'number' ||
    !Number.isFinite(obj.initHeight) ||
    typeof obj.anchor !== 'string'
  ) {
    return null
  }
  const parentAssetId =
    typeof obj.parentAssetId === 'string' && obj.parentAssetId.length > 0
      ? obj.parentAssetId
      : undefined
  return {
    kind: 'visual',
    assetId: obj.assetId,
    title: obj.title,
    summary: obj.summary,
    initHeight: obj.initHeight,
    anchor: obj.anchor,
    ...(parentAssetId ? { parentAssetId } : {}),
  }
}

export interface ParsedVisualToolArgs {
  title?: string
  summary?: string
  initHeight?: number
  htmlBytes?: number
  parentAssetId?: string
  assetId?: string
}

/** 安全解析 `render_visual` / `read_visual_asset` 工具调用参数摘要（不返回 HTML 原文）。 */
export function parseVisualToolArgs(raw: string | undefined): ParsedVisualToolArgs | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const obj = parsed as Record<string, unknown>
    return {
      title: typeof obj.title === 'string' ? obj.title : undefined,
      summary: typeof obj.summary === 'string' ? obj.summary : undefined,
      initHeight: typeof obj.initHeight === 'number' ? obj.initHeight : undefined,
      htmlBytes:
        typeof obj.html === 'string' ? new TextEncoder().encode(obj.html).length : undefined,
      parentAssetId: typeof obj.parentAssetId === 'string' ? obj.parentAssetId : undefined,
      assetId: typeof obj.assetId === 'string' ? obj.assetId : undefined,
    }
  } catch {
    return null
  }
}

export interface ParsedReadVisualSummary {
  assetId: string
  title: string
  summary: string
  initHeight: number
  htmlBytes: number
}

/** 解析 `read_visual_asset` 工具结果摘要（仅提取元数据与源码体积，避免时间线倾倒大段 HTML）。 */
export function parseReadVisualResult(
  raw: string | undefined,
): ParsedReadVisualSummary | null {
  const data = unwrapToolJson(raw)
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const obj = data as Record<string, unknown>
  if (
    typeof obj.assetId !== 'string' ||
    typeof obj.title !== 'string' ||
    typeof obj.html !== 'string'
  ) {
    return null
  }
  return {
    assetId: obj.assetId,
    title: obj.title,
    summary: typeof obj.summary === 'string' ? obj.summary : '',
    initHeight: typeof obj.initHeight === 'number' ? obj.initHeight : 360,
    htmlBytes: new TextEncoder().encode(obj.html).length,
  }
}
