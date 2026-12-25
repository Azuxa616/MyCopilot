import { describe, it, expect, afterEach, vi } from 'vitest';
import { AnthropicAdapter, DEFAULT_ANTHROPIC_VERSION } from '../anthropic.js';
import { ProviderError } from '../base.js';
import { CAPABILITY_VISION_UNSUPPORTED } from '../../capability/classify.js';
import type { ChatMessage, AdapterConfig, JsonSchemaTool } from '../base.js';
import type { StreamEvent } from '@my-copilot/shared';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function createConfig(overrides?: Partial<AdapterConfig>): AdapterConfig {
  return {
    baseUrl: 'https://api.anthropic.com',
    apiKey: 'sk-ant-test-secret-key-9999',
    model: 'claude-sonnet-4-20250514',
    ...overrides,
  };
}

function createChunkedSSEResponse(chunks: string[], status = 200): Response {
  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'content-type': 'text/event-stream' },
  });
}

async function collectEvents(gen: AsyncGenerator<StreamEvent, void, unknown>): Promise<StreamEvent[]> {
  const events: StreamEvent[] = [];
  for await (const event of gen) {
    events.push(event);
  }
  return events;
}

describe('AnthropicAdapter', () => {
  it('streams text and thinking deltas across fragmented SSE chunks and sets required headers', async () => {
    const fullSse = [
      'event: message_start',
      'data: {"type":"message_start","message":{"id":"msg_1","role":"assistant"}}',
      '',
      'event: ping',
      'data: {"type":"ping"}',
      '',
      'event: content_block_start',
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}',
      '',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Let me think."}}',
      '',
      'event: content_block_stop',
      'data: {"type":"content_block_stop","index":0}',
      '',
      'event: content_block_start',
      'data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}',
      '',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Hello"}}',
      '',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":" Claude!"}}',
      '',
      'event: content_block_stop',
      'data: {"type":"content_block_stop","index":1}',
      '',
      'event: message_delta',
      'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}',
      '',
      'event: message_stop',
      'data: {"type":"message_stop"}',
      '',
    ].join('\r\n');

    // Intentionally split SSE mid-line and mid-JSON to test buffering
    const chunks = [fullSse.slice(0, 73), fullSse.slice(73, 289), fullSse.slice(289)];
    const fetchMock = vi.fn().mockResolvedValue(createChunkedSSEResponse(chunks));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new AnthropicAdapter();
    const messages: ChatMessage[] = [
      { role: 'system', content: 'Be concise.' },
      { role: 'system', content: 'Answer in English.' },
      { role: 'user', content: 'Hi' },
    ];

    const events = await collectEvents(
      adapter.chatCompletionStream(messages, createConfig({ extraHeaders: { 'X-Custom': 'yes' } }), {
        temperature: 0.3,
        maxTokens: 512,
      }),
    );

    expect(events).toEqual([
      { type: 'reasoning', text: 'Let me think.' },
      { type: 'content', text: 'Hello' },
      { type: 'content', text: ' Claude!' },
      { type: 'finish', reason: 'stop' },
    ]);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('sk-ant-test-secret-key-9999');
    expect(headers['anthropic-version']).toBe(DEFAULT_ANTHROPIC_VERSION);
    expect(headers['content-type']).toBe('application/json');
    expect(headers['X-Custom']).toBe('yes');
    expect(init.redirect).toBe('manual');

    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.model).toBe('claude-sonnet-4-20250514');
    expect(body.max_tokens).toBe(512);
    expect(body.temperature).toBe(0.3);
    expect(body.stream).toBe(true);
    expect(body.system).toBe('Be concise.\n\nAnswer in English.');
    expect(body.messages).toEqual([{ role: 'user', content: 'Hi' }]);
  });

  it('supports non-streaming chatCompletion and JSON response fallback in chatCompletionStream', async () => {
    const responseBody = {
      id: 'msg_nonstream',
      type: 'message',
      content: [
        { type: 'text', text: 'Non-streaming reply' },
        { type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'Tokyo' } },
      ],
      stop_reason: 'tool_use',
    };

    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify(responseBody), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new AnthropicAdapter();
    const res = await adapter.chatCompletion([{ role: 'user', content: 'Weather?' }], createConfig());
    expect(res).toEqual({
      content: 'Non-streaming reply',
      toolCalls: [{ id: 'toolu_1', name: 'get_weather', arguments: '{"city":"Tokyo"}' }],
      finishReason: 'tool_calls',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).stream).toBe(false);

    // Fallback when proxy returns application/json to streaming call
    const streamEvents = await collectEvents(
      adapter.chatCompletionStream([{ role: 'user', content: 'Weather?' }], createConfig()),
    );
    expect(streamEvents).toEqual([
      { type: 'content', text: 'Non-streaming reply' },
      { type: 'tool_call_start', index: 0 },
      {
        type: 'tool_call_delta',
        index: 0,
        id: 'toolu_1',
        name: 'get_weather',
        argumentsDelta: '{"city":"Tokyo"}',
      },
      {
        type: 'tool_call_done',
        index: 0,
        id: 'toolu_1',
        name: 'get_weather',
        arguments: '{"city":"Tokyo"}',
      },
      { type: 'finish', reason: 'tool_calls' },
    ]);
  });

  it('handles tool definitions, streaming tool_use input_json_delta, and tool_use/tool_result round-trip', async () => {
    const sse = [
      'event: content_block_start',
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_01","name":"search_docs","input":{}}}',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"query\\":"}}',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"\\"anthropic\\"}"}}',
      'event: content_block_stop',
      'data: {"type":"content_block_stop","index":0}',
      'event: message_delta',
      'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}',
      'event: message_stop',
      'data: {"type":"message_stop"}',
    ].join('\n');

    const fetchMock = vi.fn().mockResolvedValue(createChunkedSSEResponse([sse]));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const tools: JsonSchemaTool[] = [
      {
        type: 'function',
        function: {
          name: 'search_docs',
          description: 'Search project docs',
          parameters: {
            type: 'object',
            properties: { query: { type: 'string' } },
            required: ['query'],
          },
        },
      },
    ];

    const history: ChatMessage[] = [
      { role: 'user', content: 'Find info' },
      {
        role: 'assistant',
        content: 'Checking...',
        toolCalls: [
          { id: 'toolu_prev_1', name: 'search_docs', arguments: '{"query":"a"}' },
          { id: 'toolu_prev_2', name: 'search_docs', arguments: '{"query":"b"}' },
        ],
      },
      { role: 'tool', toolCallId: 'toolu_prev_1', content: 'Result A' },
      { role: 'tool', toolCallId: 'toolu_prev_2', content: 'Result B' },
    ];

    const adapter = new AnthropicAdapter();
    const events = await collectEvents(
      adapter.chatCompletionStream(history, createConfig(), {
        tools,
        toolChoice: 'required',
        parallelToolCalls: false,
      }),
    );

    expect(events).toEqual([
      { type: 'tool_call_start', index: 0 },
      { type: 'tool_call_delta', index: 0, id: 'toolu_01', name: 'search_docs' },
      { type: 'tool_call_delta', index: 0, argumentsDelta: '{"query":' },
      { type: 'tool_call_delta', index: 0, argumentsDelta: '"anthropic"}' },
      {
        type: 'tool_call_done',
        index: 0,
        id: 'toolu_01',
        name: 'search_docs',
        arguments: '{"query":"anthropic"}',
      },
      { type: 'finish', reason: 'tool_calls' },
    ]);

    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)) as {
      tools: Array<Record<string, unknown>>;
      tool_choice: Record<string, unknown>;
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(body.tools).toEqual([
      {
        name: 'search_docs',
        description: 'Search project docs',
        input_schema: {
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        },
      },
    ]);
    expect(body.tool_choice).toEqual({ type: 'any', disable_parallel_tool_use: true });
    // Consecutive tool results must be merged into a single user turn
    expect(body.messages).toEqual([
      { role: 'user', content: 'Find info' },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Checking...' },
          { type: 'tool_use', id: 'toolu_prev_1', name: 'search_docs', input: { query: 'a' } },
          { type: 'tool_use', id: 'toolu_prev_2', name: 'search_docs', input: { query: 'b' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_prev_1', content: 'Result A' },
          { type: 'tool_result', tool_use_id: 'toolu_prev_2', content: 'Result B' },
        ],
      },
    ]);
  });

  it('serializes multimodal image blocks (base64 data URL and https URL)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      createChunkedSSEResponse(['data: {"type":"message_stop"}\n']),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new AnthropicAdapter();
    await collectEvents(
      adapter.chatCompletionStream(
        [
          {
            role: 'user',
            content: 'Describe these images',
            images: [
              { url: 'data:image/png;base64,iVBORw0KGgo=' },
              { url: 'https://cdn.example.com/photo.jpg' },
            ],
          },
        ],
        createConfig(),
      ),
    );

    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)) as {
      messages: Array<{ role: string; content: Array<Record<string, unknown>> }>;
    };
    expect(body.messages[0]?.content).toEqual([
      { type: 'text', text: 'Describe these images' },
      {
        type: 'image',
        source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' },
      },
      {
        type: 'image',
        source: { type: 'url', url: 'https://cdn.example.com/photo.jpg' },
      },
    ]);
  });

  it('maps HTTP 401, 429, 400 vision capability error, SSE error, and scrubs API key', async () => {
    const adapter = new AnthropicAdapter();
    const secretKey = 'sk-ant-super-secret-value-1234';

    // 401 with echoed key scrubbed
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          type: 'error',
          error: { type: 'authentication_error', message: `invalid x-api-key ${secretKey}` },
        }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;

    const err401 = await collectEvents(
      adapter.chatCompletionStream([{ role: 'user', content: 'hi' }], createConfig({ apiKey: secretKey })),
    ).catch((e: unknown) => e);
    expect(err401).toBeInstanceOf(ProviderError);
    expect((err401 as ProviderError).statusCode).toBe(401);
    expect((err401 as ProviderError).message).not.toContain(secretKey);
    expect((err401 as ProviderError).message).toContain('[REDACTED]');

    // 429 rate limit
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }),
        { status: 429, headers: { 'content-type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;
    await expect(
      collectEvents(adapter.chatCompletionStream([{ role: 'user', content: 'hi' }], createConfig())),
    ).rejects.toMatchObject({ name: 'ProviderError', statusCode: 429 });

    // 400 vision capability error
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          type: 'error',
          error: { type: 'invalid_request_error', message: 'This model does not support image inputs.' },
        }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;
    await expect(
      collectEvents(adapter.chatCompletionStream([{ role: 'user', content: 'hi' }], createConfig())),
    ).rejects.toMatchObject({
      name: 'ProviderError',
      statusCode: 400,
      errorCode: CAPABILITY_VISION_UNSUPPORTED,
    });

    // In-stream SSE error event
    globalThis.fetch = vi.fn().mockResolvedValue(
      createChunkedSSEResponse([
        'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n',
      ]),
    ) as unknown as typeof fetch;
    await expect(
      collectEvents(adapter.chatCompletionStream([{ role: 'user', content: 'hi' }], createConfig())),
    ).rejects.toMatchObject({ name: 'ProviderError', statusCode: 529 });
  });

  it('blocks SSRF URLs and HTTP 3xx redirects via safeProviderFetch', async () => {
    const adapter = new AnthropicAdapter();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(
      collectEvents(
        adapter.chatCompletionStream(
          [{ role: 'user', content: 'hi' }],
          createConfig({ baseUrl: 'http://169.254.169.254/v1' }),
        ),
      ),
    ).rejects.toMatchObject({ name: 'ProviderError', statusCode: 502 });
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } }),
    );
    await expect(
      collectEvents(adapter.chatCompletionStream([{ role: 'user', content: 'hi' }], createConfig())),
    ).rejects.toMatchObject({ name: 'ProviderError', statusCode: 502 });
  });

  it('skips empty/whitespace user & assistant messages without emitting empty content strings and merges remaining adjacent turns', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      createChunkedSSEResponse(['data: {"type":"message_stop"}\n']),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new AnthropicAdapter();
    const history: ChatMessage[] = [
      { role: 'user', content: 'First question' },
      { role: 'assistant', content: '' },
      { role: 'assistant', content: '   ' },
      { role: 'user', content: '' },
      { role: 'user', content: 'Follow-up question' },
      {
        role: 'assistant',
        content: '   ',
        toolCalls: [{ id: 'toolu_1', name: 'echo', arguments: '{"msg":"hi"}' }],
      },
      { role: 'tool', toolCallId: 'toolu_1', content: 'ok' },
    ];

    await collectEvents(adapter.chatCompletionStream(history, createConfig()));

    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)) as {
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(body.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'First question' },
          { type: 'text', text: 'Follow-up question' },
        ],
      },
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'toolu_1', name: 'echo', input: { msg: 'hi' } }],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' }],
      },
    ]);
  });

  it('cancels stream reader when consumer stops early', async () => {
    const cancelSpy = vi.fn();
    let reads = 0;
    const stream = new ReadableStream({
      pull(controller) {
        reads++;
        const enc = new TextEncoder();
        if (reads === 1) {
          controller.enqueue(
            enc.encode(
              'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"part1"}}\n',
            ),
          );
        } else {
          controller.enqueue(
            enc.encode(
              'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"part2"}}\n',
            ),
          );
        }
      },
      cancel() {
        cancelSpy();
      },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    ) as unknown as typeof fetch;

    const adapter = new AnthropicAdapter();
    for await (const event of adapter.chatCompletionStream(
      [{ role: 'user', content: 'hi' }],
      createConfig(),
    )) {
      if (event.type === 'content') break;
    }

    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });
});
