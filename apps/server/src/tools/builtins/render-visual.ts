import { createHash } from 'node:crypto';
import {
  VISUAL_LIMITS,
  type RenderVisualToolResult,
} from '@my-copilot/shared';
import type { ToolExecutor } from '../registry.js';
import {
  builtinTool,
  errorResult,
  jsonResult,
  optionalString,
  requiredString,
} from './helpers.js';
import { createAsset } from '../../repo/asset.js';
import { writeAssetFile } from '../../attachment/storage.js';

export interface VisualAssetEnvelope {
  title: string;
  summary: string;
  initHeight: number;
  html: string;
  parentAssetId?: string;
}

const BARE_SVG_RE = /^(?:\s*<\?xml[\s\S]*?\?>)?\s*(?:<!--[\s\S]*?-->\s*)*<svg\b/i;
const FULL_DOC_RE = /<!doctype\b|<html\b/i;

/** 将裸 `<svg>...</svg>` 片段包裹为居中响应式 HTML 外壳。 */
export function normalizeVisualHtml(rawHtml: string): string {
  const trimmed = rawHtml.trim();
  if (!FULL_DOC_RE.test(trimmed) && BARE_SVG_RE.test(trimmed)) {
    return [
      '<!doctype html>',
      '<html lang="zh-CN">',
      '<head>',
      '<meta charset="utf-8" />',
      '<meta name="viewport" content="width=device-width, initial-scale=1" />',
      '<style>',
      '  * { box-sizing: border-box; }',
      '  html, body {',
      '    margin: 0;',
      '    padding: 12px;',
      '    width: 100%;',
      '    background: transparent;',
      '    color: var(--fg, #2C3E50);',
      '    font-family: system-ui, -apple-system, sans-serif;',
      '    display: flex;',
      '    align-items: center;',
      '    justify-content: center;',
      '  }',
      '  svg { max-width: 100%; height: auto; display: block; }',
      '</style>',
      '</head>',
      '<body>',
      trimmed,
      '</body>',
      '</html>',
    ].join('\n');
  }
  return trimmed;
}

/** 校验并解包 visual 资产 UTF-8 JSON 信封。 */
export function parseVisualEnvelope(rawText: string): VisualAssetEnvelope | null {
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    if (
      typeof obj.title !== 'string' ||
      typeof obj.summary !== 'string' ||
      typeof obj.initHeight !== 'number' ||
      !Number.isFinite(obj.initHeight) ||
      typeof obj.html !== 'string'
    ) {
      return null;
    }
    const parentAssetId =
      typeof obj.parentAssetId === 'string' && obj.parentAssetId.trim().length > 0
        ? obj.parentAssetId.trim()
        : undefined;
    return {
      title: obj.title,
      summary: obj.summary,
      initHeight: Math.round(obj.initHeight),
      html: obj.html,
      ...(parentAssetId ? { parentAssetId } : {}),
    };
  } catch {
    return null;
  }
}

function parseInitHeight(args: Record<string, unknown>): number {
  const value = args.initHeight;
  if (value === undefined) return VISUAL_LIMITS.defaultInitHeight;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('Parameter "initHeight" must be a finite number');
  }
  return Math.min(
    VISUAL_LIMITS.maxInitHeight,
    Math.max(VISUAL_LIMITS.minInitHeight, Math.round(value)),
  );
}

function sanitizeAssetFileName(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 60);
  return `${safe || 'visual'}.visual.json`;
}

export const renderVisualExecutor: ToolExecutor = {
  describe: () =>
    builtinTool({
      id: 'render-visual',
      name: 'render_visual',
      description:
        'Render an inline self-contained HTML or animated SVG diagram/visual in a secure sandboxed card. ' +
        'Returns a compact JSON handle with an anchor (`::visual[<assetId>]`) that must be placed on its own line in the response text.',
      fields: [
        {
          name: 'title',
          type: 'string',
          description: `Short visual title (1-${VISUAL_LIMITS.maxTitleLength} chars)`,
          required: true,
        },
        {
          name: 'summary',
          type: 'string',
          description: `One-sentence summary of what the visual illustrates (<= ${VISUAL_LIMITS.maxSummaryLength} chars)`,
          required: true,
        },
        {
          name: 'html',
          type: 'string',
          description: `Self-contained HTML document or bare <svg>...</svg> snippet (<= ${VISUAL_LIMITS.maxHtmlBytes} bytes UTF-8)`,
          required: true,
        },
        {
          name: 'initHeight',
          type: 'number',
          description: `Initial viewport height in px (${VISUAL_LIMITS.minInitHeight}-${VISUAL_LIMITS.maxInitHeight}, default ${VISUAL_LIMITS.defaultInitHeight})`,
          required: false,
        },
        {
          name: 'parentAssetId',
          type: 'string',
          description: 'Optional previous visual assetId when iterating/revising an existing visual',
          required: false,
        },
      ],
    }),

  async execute(args, context) {
    if (context.signal?.aborted) {
      return errorResult('Tool execution was cancelled');
    }

    try {
      const title = requiredString(args, 'title', VISUAL_LIMITS.maxTitleLength * 4).trim();
      if (!title) {
        return errorResult('Parameter "title" must not be empty');
      }
      if (title.length > VISUAL_LIMITS.maxTitleLength) {
        return errorResult(
          `Parameter "title" exceeds the ${VISUAL_LIMITS.maxTitleLength} character limit`,
        );
      }

      const summary = requiredString(args, 'summary', VISUAL_LIMITS.maxSummaryLength * 4).trim();
      if (summary.length > VISUAL_LIMITS.maxSummaryLength) {
        return errorResult(
          `Parameter "summary" exceeds the ${VISUAL_LIMITS.maxSummaryLength} character limit`,
        );
      }

      const rawHtml = requiredString(args, 'html', VISUAL_LIMITS.maxHtmlBytes).trim();
      if (!rawHtml) {
        return errorResult('Parameter "html" must not be empty');
      }

      const initHeight = parseInitHeight(args);
      const rawParentId = optionalString(args, 'parentAssetId', 256)?.trim();
      if (rawParentId !== undefined && rawParentId.length > 128) {
        return errorResult('Parameter "parentAssetId" exceeds the 128 character limit');
      }
      const parentAssetId = rawParentId && rawParentId.length > 0 ? rawParentId : undefined;

      const html = normalizeVisualHtml(rawHtml);
      const envelope: VisualAssetEnvelope = {
        title,
        summary,
        initHeight,
        html,
        ...(parentAssetId ? { parentAssetId } : {}),
      };

      const buf = Buffer.from(JSON.stringify(envelope), 'utf8');
      const sha256 = createHash('sha256').update(buf).digest('hex');

      const asset = createAsset({
        name: sanitizeAssetFileName(title),
        mimeType: 'application/json',
        size: buf.length,
        kind: 'visual',
        sha256,
        source: 'agent',
      });
      await writeAssetFile(asset.id, buf);

      const result: RenderVisualToolResult = {
        kind: 'visual',
        assetId: asset.id,
        title,
        summary,
        initHeight,
        anchor: `::visual[${asset.id}]`,
        ...(parentAssetId ? { parentAssetId } : {}),
      };
      return jsonResult(result);
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : String(error));
    }
  },
};
