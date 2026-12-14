import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { errorMiddleware } from '../../middleware/error.js';
import { assetsApp } from '../assets.js';
import type { Asset } from '@my-copilot/shared';

vi.mock('../../repo/asset.js', () => ({
  createAsset: vi.fn(),
  getAsset: vi.fn(),
  listRecentAssets: vi.fn(),
}));

vi.mock('../../attachment/storage.js', () => ({
  writeAssetFile: vi.fn(async () => {}),
  readAssetFile: vi.fn(),
}));

import { createAsset, getAsset, listRecentAssets } from '../../repo/asset.js';
import { writeAssetFile, readAssetFile } from '../../attachment/storage.js';

function makeAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: 'a1',
    name: 'a.png',
    mimeType: 'image/png',
    size: 8,
    kind: 'image',
    sha256: 'h',
    source: 'upload',
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function createTestApp() {
  const app = new Hono();
  app.onError(errorMiddleware());
  app.route('/assets', assetsApp);
  return app;
}

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngForm(name = 'a.png', type = 'image/png'): FormData {
  const form = new FormData();
  form.append('file', new Blob([PNG_BYTES], { type }), name);
  return form;
}

describe('assets route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('POST /assets', () => {
    it('上传图片 → 201 + Asset（kind 由魔数判定）', async () => {
      vi.mocked(createAsset).mockReturnValue(makeAsset());
      const app = createTestApp();
      const res = await app.request('/assets', { method: 'POST', body: pngForm() });

      expect(res.status).toBe(201);
      const body = (await res.json()) as { data: Asset; };
      expect(body.data.kind).toBe('image');
      expect(createAsset).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'a.png', mimeType: 'image/png', size: 8, kind: 'image' }),
      );
      expect(writeAssetFile).toHaveBeenCalledWith('a1', Buffer.from(PNG_BYTES));
    });

    it('缺少 file 字段 → 400', async () => {
      const app = createTestApp();
      const form = new FormData();
      form.append('other', 'x');
      const res = await app.request('/assets', { method: 'POST', body: form });
      expect(res.status).toBe(400);
    });

    it('超限 → 413（默认 10 MB）', async () => {
      const big = new Uint8Array(11 * 1024 * 1024);
      const app = createTestApp();
      const form = new FormData();
      form.append('file', new Blob([big], { type: 'image/png' }), 'big.png');
      const res = await app.request('/assets', { method: 'POST', body: form });
      expect(res.status).toBe(413);
    });
  });

  describe('GET /assets（列表）', () => {
    it('name 子串过滤 + 透传列表', async () => {
      vi.mocked(listRecentAssets).mockReturnValue([
        makeAsset({ id: 'a1', name: 'alpha.png' }),
        makeAsset({ id: 'a2', name: 'beta.md', kind: 'markdown' }),
      ]);
      const app = createTestApp();
      const res = await app.request('/assets?name=alp');
      const body = (await res.json()) as { data: Asset[] };
      expect(body.data).toHaveLength(1);
      expect(body.data[0]!.name).toBe('alpha.png');
    });

    it('无 name → 全量', async () => {
      vi.mocked(listRecentAssets).mockReturnValue([makeAsset()]);
      const app = createTestApp();
      const res = await app.request('/assets');
      const body = (await res.json()) as { data: Asset[] };
      expect(body.data).toHaveLength(1);
    });
  });

  describe('GET /assets/:id/meta 与 /raw', () => {
    it('meta 不存在 → 404', async () => {
      vi.mocked(getAsset).mockReturnValue(undefined);
      const app = createTestApp();
      const res = await app.request('/assets/nope/meta');
      expect(res.status).toBe(404);
    });

    it('raw 返回原始字节、Content-Type 与 X-Content-Type-Options: nosniff', async () => {
      vi.mocked(getAsset).mockReturnValue(makeAsset());
      vi.mocked(readAssetFile).mockResolvedValue(Buffer.from(PNG_BYTES));
      const app = createTestApp();
      const res = await app.request('/assets/a1/raw');
      expect(res.status).toBe(200);
      expect(res.headers.get('Content-Type')).toBe('image/png');
      expect(res.headers.get('Cache-Control')).toContain('immutable');
      expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(res.headers.get('Content-Security-Policy')).toBeNull();
      expect(res.headers.get('Content-Disposition')).toBeNull();
      const buf = Buffer.from(await res.arrayBuffer());
      expect(buf.subarray(0, 4)).toEqual(Buffer.from(PNG_BYTES).subarray(0, 4));
    });

    it('raw 对 text/html 与 image/svg+xml（含参数）强制返回 sandbox CSP 与 attachment', async () => {
      const app = createTestApp();
      for (const mime of [
        'text/html',
        'text/html; charset=utf-8',
        'image/svg+xml',
        'image/svg+xml; charset=utf-8',
      ]) {
        vi.mocked(getAsset).mockReturnValue(makeAsset({ mimeType: mime }));
        vi.mocked(readAssetFile).mockResolvedValue(Buffer.from('<svg onload="alert(1)"/>'));
        const res = await app.request('/assets/a1/raw');
        expect(res.status).toBe(200);
        expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
        expect(res.headers.get('Content-Security-Policy')).toBe('sandbox');
        expect(res.headers.get('Content-Disposition')).toBe('attachment');
      }
    });

    it('raw 文件缺失 → 404', async () => {
      vi.mocked(getAsset).mockReturnValue(makeAsset());
      vi.mocked(readAssetFile).mockRejectedValue(new Error('ENOENT'));
      const app = createTestApp();
      const res = await app.request('/assets/a1/raw');
      expect(res.status).toBe(404);
    });
  });

  describe('GET /assets/:id/visual', () => {
    it('放行 visual 资产并解包 JSON 信封返回 VisualAssetPayload 与 immutable 缓存头', async () => {
      vi.mocked(getAsset).mockReturnValue(
        makeAsset({
          id: 'vis-1',
          name: 'demo.visual.json',
          kind: 'visual',
          mimeType: 'application/json',
          source: 'agent',
          createdAt: 1700000000000,
        }),
      );
      vi.mocked(readAssetFile).mockResolvedValue(
        Buffer.from(
          JSON.stringify({
            title: '排序演示',
            summary: '冒泡排序步骤',
            initHeight: 380,
            html: '<!doctype html><html><body><svg></svg></body></html>',
            parentAssetId: 'vis-0',
          }),
          'utf8',
        ),
      );
      const app = createTestApp();
      const res = await app.request('/assets/vis-1/visual');
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
      const body = (await res.json()) as {
        code: number;
        msg: string;
        data: Record<string, unknown>;
      };
      expect(body.code).toBe(200);
      expect(body.data).toEqual({
        assetId: 'vis-1',
        title: '排序演示',
        summary: '冒泡排序步骤',
        initHeight: 380,
        mimeType: 'text/html',
        html: '<!doctype html><html><body><svg></svg></body></html>',
        createdAt: 1700000000000,
        parentAssetId: 'vis-0',
      });
    });

    it('非 visual 资产（如 image）或不存在的资产 → 404', async () => {
      const app = createTestApp();
      vi.mocked(getAsset).mockReturnValue(makeAsset({ kind: 'image' }));
      expect((await app.request('/assets/a1/visual')).status).toBe(404);

      vi.mocked(getAsset).mockReturnValue(undefined);
      expect((await app.request('/assets/nope/visual')).status).toBe(404);
    });

    it('visual 资产文件缺失 → 404；信封损坏 → 500', async () => {
      const app = createTestApp();
      vi.mocked(getAsset).mockReturnValue(
        makeAsset({ id: 'vis-2', kind: 'visual', mimeType: 'application/json' }),
      );
      vi.mocked(readAssetFile).mockRejectedValueOnce(new Error('ENOENT'));
      expect((await app.request('/assets/vis-2/visual')).status).toBe(404);

      vi.mocked(readAssetFile).mockResolvedValueOnce(Buffer.from('{invalid-json', 'utf8'));
      expect((await app.request('/assets/vis-2/visual')).status).toBe(500);
    });
  });
});
