import { describe, it, expect } from 'vitest';
import {
  VISUAL_LIMITS,
  type RenderVisualToolResult,
  type VisualAssetPayload,
} from '../visual';

describe('visual shared contracts', () => {
  it('VISUAL_LIMITS 符合 L1 冻结上限', () => {
    expect(VISUAL_LIMITS).toEqual({
      maxTitleLength: 120,
      maxSummaryLength: 300,
      maxHtmlBytes: 256 * 1024,
      minInitHeight: 160,
      maxInitHeight: 900,
      defaultInitHeight: 360,
    });
  });

  it('VisualAssetPayload 与 RenderVisualToolResult 形状完整', () => {
    const payload: VisualAssetPayload = {
      assetId: 'vis-1',
      title: '快速排序分区动画',
      summary: '双指针分区演示',
      initHeight: 360,
      mimeType: 'text/html',
      html: '<svg></svg>',
      createdAt: 1700000000000,
      parentAssetId: 'vis-0',
    };
    const result: RenderVisualToolResult = {
      kind: 'visual',
      assetId: payload.assetId,
      title: payload.title,
      summary: payload.summary,
      initHeight: payload.initHeight,
      anchor: `::visual[${payload.assetId}]`,
      parentAssetId: payload.parentAssetId,
    };
    expect(result.anchor).toBe('::visual[vis-1]');
    expect(payload.mimeType).toBe('text/html');
  });
});
