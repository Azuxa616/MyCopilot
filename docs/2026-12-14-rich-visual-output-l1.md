# MyCopilot 阶段 1：富文本 / SVG 短动画内联可视化输出与统一安全沙箱（L1 契约与协议说明）

> 关联主单：[Issue #17](https://github.com/Azuxa616/MyCopilot/issues/17) ｜ 顺修：[Issue #16](https://github.com/Azuxa616/MyCopilot/issues/16) ｜ 目标集成基线：`dev`

## 1. Shared 契约（`packages/shared`）

- `AssetKind` 扩展 `'visual'`（零 SQL 迁移，复用现有 `assets` 表）。
- `MessagePart` 扩展 `{ type: 'visual'; assetId: string; title: string; summary?: string; initHeight?: number }`。
- `packages/shared/src/visual.ts` 导出：
  - `VISUAL_LIMITS`：`{ maxTitleLength: 120, maxSummaryLength: 300, maxHtmlBytes: 256 * 1024, minInitHeight: 160, maxInitHeight: 900, defaultInitHeight: 360 }`
  - `VisualAssetPayload`：`{ assetId, title, summary, initHeight, mimeType: 'text/html', html, createdAt, parentAssetId? }`
  - `RenderVisualToolResult`：`{ kind: 'visual', assetId, title, summary, initHeight, anchor: '::visual[<assetId>]', parentAssetId? }`

## 2. 零迁移安全存储与资产路由（`apps/server`）

- **JSON 信封落盘**：`visual` 资产以 UTF-8 JSON 信封 `{ title, summary, initHeight, html, parentAssetId? }` 存入 `DATA_DIR/attachments/<assetId>`，元数据记为 `kind = 'visual'`、`mime_type = 'application/json'`、`source = 'agent'`，天然杜绝经 `/raw` 触发同源脚本执行。
- **`GET /api/assets/:id/raw` 安全加固**：
  - 统一返回 `X-Content-Type-Options: nosniff`；
  - 当 MIME 主类型为 `text/html` 或 `image/svg+xml`（忽略 `;charset=...` 等参数）时，额外强制返回 `Content-Security-Policy: sandbox` 与 `Content-Disposition: attachment`。
- **`GET /api/assets/:id/visual`**：认证保护端点，仅放行 `asset.kind === 'visual'`（否则 `404`），解包 JSON 信封返回 `{ code: 200, msg: 'ok', data: VisualAssetPayload }`，带 `Cache-Control: private, max-age=31536000, immutable`。
- **`projectPartsToText`**：`visual` part 投影为 `[可视化图解: <title> — <summary>]`（无 `summary` 时省略破折号与摘要）。

## 3. 内置工具与防上下文膨胀（`apps/server`）

- **`render_visual`**（`safe` 级）：校验 `title`（≤120 字）、`summary`（≤300 字）、`html`（≤256KB UTF-8）、`initHeight`（夹紧至 `160..900`，默认 `360`）；若输入为裸 `<svg>...</svg>` 片段则自动包裹居中响应式 HTML5 外壳；落盘并返回精简 JSON `RenderVisualToolResult`（含 `anchor: "::visual[<assetId>]"`）。
- **`read_visual_asset`**（`safe` 级）：仅放行 `kind === 'visual'` 资产返回完整 `VisualAssetPayload`，供迭代改图时配合 `parentAssetId` 复用。
- **`assembler.ts` 历史压缩**：在组装发往 LLM 的历史消息（含预算估算与摘要降级）时，将历史 `toolCalls` 中 `render_visual` 的 `arguments.html` 替换为轻量字节占位说明，保留 `title`/`summary`/`initHeight`/`parentAssetId` 且不修改数据库原始记录。

## 4. 主文档流安全清洗（`MarkdownRenderer`）

- `MarkdownRenderer` 在 `rehypeRaw` 后紧接 `rehype-sanitize`（扩展 `defaultSchema` 保留 `<details open>`），剥离 `<script>`、`<iframe>`、`<object>`、`<embed>`、`<svg>`、`on*` 事件属性与 `javascript:` 协议，同时完整保留 GFM 表格/任务列表、代码高亮、`<details>/<summary>`、`<kbd>`、`<sub>`/`<sup>` 及历史 `<pluginId>:card` 围栏块。
- 独立行 `::visual[<assetId>]` 解析器严格跳过围栏代码块（`` ``` `` / `~~~`）、4 空格缩进代码块与行内代码，并按 `assetId` 去重内联挂载 `<VisualCard />`。

## 5. 统一沙箱宿主与 `window.MyCopilotWidget` Bridge SDK（`WidgetSandboxHost`）

- 沙箱 iframe 严格使用 `sandbox="allow-scripts"`（**严禁** `allow-same-origin`），注入内嵌 CSP：
  `default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'`
- 宿主在注入 `srcDoc` 前植入暖灰蓝主题 CSS 变量（`--bg`、`--fg`、`--card`、`--border`、`--accent` 与 `--color-*`）与 `<80` 行 `window.MyCopilotWidget` Bridge SDK：
  - `window.MyCopilotWidget.theme`：当前主题变量表
  - `window.MyCopilotWidget.setHeight(h)` / `reportHeight()`：手动上报高度
  - `window.MyCopilotWidget.openUrl(url)`：经宿主白名单校验，仅放行 `https://`
  - `window.MyCopilotWidget.onThemeChange(cb)`：订阅宿主 `theme:update` 热更新
  - 内置 `ResizeObserver` + `requestAnimationFrame` 防抖上报高度（`HEIGHT_EPSILON = 8`）与 `error`/`unhandledrejection` 捕获
- 宿主守卫：10s 握手超时与异常兜底卡（支持一键重试）；`VisualCard` 提供首帧固定 `initHeight` 预占位骨架（保护 TanStack Virtual）、源码折叠/一键复制与全屏 Modal。
- 同步修复 `PluginCardHost`（Fixes #16）：通过 `payloadRef` 与静态 `iframeRef` 消除握手 `useEffect` 陈旧闭包/lint warning 及流式半截 JSON 导致的 `ref` 重绑死锁。
