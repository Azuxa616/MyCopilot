import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Context } from 'hono';

let mockActiveStreams = new Set<string>();

interface MockSSEStream {
  writeSSE: ReturnType<typeof vi.fn>;
  onAbort: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

let activeStreamMock: MockSSEStream;
let abortHandler: (() => void) | null = null;
let streamTask: Promise<void> | null = null;

vi.mock('hono/streaming', () => ({
  streamSSE: vi.fn((_c: unknown, cb: (stream: MockSSEStream) => Promise<void>) => {
    streamTask = cb(activeStreamMock);
    return new Response(null, { status: 200 });
  }),
}));

vi.mock('../registry.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../registry.js')>();
  return {
    ...actual,
    hasActiveRun: (sessionId: string) => mockActiveStreams.has(sessionId),
  };
});

import { appendRunEvent, closeRun } from '../registry.js';
import { attachEventsHandler } from '../attach.js';

describe('attachEventsHandler', () => {
  const makeContext = () => ({}) as unknown as Context;

  beforeEach(() => {
    mockActiveStreams = new Set<string>();
    abortHandler = null;
    streamTask = null;
    activeStreamMock = {
      writeSSE: vi.fn(async () => undefined),
      onAbort: vi.fn((cb: () => void) => {
        abortHandler = cb;
      }),
      close: vi.fn(),
    };
  });

  afterEach(() => {
    closeRun('sess-idle');
    closeRun('sess-order');
    closeRun('sess-err');
    closeRun('sess-close');
    closeRun('sess-abort');
  });

  it('writes idle event and returns when no run is active', async () => {
    attachEventsHandler(makeContext(), { sessionId: 'sess-idle' });
    await streamTask;
    expect(activeStreamMock.writeSSE).toHaveBeenCalledWith({ event: 'idle', data: '{}' });
  });

  it('queues live frames during replay and flushes in strict order without interleaving', async () => {
    mockActiveStreams.add('sess-order');
    appendRunEvent('sess-order', { event: 'placeholder', data: '1' });
    appendRunEvent('sess-order', { event: 'delta', data: '2' });

    const written: string[] = [];
    let pushedLiveDuringReplay = false;
    activeStreamMock.writeSSE.mockImplementation(async (frame: { event: string; data: string }) => {
      written.push(`${frame.event}:${frame.data}`);
      if (frame.data === '1' && !pushedLiveDuringReplay) {
        pushedLiveDuringReplay = true;
        // 模拟重放首帧让出事件循环期间，实时新帧到达
        appendRunEvent('sess-order', { event: 'tool_result', data: '3' });
      }
      await Promise.resolve();
    });

    attachEventsHandler(makeContext(), { sessionId: 'sess-order' });
    await vi.waitFor(() => expect(written).toHaveLength(3));

    // 实时帧严格排在全量重放帧之后
    expect(written).toEqual(['placeholder:1', 'delta:2', 'tool_result:3']);

    // 结束 Run 后协程应干净退出
    mockActiveStreams.delete('sess-order');
    closeRun('sess-order');
    await streamTask;
    expect(activeStreamMock.close).toHaveBeenCalled();
  });

  it('detaches sink and terminates cleanly if writeSSE throws during replay', async () => {
    mockActiveStreams.add('sess-err');
    appendRunEvent('sess-err', { event: 'placeholder', data: '1' });
    appendRunEvent('sess-err', { event: 'delta', data: '2' });

    activeStreamMock.writeSSE.mockRejectedValueOnce(new Error('socket closed'));

    attachEventsHandler(makeContext(), { sessionId: 'sess-err' });
    await streamTask;

    expect(activeStreamMock.writeSSE).toHaveBeenCalledTimes(1);
    expect(activeStreamMock.close).toHaveBeenCalled();
  });

  it('terminates without hanging if closeRun closes sink during replay', async () => {
    mockActiveStreams.add('sess-close');
    appendRunEvent('sess-close', { event: 'placeholder', data: '1' });
    appendRunEvent('sess-close', { event: 'done', data: '{}' });

    activeStreamMock.writeSSE.mockImplementationOnce(async () => {
      mockActiveStreams.delete('sess-close');
      closeRun('sess-close');
    });

    attachEventsHandler(makeContext(), { sessionId: 'sess-close' });
    await streamTask;

    expect(activeStreamMock.close).toHaveBeenCalled();
  });

  it('detaches sink and closes when client aborts while waiting', async () => {
    mockActiveStreams.add('sess-abort');
    appendRunEvent('sess-abort', { event: 'placeholder', data: '1' });

    attachEventsHandler(makeContext(), { sessionId: 'sess-abort' });
    await vi.waitFor(() => expect(abortHandler).toBeInstanceOf(Function));

    abortHandler!();
    await streamTask;

    expect(activeStreamMock.close).toHaveBeenCalled();
  });
});
