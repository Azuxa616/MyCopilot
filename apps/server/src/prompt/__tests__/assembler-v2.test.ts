import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MemoryRecord, Message, StreamEvent } from '@my-copilot/shared';
import type {
  AdapterConfig,
  ProviderAdapter,
} from '../../llm/base.js';
import {
  assembleMessagesV2,
  buildSkillsSection,
  DEFAULT_SYSTEM_PROMPT,
  type AttachmentText,
  type SkillInjection,
} from '../assembler.js';
import { listMemories } from '../../repo/memory.js';
import { createAsset } from '../../repo/asset.js';
import { writeAssetFile } from '../../attachment/storage.js';
import { initDatabase, getDb } from '../../db/index.js';

// Memory 仓储整体 mock：assembleMessagesV2 只消费 listMemories。
vi.mock('../../repo/memory.js', () => ({
  listMemories: vi.fn(),
}));

function createMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: 'msg-1',
    sessionId: 'session-1',
    role: 'user',
    content: 'Hello',
    attachments: [],
    status: 'sent',
    createdAt: Date.now(),
    ...overrides,
  };
}

const adapterConfig: AdapterConfig = {
  baseUrl: 'http://localhost',
  apiKey: 'key',
  model: 'test-model',
};

/** 构造一个 chatCompletionStream 产出单段文本的 mock adapter（真跑 summarizeHistory）。 */
function summaryAdapter(text: string): {
  adapter: ProviderAdapter;
  streamSpy: ReturnType<typeof vi.fn>;
} {
  const streamSpy = vi.fn(() => {
    const events: StreamEvent[] = [
      { type: 'content', text },
      { type: 'finish', reason: 'stop' },
    ];
    return (async function* () {
      for (const e of events) yield e;
    })();
  });
  return {
    adapter: { type: 'openai', chatCompletionStream: streamSpy },
    streamSpy,
  };
}

function memoryRecord(partials: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id: 'mem-1',
    sessionId: 's1',
    key: 'preference.lang',
    value: '用中文回复',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partials,
  };
}

