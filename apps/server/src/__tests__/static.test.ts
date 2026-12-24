import { it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { createStaticHandler, resolvePublicPath } from '../static.js';

it('static serving sets MIME types and blocks path traversal', async () => {
  const base = mkdtempSync(join(tmpdir(), 'mycopilot-static-'));
  const publicDir = join(base, 'public');
  mkdirSync(join(publicDir, 'assets'), { recursive: true });
  writeFileSync(join(publicDir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(publicDir, 'assets', 'app.js'), 'export const a = 1;');
  writeFileSync(join(publicDir, 'assets', 'mod.mjs'), 'export {};');
  writeFileSync(join(publicDir, 'assets', 'style.css'), 'body{}');
  writeFileSync(join(publicDir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(join(publicDir, 'icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(join(publicDir, 'blob.bin'), Buffer.from([0x00, 0x01]));
  // Sensitive file that lives outside the public directory.
  writeFileSync(join(base, 'secret.txt'), 'TOP-SECRET');

  const app = new Hono();
  app.get('*', createStaticHandler(publicDir));

  try {
    // MIME types for static assets
    const js = await app.request('/assets/app.js');
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(await js.text()).toBe('export const a = 1;');

    const mjs = await app.request('/assets/mod.mjs');
    expect(mjs.headers.get('content-type')).toBe('text/javascript; charset=utf-8');

    const css = await app.request('/assets/style.css');
    expect(css.headers.get('content-type')).toBe('text/css; charset=utf-8');

    const svg = await app.request('/logo.svg');
    expect(svg.headers.get('content-type')).toBe('image/svg+xml');

    const png = await app.request('/icon.png');
    expect(png.headers.get('content-type')).toBe('image/png');

    const bin = await app.request('/blob.bin');
    expect(bin.headers.get('content-type')).toBe('application/octet-stream');

    // Root and SPA client routes fall back to index.html as HTML
    const root = await app.request('/');
    expect(root.status).toBe(200);
    expect(root.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await root.text()).toContain('id="root"');

    const spa = await app.request('/sessions/abc');
    expect(spa.status).toBe(200);
    expect(spa.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await spa.text()).toContain('id="root"');

    // Unmatched API paths must not fall back to index.html
    const api = await app.request('/api/sessions/missing');
    expect(api.status).toBe(404);
    expect(await api.text()).not.toContain('id="root"');

    // Traversal: encoded separator is not a real path segment, so it must never
    // resolve to the file outside publicDir.
    const traversal = await app.request('/..%2fsecret.txt');
    expect(await traversal.text()).not.toContain('TOP-SECRET');

    // Boundary check on the resolved path itself
    expect(resolvePublicPath(publicDir, '/../secret.txt')).toBeNull();
    expect(resolvePublicPath(publicDir, '/assets/../../secret.txt')).toBeNull();
    expect(resolvePublicPath(publicDir, '/..')).toBeNull();
    expect(resolvePublicPath(publicDir, '/assets/app.js')).toBe(
      join(publicDir, 'assets', 'app.js'),
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
