import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { errorMiddleware } from '../../middleware/error.js';
import { messagesApp } from '../messages.js';

vi.mock('../../repo/session.js', () => ({
  getSession: vi.fn(),
}));

vi.mock('../../repo/model.js', () => ({
  getModel: vi.fn(),
}));

vi.mock('../../repo/provider.js', () => ({
  getProvider: vi.fn(),
}));

vi.mock('../../repo/message.js', () => ({
  listMessagesBySession: vi.fn(),
  createMessage: vi.fn(),
  deleteMessage: vi.fn(),
}));

vi.mock('../../attachment/send-pipeline.js', () => ({
  resolveAssetsFromFiles: vi.fn(),
  resolveAssetsFromIds: vi.fn(),
}));

vi.mock('../../streaming/lifecycle.js', () => ({
  streamMessageHandler: vi.fn(),
}));

vi.mock('../../streaming/stop.js', () => ({
  stopStreamHandler: vi.fn(),
}));

import { getSession } from '../../repo/session.js';
import { getModel } from '../../repo/model.js';
import { getProvider } from '../../repo/provider.js';
import { listMessagesBySession, deleteMessage } from '../../repo/message.js';
import { resolveAssetsFromFiles, resolveAssetsFromIds } from '../../attachment/send-pipeline.js';
import { streamMessageHandler } from '../../streaming/lifecycle.js';
import { stopStreamHandler } from '../../streaming/stop.js';
import type { SendAttachmentOutcome } from '../../attachment/send-pipeline.js';

function emptyOutcome(): SendAttachmentOutcome {
  return { attachmentsMeta: [], attachmentTexts: [], imageParts: [], warnings: [] };
}

type ApiResponse = {
  code: number;
  msg: string;
  data: Record<string, unknown>;
};

function createTestApp() {
  const app = new Hono();
  app.onError(errorMiddleware());
  app.route('/sessions/:sessionId/messages', messagesApp);
  return app;
}

