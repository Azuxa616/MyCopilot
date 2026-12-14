/**
 * 资产路由（docs/2026-09-30-attachment-assets-multimodal-design.md）。
 *
 * 挂载于 `/api/assets`（见 index.ts）。上传即资产化：校验 → 落盘 →
 * 元数据入库。列表端点供 @file 引用选择器与资产库消费。
 */
import { Hono } from 'hono';
import { createHash } from 'node:crypto';
import type { VisualAssetPayload } from '@my-copilot/shared';
import { createAsset, getAsset, listRecentAssets } from '../repo/asset.js';
import { writeAssetFile, readAssetFile } from '../attachment/storage.js';
import { detectKind } from '../attachment/kind.js';
import { parseVisualEnvelope } from '../tools/builtins/render-visual.js';

export const assetsApp = new Hono();

function isActiveContentMime(mimeType: string): boolean {
  const essence = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return essence === 'text/html' || essence === 'image/svg+xml';
}

function maxAttachmentBytes(): number {
  return (Number(process.env.MAX_ATTACHMENT_SIZE_MB) || 10) * 1024 * 1024;
}

/** 上传附件为资产：multipart 字段 file。 */
assetsApp.post('/', async (c) => {
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return c.json({ code: 400, msg: '缺少 file 字段', data: {} }, 400);
  }
  const maxBytes = maxAttachmentBytes();
  if (file.size > maxBytes) {
    return c.json(
      { code: 413, msg: `文件超过 ${maxBytes / 1024 / 1024} MB 上限`, data: {} },
      413,
    );
  }
  const data = Buffer.from(await file.arrayBuffer());
  const kind = detectKind(file.name, file.type, data);
  const asset = createAsset({
    name: file.name,
    mimeType: file.type || 'application/octet-stream',
    size: data.length,
    kind,
    sha256: createHash('sha256').update(data).digest('hex'),
  });
  await writeAssetFile(asset.id, data);
  return c.json({ code: 200, msg: 'ok', data: asset }, 201);
});

/** 资产列表（@file 引用选择器与资产库的候选源；name 为文件名子串过滤）。 */
assetsApp.get('/', (c) => {
  const name = c.req.query('name')?.trim().toLowerCase();
  const limit = Math.min(Number(c.req.query('limit')) || 50, 200);
  const all = listRecentAssets(limit);
  const data = name ? all.filter((a) => a.name.toLowerCase().includes(name)) : all;
  return c.json({ code: 200, msg: 'ok', data });
});

/** 资产元数据。 */
assetsApp.get('/:id/meta', (c) => {
  const asset = getAsset(c.req.param('id'));
  if (!asset) return c.json({ code: 404, msg: '资产不存在', data: {} }, 404);
  return c.json({ code: 200, msg: 'ok', data: asset });
});

/** 原始字节流（图片/PDF 预览数据源；资产不可变 → immutable 缓存头；HTML/SVG 强制沙箱下载防同源脚本执行）。 */
assetsApp.get('/:id/raw', async (c) => {
  const asset = getAsset(c.req.param('id'));
  if (!asset) return c.json({ code: 404, msg: '资产不存在', data: {} }, 404);
  try {
    const buf = await readAssetFile(asset.id);
    const headers: Record<string, string> = {
      'Content-Type': asset.mimeType,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    };
    if (isActiveContentMime(asset.mimeType)) {
      headers['Content-Security-Policy'] = 'sandbox';
      headers['Content-Disposition'] = 'attachment';
    }
    return new Response(new Uint8Array(buf), { headers });
  } catch {
    return c.json({ code: 404, msg: '资产文件缺失', data: {} }, 404);
  }
});

/** 可视化图解资产（仅放行 kind === 'visual'，解包 JSON 信封返回 VisualAssetPayload）。 */
assetsApp.get('/:id/visual', async (c) => {
  const asset = getAsset(c.req.param('id'));
  if (!asset || asset.kind !== 'visual') {
    return c.json({ code: 404, msg: '可视化资产不存在', data: {} }, 404);
  }
  let rawText: string;
  try {
    const buf = await readAssetFile(asset.id);
    rawText = buf.toString('utf8');
  } catch {
    return c.json({ code: 404, msg: '资产文件缺失', data: {} }, 404);
  }
  const envelope = parseVisualEnvelope(rawText);
  if (!envelope) {
    return c.json({ code: 500, msg: '可视化资产信封损坏', data: {} }, 500);
  }
  const payload: VisualAssetPayload = {
    assetId: asset.id,
    title: envelope.title,
    summary: envelope.summary,
    initHeight: envelope.initHeight,
    mimeType: 'text/html',
    html: envelope.html,
    createdAt: asset.createdAt,
    ...(envelope.parentAssetId ? { parentAssetId: envelope.parentAssetId } : {}),
  };
  c.header('Cache-Control', 'private, max-age=31536000, immutable');
  return c.json({ code: 200, msg: 'ok', data: payload });
});
