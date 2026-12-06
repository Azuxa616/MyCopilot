import { describe, it, expect, afterEach } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import type { VirtualItem } from '@tanstack/react-virtual';
import { MessageRole, MessageStatus } from '@my-copilot/shared';
import type { Message } from '@my-copilot/shared';
import {
    shouldAdjustScrollOnResize,
    useMessageVirtualizer,
} from './useMessageVirtualizer';

afterEach(cleanup);

function makeSampleMessages(): Message[] {
    return [
        {
            id: 'msg-alpha',
            sessionId: 's1',
            role: MessageRole.USER,
            content: 'hello',
            attachments: [],
            status: MessageStatus.SENT,
            createdAt: 1,
        },
        {
            id: 'msg-beta',
            sessionId: 's1',
            role: MessageRole.ASSISTANT,
            content: 'world',
            attachments: [],
            status: MessageStatus.SENT,
            createdAt: 2,
        },
    ];
}

/**
 * 补偿判定语义（修复"上滑阅读时滑块持续跳动"的核心回归）：
 *
 * TanStack Virtual 默认条件是 `item.start < scrollOffset`——只看条目顶部。
 * 流式消息横跨视口顶部时（start < scrollTop < end），它向下生长并不推移
 * 视口内内容，但默认条件会误判为需要补偿，导致 scrollTop 被程序性累加、
 * 用户被持续下推。正确语义：只有条目【完全位于视口上方】（end <= scrollTop），
 * 其尺寸变化才会推移视口内容，才需要补偿。
 */
describe('shouldAdjustScrollOnResize', () => {
    it('条目完全位于视口上方 → 补偿（上滑浏览历史时实测修正的场景）', () => {
        expect(shouldAdjustScrollOnResize({ start: 0, end: 200 }, 500)).toBe(true);
    });

    it('条目横跨视口顶部（流式增长场景）→ 不补偿', () => {
        // start < scrollTop < end：视口内看到的是消息中部，向下生长不影响它
        expect(shouldAdjustScrollOnResize({ start: 300, end: 3000 }, 1000)).toBe(false);
    });

    it('条目完全在视口内或视口下方 → 不补偿', () => {
        expect(shouldAdjustScrollOnResize({ start: 1200, end: 1500 }, 1000)).toBe(false);
        expect(shouldAdjustScrollOnResize({ start: 5000, end: 6000 }, 1000)).toBe(false);
    });

    it('scrollOffset 未初始化（null）→ 不补偿', () => {
        expect(shouldAdjustScrollOnResize({ start: 0, end: 200 }, null)).toBe(false);
    });

    it('边界：item.end 恰好等于 scrollTop → 视为上方，补偿', () => {
        expect(shouldAdjustScrollOnResize({ start: 0, end: 500 }, 500)).toBe(true);
    });
});

describe('useMessageVirtualizer', () => {
    it('配置 paddingStart 为 40、overscan 为 15 且 getItemKey 优先命中消息 id（越界回退索引）', () => {
        const messages = makeSampleMessages();
        const containerRef = { current: null };
        const { result } = renderHook(() =>
            useMessageVirtualizer({ messages, containerRef }),
        );

        expect(result.current.options.paddingStart).toBe(40);
        expect(result.current.getTotalSize()).toBeGreaterThan(40);
        expect(result.current.measurementsCache[0]?.start).toBe(40);
        expect(result.current.options.overscan).toBe(15);
        expect(result.current.options.getItemKey(0)).toBe('msg-alpha');
        expect(result.current.options.getItemKey(1)).toBe('msg-beta');
        expect(result.current.options.getItemKey(99)).toBe(99);
    });

    it('注入 shouldAdjustScrollPositionOnItemSizeChange：仅条目完全位于视口上方时返回 true', () => {
        const messages = makeSampleMessages();
        const containerRef = { current: null };
        const { result } = renderHook(() =>
            useMessageVirtualizer({ messages, containerRef }),
        );

        const predicate = result.current.shouldAdjustScrollPositionOnItemSizeChange;
        expect(predicate).toBeDefined();
        if (!predicate) return;

        result.current.scrollOffset = 1000;

        const aboveItem: VirtualItem = {
            key: 'msg-alpha',
            index: 0,
            start: 0,
            end: 200,
            size: 200,
            lane: 0,
        };
        const straddlingItem: VirtualItem = {
            key: 'msg-beta',
            index: 1,
            start: 300,
            end: 3000,
            size: 2700,
            lane: 0,
        };

        expect(predicate(aboveItem, 50, result.current)).toBe(true);
        expect(predicate(straddlingItem, 50, result.current)).toBe(false);
    });
});
