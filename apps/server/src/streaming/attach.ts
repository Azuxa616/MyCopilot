import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import {
  attachRunSink,
  detachRunSink,
  hasActiveRun,
  type RunEventFrame,
  type RunEventSink,
} from './registry.js';

/** GET /api/sessions/:sessionId/events 的参数。 */
export interface AttachEventsParams {
  sessionId: string;
}

/**
 * SSE 重连端点（问答卡片刷新存活设计，docs/2026-10-31-question-card-design.md §5）：
 * - 无活动 Run：发一个 `idle` 事件后关闭（前端视为无事发生）。
 * - 有活动 Run：先重放缓冲帧（期间到达的实时帧入局部队列顺延），排空后再直写，
 *   直至 Run 终态或客户端断开；任意异常/早退分支均确保摘除 sink 并结束流。
 */
export function attachEventsHandler(c: Context, params: AttachEventsParams): Response {
  const { sessionId } = params;

  if (!hasActiveRun(sessionId)) {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: 'idle', data: '{}' });
    });
  }

  return streamSSE(c, async (stream) => {
    if (!hasActiveRun(sessionId)) {
      await stream.writeSSE({ event: 'idle', data: '{}' });
      return;
    }

    let clientClosed = false;
    let runEnded = false;
    let replaying = true;
    const liveQueue: RunEventFrame[] = [];
    let writeChain: Promise<void> = Promise.resolve();
    let wakeWaiter: (() => void) | null = null;

    const wake = (): void => {
      const fn = wakeWaiter;
      wakeWaiter = null;
      fn?.();
    };

    const writeFrame = async (frame: RunEventFrame): Promise<void> => {
      if (clientClosed) return;
      try {
        await stream.writeSSE(frame);
      } catch {
        clientClosed = true;
        detachRunSink(sessionId, sink);
        wake();
      }
    };

    const sink: RunEventSink = {
      write: (frame) => {
        if (clientClosed) return Promise.resolve();
        if (replaying) {
          liveQueue.push(frame);
          return Promise.resolve();
        }
        writeChain = writeChain.then(() => writeFrame(frame));
        return writeChain;
      },
      close: () => {
        if (runEnded) return;
        runEnded = true;
        wake();
      },
    };

    stream.onAbort(() => {
      clientClosed = true;
      wake();
    });

    const replay = attachRunSink(sessionId, sink);
    try {
      for (const frame of replay) {
        if (clientClosed) break;
        await writeFrame(frame);
      }

      // 排空重放期间到达的实时帧，再切换为直写模式，确保帧序严格不乱序。
      while (!clientClosed && liveQueue.length > 0) {
        const queued = liveQueue.shift()!;
        await writeFrame(queued);
      }
      replaying = false;

      if (!clientClosed && !runEnded && hasActiveRun(sessionId)) {
        await new Promise<void>((resolve) => {
          wakeWaiter = resolve;
          if (clientClosed || runEnded || !hasActiveRun(sessionId)) {
            wake();
          }
        });
      }

      await writeChain;
    } finally {
      clientClosed = true;
      detachRunSink(sessionId, sink);
      try {
        stream.close();
      } catch {
        // stream 已被框架关闭
      }
    }
  });
}