describe('messages route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveAssetsFromFiles).mockResolvedValue(emptyOutcome());
    vi.mocked(resolveAssetsFromIds).mockResolvedValue(emptyOutcome());
  });

  it('POST / returns SSE response', async () => {
    const mockSession = { id: 's1', title: 'Test', modelId: 'm1', createdAt: 1, updatedAt: 1 };
    const mockModel = { id: 'm1', providerId: 'p1', name: 'gpt-4', enabled: true, createdAt: 1, updatedAt: 1 };
    const mockProvider = { id: 'p1', name: 'OpenAI', type: 'openai' as const, baseUrl: 'https://api.openai.com', apiKey: 'sk-test', enabled: true, apiPathMode: 'auto' as const, createdAt: 1, updatedAt: 1 };

    vi.mocked(getSession).mockReturnValue(mockSession);
    vi.mocked(getModel).mockReturnValue(mockModel);
    vi.mocked(getProvider).mockReturnValue(mockProvider);
    vi.mocked(listMessagesBySession).mockReturnValue([]);

    const sseResponse = new Response('sse-stream', { headers: { 'content-type': 'text/event-stream' } });
    vi.mocked(streamMessageHandler).mockReturnValue(sseResponse);

    const app = createTestApp();
    const form = new FormData();
    form.append('content', 'hello');

    const res = await app.request('/sessions/s1/messages', { method: 'POST', body: form });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    expect(streamMessageHandler).toHaveBeenCalled();
  });

  it('POST / JSON body：assetIds 引用图片资产 → content 投影 + parts + 附件注入', async () => {
    const mockSession = { id: 's1', title: 'Test', modelId: 'm1', createdAt: 1, updatedAt: 1 };
    const mockModel = { id: 'm1', providerId: 'p1', name: 'gpt-4o', enabled: true, createdAt: 1, updatedAt: 1 };
    const mockProvider = { id: 'p1', name: 'OpenAI', type: 'openai' as const, baseUrl: 'https://api.openai.com', apiKey: 'sk-test', enabled: true, apiPathMode: 'auto' as const, createdAt: 1, updatedAt: 1 };
    vi.mocked(getSession).mockReturnValue(mockSession);
    vi.mocked(getModel).mockReturnValue(mockModel);
    vi.mocked(getProvider).mockReturnValue(mockProvider);
    vi.mocked(listMessagesBySession).mockReturnValue([]);
    vi.mocked(streamMessageHandler).mockReturnValue(
      new Response('sse', { headers: { 'content-type': 'text/event-stream' } }),
    );
    vi.mocked(resolveAssetsFromIds).mockResolvedValue({
      attachmentsMeta: [
        { assetId: 'a1', name: 'photo.png', type: 'image/png', size: 8 },
        { assetId: 'a2', name: 'note.txt', type: 'text/plain', size: 3 },
      ],
      attachmentTexts: [{ name: 'note.txt', content: 'NOTE' }],
      imageParts: [{ type: 'image', assetId: 'a1' }],
      warnings: [],
    });

    const app = createTestApp();
    const res = await app.request('/sessions/s1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: '看图', assetIds: ['a1', 'a2'] }),
    });

    expect(res.status).toBe(200);
    expect(resolveAssetsFromIds).toHaveBeenCalledWith(['a1', 'a2']);
    const params = vi.mocked(streamMessageHandler).mock.calls[0]![1]!;
    expect(params.userMessage.parts).toEqual([{ type: 'image', assetId: 'a1' }]);
    expect(params.userMessage.content).toBe('[图片: photo.png]\n看图');
    expect(params.userMessage.attachments).toHaveLength(2);
    expect(params.attachments).toEqual([{ name: 'note.txt', content: 'NOTE' }]);
  });

  it('POST / JSON body：缺少 content → 400', async () => {
    vi.mocked(getSession).mockReturnValue({ id: 's1', title: 'T', modelId: 'm1', createdAt: 1, updatedAt: 1 });
    const app = createTestApp();
    const res = await app.request('/sessions/s1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ assetIds: [] }),
    });
    expect(res.status).toBe(400);
  });

  it('POST / JSON body：未知资产 → 422（保持既有契约）', async () => {
    vi.mocked(getSession).mockReturnValue({ id: 's1', title: 'T', modelId: 'm1', createdAt: 1, updatedAt: 1 });
    vi.mocked(resolveAssetsFromIds).mockResolvedValue({
      ...emptyOutcome(),
      warnings: ['资产不存在: ghost'],
    });
    const app = createTestApp();
    const res = await app.request('/sessions/s1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'hi', assetIds: ['ghost'] }),
    });
    expect(res.status).toBe(422);
    const body = (await res.json()) as ApiResponse;
    expect(body.msg).toContain('ghost');
    expect(streamMessageHandler).not.toHaveBeenCalled();
  });

  it('POST / rejects attachment parse failures before starting the model', async () => {
    const mockSession = { id: 's1', title: 'Test', modelId: 'm1', createdAt: 1, updatedAt: 1 };
    const mockModel = { id: 'm1', providerId: 'p1', name: 'gpt-4', enabled: true, createdAt: 1, updatedAt: 1 };
    const mockProvider = { id: 'p1', name: 'OpenAI', type: 'openai' as const, baseUrl: 'https://api.openai.com', apiKey: 'sk-test', enabled: true, apiPathMode: 'auto' as const, createdAt: 1, updatedAt: 1 };

    vi.mocked(getSession).mockReturnValue(mockSession);
    vi.mocked(getModel).mockReturnValue(mockModel);
    vi.mocked(getProvider).mockReturnValue(mockProvider);
    vi.mocked(resolveAssetsFromFiles).mockResolvedValue({
      ...emptyOutcome(),
      warnings: ['legacy.doc: Unsupported file type: .doc'],
    });

    const app = createTestApp();
    const form = new FormData();
    form.append('content', 'read this');
    form.append('files[]', new File(['legacy'], 'legacy.doc', { type: 'application/msword' }));

    const res = await app.request('/sessions/s1/messages', { method: 'POST', body: form });

    expect(res.status).toBe(422);
    const body = await res.json() as { msg: string };
    expect(body.msg).toContain('legacy.doc');
    expect(streamMessageHandler).not.toHaveBeenCalled();
  });

  it('POST / returns 404 when session not found', async () => {
    vi.mocked(getSession).mockReturnValue(undefined);

    const app = createTestApp();
    const form = new FormData();
    form.append('content', 'hello');

    const res = await app.request('/sessions/s1/messages', { method: 'POST', body: form });
    expect(res.status).toBe(404);
    const body = (await res.json()) as ApiResponse;
    expect(body.code).toBe(404);
  });

  it('POST / returns 400 when no model configured', async () => {
    vi.mocked(getSession).mockReturnValue({ id: 's1', title: 'Test', modelId: null, createdAt: 1, updatedAt: 1 });

    const app = createTestApp();
    const form = new FormData();
    form.append('content', 'hello');

    const res = await app.request('/sessions/s1/messages', { method: 'POST', body: form });
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiResponse;
    expect(body.code).toBe(400);
    expect(body.msg).toContain('No model configured');
  });

  it('POST / returns 400 when model not found', async () => {
    vi.mocked(getSession).mockReturnValue({ id: 's1', title: 'Test', modelId: 'm1', createdAt: 1, updatedAt: 1 });
    vi.mocked(getModel).mockReturnValue(undefined);

    const app = createTestApp();
    const form = new FormData();
    form.append('content', 'hello');

    const res = await app.request('/sessions/s1/messages', { method: 'POST', body: form });
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiResponse;
    expect(body.code).toBe(400);
    expect(body.msg).toContain('Model not found');
  });

  it('POST / returns 400 when provider not found', async () => {
    vi.mocked(getSession).mockReturnValue({ id: 's1', title: 'Test', modelId: 'm1', createdAt: 1, updatedAt: 1 });
    vi.mocked(getModel).mockReturnValue({ id: 'm1', providerId: 'p1', name: 'gpt-4', enabled: true, createdAt: 1, updatedAt: 1 });
    vi.mocked(getProvider).mockReturnValue(undefined);

    const app = createTestApp();
    const form = new FormData();
    form.append('content', 'hello');

    const res = await app.request('/sessions/s1/messages', { method: 'POST', body: form });
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiResponse;
    expect(body.code).toBe(400);
    expect(body.msg).toContain('Provider not found');
  });

  it('POST / returns 400 when model is disabled', async () => {
    vi.mocked(getSession).mockReturnValue({ id: 's1', title: 'Test', modelId: 'm1', createdAt: 1, updatedAt: 1 });
    vi.mocked(getModel).mockReturnValue({ id: 'm1', providerId: 'p1', name: 'gpt-4', enabled: false, createdAt: 1, updatedAt: 1 });
    vi.mocked(getProvider).mockReturnValue({ id: 'p1', name: 'OpenAI', type: 'openai' as const, baseUrl: 'https://api.openai.com', apiKey: 'sk-test', enabled: true, apiPathMode: 'auto' as const, createdAt: 1, updatedAt: 1 });

    const app = createTestApp();
    const form = new FormData();
    form.append('content', 'hello');

    const res = await app.request('/sessions/s1/messages', { method: 'POST', body: form });
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiResponse;
    expect(body.code).toBe(400);
    expect(body.msg).toContain('Model is disabled');
    expect(streamMessageHandler).not.toHaveBeenCalled();
  });

  it('POST / returns 400 when provider is disabled', async () => {
    vi.mocked(getSession).mockReturnValue({ id: 's1', title: 'Test', modelId: 'm1', createdAt: 1, updatedAt: 1 });
    vi.mocked(getModel).mockReturnValue({ id: 'm1', providerId: 'p1', name: 'gpt-4', enabled: true, createdAt: 1, updatedAt: 1 });
    vi.mocked(getProvider).mockReturnValue({ id: 'p1', name: 'OpenAI', type: 'openai' as const, baseUrl: 'https://api.openai.com', apiKey: 'sk-test', enabled: false, apiPathMode: 'auto' as const, createdAt: 1, updatedAt: 1 });

    const app = createTestApp();
    const form = new FormData();
    form.append('content', 'hello');

    const res = await app.request('/sessions/s1/messages', { method: 'POST', body: form });
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiResponse;
    expect(body.code).toBe(400);
    expect(body.msg).toContain('Provider is disabled');
  });

  it('POST /stop calls stopStreamHandler', async () => {
    const stopResponse = new Response(JSON.stringify({ code: 0, msg: 'ok', data: { stopped: true } }), {
      headers: { 'content-type': 'application/json' },
    });
    vi.mocked(stopStreamHandler).mockReturnValue(stopResponse);

    const app = createTestApp();
    const res = await app.request('/sessions/s1/messages/stop', { method: 'POST' });
    expect(res.status).toBe(200);
    expect(stopStreamHandler).toHaveBeenCalledWith(expect.anything(), { sessionId: 's1' });
  });

  it('DELETE /:id deletes message', async () => {
    vi.mocked(deleteMessage).mockReturnValue(true);

    const app = createTestApp();
    const res = await app.request('/sessions/s1/messages/msg1', { method: 'DELETE' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ApiResponse;
    expect(body.data.deleted).toBe(true);
  });

  it('DELETE /:id returns 404 when not found', async () => {
    vi.mocked(deleteMessage).mockReturnValue(false);

    const app = createTestApp();
    const res = await app.request('/sessions/s1/messages/msg1', { method: 'DELETE' });
    expect(res.status).toBe(404);
    const body = (await res.json()) as ApiResponse;
    expect(body.code).toBe(404);
  });

  it('POST / 解析 enforcedSkillIds / referencedSessionIds 并透传 lifecycle（plan A JSON 形态）', async () => {
    const mockSession = { id: 's1', title: 'Test', modelId: 'm1', createdAt: 1, updatedAt: 1 };
    const mockModel = { id: 'm1', providerId: 'p1', name: 'gpt-4', enabled: true, createdAt: 1, updatedAt: 1 };
    const mockProvider = { id: 'p1', name: 'OpenAI', type: 'openai' as const, baseUrl: 'https://api.openai.com', apiKey: 'sk-test', enabled: true, apiPathMode: 'auto' as const, createdAt: 1, updatedAt: 1 };

    vi.mocked(getSession).mockReturnValue(mockSession);
    vi.mocked(getModel).mockReturnValue(mockModel);
    vi.mocked(getProvider).mockReturnValue(mockProvider);
    vi.mocked(listMessagesBySession).mockReturnValue([]);
    vi.mocked(streamMessageHandler).mockReturnValue(
      new Response('sse-stream', { headers: { 'content-type': 'text/event-stream' } }),
    );

    const app = createTestApp();
    const res = await app.request('/sessions/s1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: 'hello',
        enforcedSkillIds: ['beta', 'gamma'],
        referencedSessionIds: ['sess-9'],
      }),
    });

    expect(res.status).toBe(200);
    expect(streamMessageHandler).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        sessionId: 's1',
        enforcedSkillIds: ['beta', 'gamma'],
        referencedSessionIds: ['sess-9'],
      }),
    );
  });

  it('POST / 对非法 id 列表字段静默修正（非数组忽略；非字符串/空白元素过滤；超限截断）', async () => {
    const mockSession = { id: 's1', title: 'Test', modelId: 'm1', createdAt: 1, updatedAt: 1 };
    const mockModel = { id: 'm1', providerId: 'p1', name: 'gpt-4', enabled: true, createdAt: 1, updatedAt: 1 };
    const mockProvider = { id: 'p1', name: 'OpenAI', type: 'openai' as const, baseUrl: 'https://api.openai.com', apiKey: 'sk-test', enabled: true, apiPathMode: 'auto' as const, createdAt: 1, updatedAt: 1 };

    vi.mocked(getSession).mockReturnValue(mockSession);
    vi.mocked(getModel).mockReturnValue(mockModel);
    vi.mocked(getProvider).mockReturnValue(mockProvider);
    vi.mocked(listMessagesBySession).mockReturnValue([]);
    vi.mocked(streamMessageHandler).mockReturnValue(
      new Response('sse-stream', { headers: { 'content-type': 'text/event-stream' } }),
    );

    const app = createTestApp();
    const res = await app.request('/sessions/s1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: 'hi',
        enforcedSkillIds: 'not-an-array',
        referencedSessionIds: ['', 42, 'sess-9'],
      }),
    });

    expect(res.status).toBe(200);
    expect(streamMessageHandler).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ referencedSessionIds: ['sess-9'] }),
    );
    // 非法字段被修正为 undefined（不进 objectContaining 的键值断言口径）
    const call = vi.mocked(streamMessageHandler).mock.calls[0]!;
    expect(call[1]?.enforcedSkillIds).toBeUndefined();
  });
});