describe('assembleMessagesV2', () => {
  beforeEach(() => {
    vi.mocked(listMemories).mockReset();
    vi.mocked(listMemories).mockReturnValue([]);
  });

  // ===== happy path：短 history 未超预算 =====

  it('短 history 不超预算：degraded=false，messages = system + history + user，budget 数值正确', async () => {
    const history: Message[] = [
      createMessage({ id: '1', role: 'user', content: 'Hi' }),
      createMessage({ id: '2', role: 'assistant', content: 'Hello!' }),
    ];

    const ctx = await assembleMessagesV2({
      history,
      userContent: 'New question',
      totalContextTokens: 8000,
    });

    expect(ctx.degraded).toBe(false);
    expect(ctx.messages).toHaveLength(4);
    expect(ctx.messages[0]).toEqual({
      role: 'system',
      content: DEFAULT_SYSTEM_PROMPT,
    });
    expect(ctx.messages[1]).toEqual({ role: 'user', content: 'Hi' });
    expect(ctx.messages[2]).toEqual({ role: 'assistant', content: 'Hello!' });
    expect(ctx.messages[3]).toEqual({ role: 'user', content: 'New question' });
    // budget 与 computeBudget(8000) 的分摊一致（默认六桶比例）
    expect(ctx.budget).toEqual({
      system: 480,
      tools: 1120,
      history: 2720,
      toolOutputs: 2240,
      working: 800,
      headroom: 640,
      total: 8000,
    });
  });

  // ===== 降级链第一级：策略截断（正常调度，不算降级） =====

  it('超预算触发第一级滑窗截断：messages 减少、degraded=false（一级是正常调度）', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 每条 'x'.repeat(3200) ≈ 802 tokens + 4 开销 = 806 tokens；
    // 6 条共 ≈ 4836 > history 预算 2720（8000 × 0.34）→ 触发截断。
    // 截断内部预算 = 2720 - 2000(预留) = 720，任何单链（806）都装不下 → 全部丢弃。
    const big = 'x'.repeat(3200);
    const history: Message[] = [
      createMessage({ id: 'm0', role: 'user', content: `OLD_Q1-${big}` }),
      createMessage({ id: 'm1', role: 'assistant', content: `OLD_A1-${big}` }),
      createMessage({ id: 'm2', role: 'user', content: `OLD_Q2-${big}` }),
      createMessage({ id: 'm3', role: 'assistant', content: `NEW_A2-${big}` }),
      createMessage({ id: 'm4', role: 'user', content: `NEW_Q3-${big}` }),
      createMessage({ id: 'm5', role: 'assistant', content: `NEW_A3-${big}` }),
    ];

    const ctx = await assembleMessagesV2({
      history,
      userContent: '当前问题',
      totalContextTokens: 8000,
    });

    // 历史全部被截掉：只剩 system + 当前 user
    expect(ctx.messages).toHaveLength(2);
    expect(ctx.messages[0].role).toBe('system');
    expect(ctx.messages[ctx.messages.length - 1]).toEqual({
      role: 'user',
      content: '当前问题',
    });
    const contents = ctx.messages.map((m) => m.content);
    expect(contents).not.toContain(`OLD_Q1-${big}`);
    expect(contents).not.toContain(`NEW_A3-${big}`);
    // 第一级截断后预算恢复 → 不降级、不告警
    expect(ctx.degraded).toBe(false);
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  // ===== 降级链第二级：LLM 摘要注入 =====

  it('第二级触发：超预算 + mock adapter 返回 SUMMARY_TEXT → messages 含 [Previous conversation summary]，degraded=true', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 巨大 always: true skills 文本撑爆 system 桶（480 tokens），使一级截断后仍超预算 → 进二级。
    const big = 'x'.repeat(3200);
    const history: Message[] = [
      createMessage({ id: 'm0', role: 'user', content: `Q1-${big}` }),
      createMessage({ id: 'm1', role: 'assistant', content: `A1-${big}` }),
      createMessage({ id: 'm2', role: 'user', content: `Q2-${big}` }),
      createMessage({ id: 'm3', role: 'assistant', content: `A2-${big}` }),
    ];
    // Use always: true to include full body in manifest, triggering budget overflow
    const skills: SkillInjection[] = [
      { name: 'big-skill', description: 'Big skill', triggers: ['big'], body: 'S'.repeat(4000), always: true },
    ];
    const { adapter, streamSpy } = summaryAdapter('SUMMARY_TEXT');

    const ctx = await assembleMessagesV2({
      history,
      userContent: '当前问题',
      skills,
      totalContextTokens: 8000,
      adapter,
      adapterConfig,
    });

    // 二级真实调用了 summarizeHistory（通过 mock adapter 的流）
    expect(streamSpy).toHaveBeenCalledTimes(1);
    // 摘要以 [Previous conversation summary] 消息注入
    const summaryMsg = ctx.messages.find((m) =>
      m.content?.includes('[Previous conversation summary]'),
    );
    expect(summaryMsg).toBeDefined();
    expect(summaryMsg!.content).toBe(
      '[Previous conversation summary]\n\nSUMMARY_TEXT',
    );
    // 前缀顺序：system → skills (full text for always) → 摘要消息 → user
    const summaryIdx = ctx.messages.indexOf(summaryMsg!);
    expect(ctx.messages[0].role).toBe('system');
    expect(ctx.messages[summaryIdx - 1].content).toContain('# Skill: big-skill'); // always skills get full text
    expect(ctx.messages[ctx.messages.length - 1]).toEqual({
      role: 'user',
      content: '当前问题',
    });
    // 第二级触发 → 降级
    expect(ctx.degraded).toBe(true);
    warnSpy.mockRestore();
  });

  it('第二级跳过（summarizeHistory 无 adapter 可用）→ 不注入摘要', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const big = 'x'.repeat(3200);
    const history: Message[] = [
      createMessage({ id: 'm0', role: 'user', content: `Q1-${big}` }),
      createMessage({ id: 'm1', role: 'assistant', content: `A1-${big}` }),
    ];
    // Use always: true to include full body in manifest, triggering budget overflow
    const skills: SkillInjection[] = [
      { name: 'big-skill', description: 'Big skill', triggers: ['big'], body: 'S'.repeat(4000), always: true },
    ];

    // 无 adapter + 无 adapterConfig → 二级被跳过，messages 不含摘要消息
    const ctx = await assembleMessagesV2({
      history,
      userContent: '当前问题',
      skills,
      totalContextTokens: 8000,
    });

    expect(
      ctx.messages.some((m) =>
        m.content?.includes('[Previous conversation summary]'),
      ),
    ).toBe(false);
    // system 桶持续超限 → 走到降级终点：degraded=true + 中文告警
    expect(ctx.degraded).toBe(true);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  // ===== 降级链第三级：tool 输出截断 =====

  it('第二级跳过（无 adapter）→ 直接第三级：tool 消息被截到 ≤ 2000 字符并带截断标记', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // totalContextTokens=40000 → history 预算 13600、toolOutputs 预算 11200。
    // tool 输出 46000 字符 ≈ 11504 tokens：整体 11508 ≤ 13600 → 一级快速路径
    // 原样保留（不丢消息），但 toolOutputs 桶 11506 > 11200 → 持续超预算；
    // 无 adapter → 二级跳过 → 三级把 tool 输出截到 2000 字符 + 标记。
    const hugeToolOutput = 'T'.repeat(46_000);
    const history: Message[] = [
      createMessage({
        id: 'a1',
        role: 'assistant',
        content: '',
        toolCalls: [
          { id: 'call_1', name: 'search', arguments: '{"q":"x"}' },
        ],
      }),
      createMessage({
        id: 't1',
        role: 'tool',
        content: hugeToolOutput,
        toolCallId: 'call_1',
      }),
    ];

    const ctx = await assembleMessagesV2({
      history,
      userContent: '总结一下',
      totalContextTokens: 40_000,
    });

    const toolMsg = ctx.messages.find((m) => m.role === 'tool');
    expect(toolMsg).toBeDefined();
    expect(toolMsg!.content).toBe('T'.repeat(2000) + '…[truncated]');
    expect(toolMsg!.content!.length).toBeLessThanOrEqual(
      2000 + '…[truncated]'.length,
    );
    // 链完整性：assistant 工具调用轮次仍在 tool 消息之前
    const toolIdx = ctx.messages.indexOf(toolMsg!);
    expect(ctx.messages[toolIdx - 1].role).toBe('assistant');
    // 第三级触发 → 降级；三级后预算恢复 → 不进终点告警
    expect(ctx.degraded).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  // ===== Memory 注入（RFC §4） =====

  it('Memory 注入：sessionId + repo 有记忆 → skills 之后出现 [Persistent memory] system 消息', async () => {
    vi.mocked(listMemories).mockReturnValue([
      memoryRecord({ key: 'preference.lang', value: '用中文回复' }),
      memoryRecord({
        id: 'mem-2',
        key: 'fact.city',
        value: 'Lives in Beijing',
      }),
    ]);
    const skills: SkillInjection[] = [{ name: 's1-skill', description: 'Skill S1', triggers: ['s1'], body: 'Be concise.', always: false }];

    const ctx = await assembleMessagesV2({
      history: [],
      userContent: 'Hi',
      sessionId: 's1',
      skills,
    });

    expect(vi.mocked(listMemories)).toHaveBeenCalledWith('s1');
    const memoryMsg = ctx.messages.find((m) =>
      m.content?.includes('[Persistent memory]'),
    );
    expect(memoryMsg).toBeDefined();
    expect(memoryMsg!.role).toBe('system');
    expect(memoryMsg!.content).toBe(
      '[Persistent memory]\n\n- preference.lang: 用中文回复\n- fact.city: Lives in Beijing',
    );
    // 插在 skills 之后（稳定前缀：system → skills → memory）
    const memoryIdx = ctx.messages.indexOf(memoryMsg!);
    expect(ctx.messages[memoryIdx - 1].content).toContain('- name: s1-skill');
    expect(ctx.degraded).toBe(false);
  });

  it('无 sessionId → 不读取记忆也不注入；repo 无记忆 → 同样不注入', async () => {
    const noSession = await assembleMessagesV2({
      history: [],
      userContent: 'Solo',
    });
    expect(vi.mocked(listMemories)).not.toHaveBeenCalled();
    expect(
      noSession.messages.some((m) =>
        m.content?.includes('[Persistent memory]'),
      ),
    ).toBe(false);

    const emptyMemory = await assembleMessagesV2({
      history: [],
      userContent: 'Solo',
      sessionId: 's-empty',
    });
    expect(vi.mocked(listMemories)).toHaveBeenCalledWith('s-empty');
    expect(
      emptyMemory.messages.some((m) =>
        m.content?.includes('[Persistent memory]'),
      ),
    ).toBe(false);
  });

  // ===== 空 history：不触发任何降级 =====

  it('空 history：不触发任何降级，messages = system + user', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const ctx = await assembleMessagesV2({
      history: [],
      userContent: 'Solo message',
    });

    expect(ctx.messages).toHaveLength(2);
    expect(ctx.messages[0].role).toBe('system');
    expect(ctx.messages[1]).toEqual({ role: 'user', content: 'Solo message' });
    expect(ctx.degraded).toBe(false);
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});

describe('assembleMessagesV2 multimodal（图片 parts）', () => {
  let testDir: string;
  let assetIds: string[];

  beforeEach(async () => {
    testDir = mkdtempSync(join(tmpdir(), 'my-copilot-test-'));
    process.env.DATA_DIR = testDir;
    initDatabase(testDir);
    vi.mocked(listMemories).mockReset();
    vi.mocked(listMemories).mockReturnValue([]);

    assetIds = [];
    for (let i = 0; i < 8; i++) {
      const a = createAsset({
        name: `img${i}.png`,
        mimeType: 'image/png',
        size: 4,
        kind: 'image',
        sha256: `h${i}`,
      });
      await writeAssetFile(a.id, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      assetIds.push(a.id);
    }
  });

  afterEach(() => {
    try {
      getDb().close();
    } catch {
      // ignore
    }
    delete process.env.DATA_DIR;
    if (testDir) {
      try {
        rmSync(testDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  });

  it('当前轮图片原样；历史窗口内（age 1..5）降 low；窗口外（age>5）不发送字节', async () => {
    // 7 个历史 user 轮，各带一张图；u7 age=1 … u1 age=7
    const history: Message[] = [];
    for (let i = 1; i <= 7; i++) {
      history.push(
        createMessage({
          id: `u${i}`,
          role: 'user',
          content: `[图片: img.png]`,
          parts: [{ type: 'image', assetId: assetIds[i]! }],
        }),
      );
      history.push(createMessage({ id: `a${i}`, role: 'assistant', content: 'ok' }));
    }

    const ctx = await assembleMessagesV2({
      history,
      userContent: '看这张',
      currentUserParts: [{ type: 'image', assetId: assetIds[0]! }],
      totalContextTokens: 128000,
    });

    const userMsgs = ctx.messages.filter((m) => m.role === 'user');
    // 7 历史 + 1 当前
    expect(userMsgs).toHaveLength(8);

    // 当前轮（最后一条）：图片原样，detail 缺省（adapter 端省略字段）
    const currentMsg = userMsgs[userMsgs.length - 1]!;
    expect(currentMsg.content).toBe('看这张');
    expect(currentMsg.images).toHaveLength(1);
    expect(currentMsg.images![0]!.url.startsWith('data:image/png;base64,')).toBe(true);
    expect(currentMsg.images![0]!.detail).toBeUndefined();

    // 历史按年龄：age 1..5 → images 带 detail 'low'；age 6/7 → 无 images 字段
    const histByAge = userMsgs.slice(0, -1).reverse(); // index 0 = age 1
    for (let age = 1; age <= 5; age++) {
      const m = histByAge[age - 1]!;
      expect(m.images, `age=${age}`).toHaveLength(1);
      expect(m.images![0]!.detail, `age=${age}`).toBe('low');
    }
    expect(histByAge[5]!.images).toBeUndefined(); // age 6
    expect(histByAge[6]!.images).toBeUndefined(); // age 7
  });

  it('无图片 parts 时零回归：不产生 images 字段', async () => {
    const history: Message[] = [
      createMessage({ id: 'u1', role: 'user', content: 'Hi' }),
      createMessage({ id: 'a1', role: 'assistant', content: 'Hello!' }),
    ];
    const ctx = await assembleMessagesV2({ history, userContent: 'Next', totalContextTokens: 8000 });
    for (const m of ctx.messages) {
      expect(m.images).toBeUndefined();
    }
  });

  it('图片资产缺失时 fail-soft：消息照常装配，无 images', async () => {
    const history: Message[] = [
      createMessage({
        id: 'u1',
        role: 'user',
        content: '[图片: gone.png]',
        parts: [{ type: 'image', assetId: 'ghost' }],
      }),
      createMessage({ id: 'a1', role: 'assistant', content: 'ok' }),
    ];
    const ctx = await assembleMessagesV2({
      history,
      userContent: '再看',
      currentUserParts: [{ type: 'image', assetId: 'ghost2' }],
      totalContextTokens: 8000,
    });
    const userMsgs = ctx.messages.filter((m) => m.role === 'user');
    expect(userMsgs[userMsgs.length - 1]!.images).toBeUndefined();
    expect(userMsgs[0]!.images).toBeUndefined();
  });
});

describe('assembleMessagesV2 referencedSessions（@会话 第一层）', () => {
  it('referencedSessions 注入最终 user 消息前缀（@会话 第一层）', async () => {
    const result = await assembleMessagesV2({
      history: [],
      userContent: '总结一下',
      referencedSessions: '[用户引用了会话《旧会话》的摘要]\n摘要正文',
    });

    const last = result.messages[result.messages.length - 1]!;
    expect(last.role).toBe('user');
    expect(last.content).toBe(
      '[用户引用了会话《旧会话》的摘要]\n摘要正文\n\n总结一下',
    );
  });

  it('referencedSessions 缺省/空白时 user 消息零变化（字节级兼容）', async () => {
    const a = await assembleMessagesV2({ history: [], userContent: 'x' });
    const b = await assembleMessagesV2({
      history: [],
      userContent: 'x',
      referencedSessions: '   ',
    });
    expect(b.messages[b.messages.length - 1]!.content).toBe('x');
    expect(b.messages).toEqual(a.messages);
  });
});

describe('buildSkillsSection（渐进披露契约）', () => {
  it('常规 skill 仅进清单且不泄露 body；always: true 注入全文', () => {
    const out = buildSkillsSection([
      {
        name: 'pdf',
        description: '处理 PDF',
        triggers: ['pdf', '文档'],
        body: 'SECRET-BODY',
        always: false,
      },
      {
        name: 'persona',
        description: '简洁风格',
        body: 'You are terse.',
        always: true,
      },
    ]);

    expect(out).toContain('read_skill');
    expect(out).toContain('- name: pdf | description: 处理 PDF | triggers: pdf, 文档');
    expect(out).not.toContain('SECRET-BODY');
    expect(out).toContain('Always apply these skills:\n\n# Skill: persona\n\nYou are terse.');
  });

  it('无 description 时回退为（无描述），无 triggers 时省略 triggers 片段', () => {
    const out = buildSkillsSection([
      { name: 'no-desc', body: 'Body A' },
      { name: 'blank-desc', description: '   \t ', triggers: [], body: 'Body B' },
    ]);

    expect(out).toContain('- name: no-desc | description: （无描述）\n');
    expect(out).toContain('- name: blank-desc | description: （无描述）');
    expect(out).not.toContain('triggers:');
  });

  it('过滤空或纯空白 body，并对 always 正文做 trim（多条以 --- 分隔）', () => {
    const out = buildSkillsSection([
      { name: 'empty', body: '', always: false },
      { name: 'spaces', body: '   \n\t  ', always: true },
      { name: 'trim-a', body: '\n  Trim A.  \n', always: true },
      { name: 'trim-b', body: '  Trim B.  ', always: true },
    ]);

    expect(out).not.toContain('empty');
    expect(out).not.toContain('spaces');
    expect(out).toBe(
      'Always apply these skills:\n\n# Skill: trim-a\n\nTrim A.\n\n---\n\n# Skill: trim-b\n\nTrim B.',
    );
    expect(buildSkillsSection([{ name: 'a', body: '' }, { name: 'b', body: ' \n ' }])).toBe('');
  });

  it('输出顺序确定：清单始终在 always 全文之前，且各自保持输入顺序', () => {
    const out = buildSkillsSection([
      { name: 'always-1', body: 'Full-1', always: true },
      { name: 'reg-1', description: 'R1', body: 'B1', always: false },
      { name: 'always-2', body: 'Full-2', always: true },
      { name: 'reg-2', description: 'R2', body: 'B2' },
    ]);

    const idxReg1 = out.indexOf('- name: reg-1');
    const idxReg2 = out.indexOf('- name: reg-2');
    const idxAlwaysHeader = out.indexOf('Always apply these skills:');
    const idxAlways1 = out.indexOf('# Skill: always-1');
    const idxAlways2 = out.indexOf('# Skill: always-2');

    expect(idxReg1).toBeGreaterThan(-1);
    expect(idxReg1).toBeLessThan(idxReg2);
    expect(idxReg2).toBeLessThan(idxAlwaysHeader);
    expect(idxAlwaysHeader).toBeLessThan(idxAlways1);
    expect(idxAlways1).toBeLessThan(idxAlways2);
  });

  it('assembleMessagesV2 在 skills 为空或全空白 body 时不注入额外 system 消息', async () => {
    vi.mocked(listMemories).mockReturnValue([]);
    const emptyRes = await assembleMessagesV2({
      history: [],
      userContent: 'Hi',
      skills: [],
    });
    const blankRes = await assembleMessagesV2({
      history: [],
      userContent: 'Hi',
      skills: [{ name: 'blank', body: '  \n\t  ', always: true }],
    });

    expect(emptyRes.messages).toHaveLength(2);
    expect(blankRes.messages).toHaveLength(2);
    expect(blankRes.messages[0]!.content).toBe(DEFAULT_SYSTEM_PROMPT);
  });
});

describe('assembleMessagesV2 附件前缀、history 状态过滤与 tool 链契约', () => {
  beforeEach(() => {
    vi.mocked(listMemories).mockReset();
    vi.mocked(listMemories).mockReturnValue([]);
  });

  it('文本附件按 [附件:name] 顺序拼在 referencedSessions 与 userContent 之前', async () => {
    const attachments: AttachmentText[] = [
      { name: 'a.txt', content: 'AAA' },
      { name: 'b.txt', content: 'BBB' },
    ];
    const ctx = await assembleMessagesV2({
      history: [],
      userContent: 'Check files',
      attachments,
      referencedSessions: '[用户引用了会话《旧会话》的摘要]\n摘要正文',
    });

    const userMsg = ctx.messages[ctx.messages.length - 1]!;
    expect(userMsg.role).toBe('user');
    expect(userMsg.content).toBe(
      '[附件:a.txt]\nAAA\n[/附件]\n' +
        '[附件:b.txt]\nBBB\n[/附件]\n' +
        '[用户引用了会话《旧会话》的摘要]\n摘要正文\n\n' +
        'Check files',
    );
  });

  it('attachments 为空数组或 undefined 时不添加前缀', async () => {
    const a = await assembleMessagesV2({ history: [], userContent: 'Plain' });
    const b = await assembleMessagesV2({
      history: [],
      userContent: 'Plain',
      attachments: [],
    });
    expect(a.messages[1]!.content).toBe('Plain');
    expect(b.messages[1]!.content).toBe('Plain');
  });

  it('history 仅保留 status=sent 消息，排除 aborted / sending / failed（且不计入预算）', async () => {
    const huge = 'x'.repeat(10_000);
    const history: Message[] = [
      createMessage({ id: '1', role: 'user', content: 'Valid-1', status: 'sent' }),
      createMessage({ id: '2', role: 'assistant', content: `Aborted-${huge}`, status: 'aborted' }),
      createMessage({ id: '3', role: 'user', content: `Sending-${huge}`, status: 'sending' }),
      createMessage({ id: '4', role: 'assistant', content: `Failed-${huge}`, status: 'failed' }),
      createMessage({ id: '5', role: 'assistant', content: 'Valid-2', status: 'sent' }),
    ];

    const ctx = await assembleMessagesV2({
      history,
      userContent: 'Next',
      totalContextTokens: 8000,
    });

    expect(ctx.degraded).toBe(false);
    expect(ctx.messages.map((m) => m.content)).toEqual([
      DEFAULT_SYSTEM_PROMPT,
      'Valid-1',
      'Valid-2',
      'Next',
    ]);
  });

  it('historyToChatMessages 跳过缺 toolCallId 的 tool 消息，透传有效 toolCalls/toolCallId', async () => {
    const history: Message[] = [
      createMessage({
        id: 't-orphan',
        role: 'tool',
        content: 'missing-id-output',
      }),
      createMessage({
        id: 't-empty-id',
        role: 'tool',
        content: 'empty-id-output',
        toolCallId: '',
      }),
      createMessage({
        id: 'a1',
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call_1', name: 'get_weather', arguments: '{"city":"BJ"}' }],
      }),
      createMessage({
        id: 't1',
        role: 'tool',
        content: '{"temp":20}',
        toolCallId: 'call_1',
      }),
    ];

    const ctx = await assembleMessagesV2({
      history,
      userContent: 'Summarize',
      totalContextTokens: 8000,
    });

    expect(ctx.messages).toHaveLength(4);
    expect(ctx.messages[1]).toEqual({
      role: 'assistant',
      content: '',
      toolCalls: [{ id: 'call_1', name: 'get_weather', arguments: '{"city":"BJ"}' }],
    });
    expect(ctx.messages[2]).toEqual({
      role: 'tool',
      content: '{"temp":20}',
      toolCallId: 'call_1',
    });
    expect(ctx.messages[3]).toEqual({ role: 'user', content: 'Summarize' });
  });

  it('一级滑窗截断保留完整 assistant+tool 调用链且不产生孤儿 tool 消息', async () => {
    // totalContextTokens=10000 → budget.history=3400（截断内部预算=1400），toolOutputs=2800。
    // 5 条大 user 消息（5 × ~804 ≈ 4020 > 3400）触发一级截断；截断后仅最新链 [a2, t2]（~809 ≤ 1400）保留。
    const bigUser = 'x'.repeat(3200);
    const bigTool = 'z'.repeat(3200);
    const history: Message[] = [
      createMessage({ id: 'u0', role: 'user', content: `U0-${bigUser}` }),
      createMessage({ id: 'u1', role: 'user', content: `U1-${bigUser}` }),
      createMessage({ id: 'u2', role: 'user', content: `U2-${bigUser}` }),
      createMessage({ id: 'u3', role: 'user', content: `U3-${bigUser}` }),
      createMessage({ id: 'u4', role: 'user', content: `U4-${bigUser}` }),
      createMessage({
        id: 'a1',
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call_old', name: 'search', arguments: '{"q":"old"}' }],
      }),
      createMessage({ id: 't1', role: 'tool', content: `R1-${bigTool}`, toolCallId: 'call_old' }),
      createMessage({
        id: 'a2',
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call_new', name: 'search', arguments: '{"q":"new"}' }],
      }),
      createMessage({ id: 't2', role: 'tool', content: `R2-${bigTool}`, toolCallId: 'call_new' }),
    ];

    const ctx = await assembleMessagesV2({
      history,
      userContent: 'Final',
      totalContextTokens: 10_000,
    });

    expect(ctx.degraded).toBe(false);
    const toolMsgs = ctx.messages.filter((m) => m.role === 'tool');
    expect(toolMsgs).toHaveLength(1);
    expect(toolMsgs[0]!.toolCallId).toBe('call_new');
    const toolIdx = ctx.messages.indexOf(toolMsgs[0]!);
    expect(ctx.messages[toolIdx - 1]).toEqual({
      role: 'assistant',
      content: '',
      toolCalls: [{ id: 'call_new', name: 'search', arguments: '{"q":"new"}' }],
    });
  });

  it('历史 render_visual toolCalls 的超长 html 在组装时脱敏压缩且不修改原 DB 消息', async () => {
    const hugeHtml = `<!doctype html><html><body><svg>${'<circle/>'.repeat(1500)}</svg></body></html>`;
    const originalArgs = JSON.stringify({
      title: '红黑树旋转',
      summary: '左旋过程演示',
      initHeight: 400,
      parentAssetId: 'vis-prev',
      html: hugeHtml,
    });
    const history: Message[] = [
      createMessage({ id: 'u1', role: 'user', content: '讲一下红黑树左旋' }),
      createMessage({
        id: 'a1',
        role: 'assistant',
        content: '',
        toolCalls: [
          { id: 'tc-vis', name: 'render_visual', arguments: originalArgs },
          { id: 'tc-calc', name: 'calculator', arguments: '{"expression":"1+1"}' },
        ],
      }),
      createMessage({
        id: 't1',
        role: 'tool',
        toolCallId: 'tc-vis',
        content: JSON.stringify([{ type: 'text', text: '{"kind":"visual","assetId":"v1"}' }]),
      }),
      createMessage({
        id: 't2',
        role: 'tool',
        toolCallId: 'tc-calc',
        content: '2',
      }),
    ];

    const ctx = await assembleMessagesV2({
      history,
      userContent: '把节点颜色改深一点',
      totalContextTokens: 16_000,
    });

    const assistantMsg = ctx.messages.find((m) => m.role === 'assistant');
    expect(assistantMsg?.toolCalls).toHaveLength(2);
    const visCall = assistantMsg!.toolCalls![0]!;
    const compactedArgs = JSON.parse(visCall.arguments) as Record<string, unknown>;
    expect(compactedArgs.title).toBe('红黑树旋转');
    expect(compactedArgs.summary).toBe('左旋过程演示');
    expect(compactedArgs.initHeight).toBe(400);
    expect(compactedArgs.parentAssetId).toBe('vis-prev');
    expect(String(compactedArgs.html)).toContain('omitted');
    expect(String(compactedArgs.html)).toContain('read_visual_asset');
    expect(visCall.arguments.length).toBeLessThan(400);

    // 其他工具调用保持原样
    expect(assistantMsg!.toolCalls![1]!.arguments).toBe('{"expression":"1+1"}');

    // 原始 DB 消息对象未被篡改
    expect(history[1]!.toolCalls![0]!.arguments).toBe(originalArgs);
  });

  it('DEFAULT_SYSTEM_PROMPT 包含可视化图解与短动画指引', () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain('render_visual');
    expect(DEFAULT_SYSTEM_PROMPT).toContain('::visual[');
    expect(DEFAULT_SYSTEM_PROMPT).toContain('read_visual_asset');
    expect(DEFAULT_SYSTEM_PROMPT).toContain('parentAssetId');
  });
});
