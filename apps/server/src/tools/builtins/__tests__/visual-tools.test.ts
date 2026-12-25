import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VISUAL_LIMITS, type RenderVisualToolResult, type VisualAssetPayload } from '@my-copilot/shared';
import { initDatabase, getDb } from '../../../db/index.js';
import { createAsset, getAsset } from '../../../repo/asset.js';
import { readAssetFile } from '../../../attachment/storage.js';
import { renderVisualExecutor } from '../render-visual.js';
import { readVisualAssetExecutor } from '../read-visual-asset.js';

describe('render_visual & read_visual_asset builtins', () => {
  let tmpDir: string;
  let prevDataDir: string | undefined;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'mycopilot-visual-tools-'));
    prevDataDir = process.env.DATA_DIR;
    process.env.DATA_DIR = tmpDir;
    initDatabase(tmpDir);
  });

  afterEach(() => {
    getDb().close();
    if (prevDataDir === undefined) {
      delete process.env.DATA_DIR;
    } else {
      process.env.DATA_DIR = prevDataDir;
    }
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('render_visual 将裸 SVG 包裹为居中响应式 HTML 并以 JSON 信封安全落盘', async () => {
    const svg = '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" /></svg>';
    const res = await renderVisualExecutor.execute(
      {
        title: '圆形动画',
        summary: '演示基本 SVG 自动包裹',
        html: svg,
        initHeight: 420,
      },
      { sessionId: 's1' },
    );

    expect(res.isError).toBeUndefined();
    const parsed = JSON.parse(res.content[0]!.text) as RenderVisualToolResult;
    expect(parsed.kind).toBe('visual');
    expect(parsed.title).toBe('圆形动画');
    expect(parsed.summary).toBe('演示基本 SVG 自动包裹');
    expect(parsed.initHeight).toBe(420);
    expect(parsed.anchor).toBe(`::visual[${parsed.assetId}]`);

    const asset = getAsset(parsed.assetId);
    expect(asset).toBeDefined();
    expect(asset?.kind).toBe('visual');
    expect(asset?.mimeType).toBe('application/json');
    expect(asset?.source).toBe('agent');

    const rawFile = (await readAssetFile(parsed.assetId)).toString('utf8');
    const envelope = JSON.parse(rawFile) as { html: string; title: string };
    expect(envelope.title).toBe('圆形动画');
    expect(envelope.html).toContain('<!doctype html>');
    expect(envelope.html).toContain(svg);

    // read_visual_asset 可完整读回原码与元数据
    const readRes = await readVisualAssetExecutor.execute(
      { assetId: parsed.assetId },
      { sessionId: 's1' },
    );
    expect(readRes.isError).toBeUndefined();
    const payload = JSON.parse(readRes.content[0]!.text) as VisualAssetPayload;
    expect(payload.assetId).toBe(parsed.assetId);
    expect(payload.mimeType).toBe('text/html');
    expect(payload.html).toBe(envelope.html);
  });

  it('render_visual 支持完整 HTML 文档、parentAssetId 溯源与 initHeight 夹紧', async () => {
    const doc = '<!doctype html><html><body><div>interactive</div></body></html>';
    const res = await renderVisualExecutor.execute(
      {
        title: '迭代版本 v2',
        summary: '增加滑块控制',
        html: doc,
        initHeight: 1500,
        parentAssetId: 'prev-asset-1',
      },
      { sessionId: 's1' },
    );

    expect(res.isError).toBeUndefined();
    const parsed = JSON.parse(res.content[0]!.text) as RenderVisualToolResult;
    expect(parsed.initHeight).toBe(VISUAL_LIMITS.maxInitHeight);
    expect(parsed.parentAssetId).toBe('prev-asset-1');

    const readRes = await readVisualAssetExecutor.execute(
      { assetId: parsed.assetId },
      { sessionId: 's1' },
    );
    const payload = JSON.parse(readRes.content[0]!.text) as VisualAssetPayload;
    expect(payload.html).toBe(doc);
    expect(payload.parentAssetId).toBe('prev-asset-1');
  });

  it('render_visual 拦截超长标题、超长摘要与超过 256KB 的 HTML', async () => {
    const longTitle = await renderVisualExecutor.execute(
      { title: 'a'.repeat(VISUAL_LIMITS.maxTitleLength + 1), summary: 'ok', html: '<svg/>' },
      { sessionId: 's1' },
    );
    expect(longTitle.isError).toBe(true);

    const longSummary = await renderVisualExecutor.execute(
      { title: 'ok', summary: 's'.repeat(VISUAL_LIMITS.maxSummaryLength + 1), html: '<svg/>' },
      { sessionId: 's1' },
    );
    expect(longSummary.isError).toBe(true);

    const hugeHtml = await renderVisualExecutor.execute(
      { title: 'ok', summary: 'ok', html: 'x'.repeat(VISUAL_LIMITS.maxHtmlBytes + 1) },
      { sessionId: 's1' },
    );
    expect(hugeHtml.isError).toBe(true);
  });

  it('read_visual_asset 拒绝非 visual 资产与不存在的资产', async () => {
    const imgAsset = createAsset({
      name: 'photo.png',
      mimeType: 'image/png',
      size: 4,
      kind: 'image',
      sha256: 'deadbeef',
      source: 'upload',
    });

    const nonVisualRes = await readVisualAssetExecutor.execute(
      { assetId: imgAsset.id },
      { sessionId: 's1' },
    );
    expect(nonVisualRes.isError).toBe(true);

    const missingRes = await readVisualAssetExecutor.execute(
      { assetId: 'non-existent-id' },
      { sessionId: 's1' },
    );
    expect(missingRes.isError).toBe(true);
  });
});
