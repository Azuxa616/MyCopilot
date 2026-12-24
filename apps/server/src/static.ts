import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { Context } from 'hono';

/** 静态资源扩展名到 Content-Type 的显式映射；未知扩展名回退为 application/octet-stream。 */
const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

const DEFAULT_MIME = 'application/octet-stream';
const HTML_MIME = 'text/html; charset=utf-8';

/** 根据文件扩展名返回 Content-Type（大小写不敏感）。 */
export function mimeTypeFor(filePath: string): string {
  return MIME_TYPES[extname(filePath).toLowerCase()] ?? DEFAULT_MIME;
}

/**
 * 将请求路径解析为 publicDir 内的绝对文件路径。
 * 解析后若逃逸出 publicDir（例如含 `../`）或包含 NUL 字节，返回 null。
 * `/` 映射为 `index.html`。
 */
export function resolvePublicPath(publicDir: string, requestPath: string): string | null {
  if (requestPath.includes('\0')) return null;
  const root = resolve(publicDir);
  const prefix = root.endsWith(sep) ? root : root + sep;
  const relative = requestPath.replace(/^\/+/, '');
  const target = resolve(root, relative === '' ? 'index.html' : relative);
  if (target !== root && !target.startsWith(prefix)) return null;
  return target;
}

async function tryReadRegularFile(filePath: string): Promise<Buffer | null> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return null;
    return await readFile(filePath);
  } catch {
    return null;
  }
}

/**
 * 单容器模式的静态文件兜底处理器。
 * - `/api/*` 未命中路由时返回 404 JSON，不回退到 index.html；
 * - 存在的文件按扩展名设置 Content-Type；
 * - 其余路径回退到 index.html（SPA 路由），以 text/html 返回；
 * - 越界路径（路径穿越）直接返回 404。
 */
export function createStaticHandler(publicDir: string) {
  const root = resolve(publicDir);

  return async (c: Context): Promise<Response> => {
    const requestPath = c.req.path;

    if (requestPath === '/api' || requestPath.startsWith('/api/')) {
      return c.json({ code: 404, msg: 'Not Found', data: null }, 404);
    }

    const filePath = resolvePublicPath(root, requestPath);
    if (filePath === null) {
      return c.json({ code: 404, msg: 'Not Found', data: null }, 404);
    }

    const asset = await tryReadRegularFile(filePath);
    if (asset) {
      return c.body(new Uint8Array(asset), 200, { 'Content-Type': mimeTypeFor(filePath) });
    }

    const index = await tryReadRegularFile(resolve(root, 'index.html'));
    if (index) {
      return c.body(new Uint8Array(index), 200, { 'Content-Type': HTML_MIME });
    }

    return c.json({ code: 404, msg: 'Not Found', data: null }, 404);
  };
}
