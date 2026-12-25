/**
 * 富文本 / SVG 短动画内联可视化输出 L1 冻结契约（Issue #17）。
 *
 * 约定：
 * - visual 资产以 UTF-8 JSON 信封存盘（mimeType = application/json），零迁移防 /raw 同源脚本执行；
 * - GET /api/assets/:id/visual 解包返回 VisualAssetPayload；
 * - render_visual 工具仅返回精简 RenderVisualToolResult（含独立行锚点 `::visual[<assetId>]`）。
 */

export const VISUAL_LIMITS = {
  maxTitleLength: 120,
  maxSummaryLength: 300,
  maxHtmlBytes: 256 * 1024,
  minInitHeight: 160,
  maxInitHeight: 900,
  defaultInitHeight: 360,
} as const;

export interface VisualAssetPayload {
  assetId: string;
  title: string;
  summary: string;
  initHeight: number;
  mimeType: 'text/html';
  html: string;
  createdAt: number;
  parentAssetId?: string;
}

export interface RenderVisualToolResult {
  kind: 'visual';
  assetId: string;
  title: string;
  summary: string;
  initHeight: number;
  /** 固定格式：`::visual[<assetId>]` */
  anchor: string;
  parentAssetId?: string;
}
