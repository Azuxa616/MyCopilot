import { describe, it, expect, afterEach, vi } from 'vitest';
import { GeminiAdapter } from '../gemini.js';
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
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKey: 'AIzaSyTestSecretKey987654321',
    model: 'gemini-2.5-flash',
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

describe('GeminiAdapter', () => {
  it('streams SSE text and thought deltas with x-goog-api-key header and systemInstruction', async () => {
    const fullSse = [
      'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Reasoning...","thought":true}]}}]}',
      '',
      'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Hello"}]}}]}',
      '',
      'data: {"candidates":[{"content":{"role":"model","parts":[{"text":" Gemini!"}]},"finishReason":"STOP"}]}',
      '',
    ].join('\n');

    const chunks = [fullSse.slice(0, 65), fullSse.slice(65, 160), fullSse.slice(160)];
    const fetchMock = vi.fn().mockResolvedValue(createChunkedSSEResponse(chunks));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new GeminiAdapter();
    const messages: ChatMessage[] = [
      { role: 'system', content: 'You are a helpful Gemini assistant.' },
      { role: 'user', content: 'Say hello' },
    ];

    const events = await collectEvents(
      adapter.chatCompletionStream(
        messages,
        createConfig({ model: 'models/gemini-2.5-flash', extraHeaders: { 'X-Client': 'mycopilot' } }),
        { temperature: 0.4, maxTokens: 256, topP: 0.9 },
      ),
    );

    expect(events).toEqual([
      { type: 'reasoning', text: 'Reasoning...' },
      { type: 'content', text: 'Hello' },
      { type: 'content', text: ' Gemini!' },
      { type: 'finish', reason: 'stop' },
    ]);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    // API key must NOT be in URL query string — must be passed via x-goog-api-key header
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse',
    );
    expect(url).not.toContain('AIza');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-goog-api-key']).toBe('AIzaSyTestSecretKey987654321');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['X-Client']).toBe('mycopilot');
    expect(init.redirect).toBe('manual');

    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.systemInstruction).toEqual({
      parts: [{ text: 'You are a helpful Gemini assistant.' }],
    });
    expect(body.generationConfig).toEqual({
      temperature: 0.4,
      maxOutputTokens: 256,
      topP: 0.9,
    });
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'Say hello' }] }]);
  });

  it('supports non-streaming generateContent via chatCompletion and MAX_TOKENS finish mapping', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: 'Cut off output' }],
              },
              finishReason: 'MAX_TOKENS',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new GeminiAdapter();
    const result = await adapter.chatCompletion(
      [{ role: 'user', content: 'Write a story' }],
      createConfig({ baseUrl: 'https://generativelanguage.googleapis.com' }),
      { maxTokens: 16 },
    );

    expect(result).toEqual({
      content: 'Cut off output',
      toolCalls: [],
      finishReason: 'length',
    });
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    );
  });

  it('serializes functionDeclarations and handles functionCall / functionResponse round-trip', async () => {
    const sse =
      'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"get_stock","args":{"symbol":"GOOG"}}}]},"finishReason":"STOP"}]}\n';
    const fetchMock = vi.fn().mockResolvedValue(createChunkedSSEResponse([sse]));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const tools: JsonSchemaTool[] = [
      {
        type: 'function',
        function: {
          name: 'get_stock',
          description: 'Fetch stock quote',
          parameters: {
            $schema: 'http://json-schema.org/draft-07/schema#',
            type: 'object',
            properties: { symbol: { type: 'string' } },
            required: ['symbol'],
          },
        },
      },
    ];

    const history: ChatMessage[] = [
      { role: 'user', content: 'Check GOOG and AAPL' },
      {
        role: 'assistant',
        content: null,
        toolCalls: [
          { id: 'call_1', name: 'get_stock', arguments: '{"symbol":"AAPL"}' },
          { id: 'call_2', name: 'get_stock', arguments: '{"symbol":"MSFT"}' },
        ],
      },
      { role: 'tool', toolCallId: 'call_1', content: '{"price":210}' },
      { role: 'tool', toolCallId: 'call_2', content: 'plain text quote' },
    ];

    const adapter = new GeminiAdapter();
    const events = await collectEvents(
      adapter.chatCompletionStream(history, createConfig(), {
        tools,
        toolChoice: 'required',
      }),
    );

    expect(events).toEqual([
      { type: 'tool_call_start', index: 0 },
      {
        type: 'tool_call_delta',
        index: 0,
        id: 'gemini_call_0',
        name: 'get_stock',
        argumentsDelta: '{"symbol":"GOOG"}',
      },
      {
        type: 'tool_call_done',
        index: 0,
        id: 'gemini_call_0',
        name: 'get_stock',
        arguments: '{"symbol":"GOOG"}',
      },
      { type: 'finish', reason: 'tool_calls' },
    ]);

    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)) as {
      tools: Array<{ functionDeclarations: Array<Record<string, unknown>> }>;
      toolConfig: Record<string, unknown>;
      contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    };
    expect(body.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: 'get_stock',
            description: 'Fetch stock quote',
            parameters: {
              type: 'object',
              properties: { symbol: { type: 'string' } },
              required: ['symbol'],
            },
          },
        ],
      },
    ]);
    expect(body.toolConfig).toEqual({ functionCallingConfig: { mode: 'ANY' } });
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: 'Check GOOG and AAPL' }] },
      {
        role: 'model',
        parts: [
          { functionCall: { name: 'get_stock', args: { symbol: 'AAPL' } } },
          { functionCall: { name: 'get_stock', args: { symbol: 'MSFT' } } },
        ],
      },
      {
        role: 'user',
        parts: [
          { functionResponse: { name: 'get_stock', response: { price: 210 } } },
          { functionResponse: { name: 'get_stock', response: { result: 'plain text quote' } } },
        ],
      },
    ]);
  });

  it('serializes multimodal inlineData images from base64 data URLs', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      createChunkedSSEResponse(['data: {"candidates":[{"finishReason":"STOP"}]}\n']),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new GeminiAdapter();
    await collectEvents(
      adapter.chatCompletionStream(
        [
          {
            role: 'user',
            content: 'What color is this?',
            images: [{ url: 'data:image/png;base64,QUJDRA==' }],
          },
        ],
        createConfig(),
      ),
    );

    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)) as {
      contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    };
    expect(body.contents).toEqual([
      {
        role: 'user',
        parts: [
          { text: 'What color is this?' },
          { inlineData: { mimeType: 'image/png', data: 'QUJDRA==' } },
        ],
      },
    ]);
  });

  it('maps auth, quota, vision capability 400, in-stream errors, and scrubs API key', async () => {
    const adapter = new GeminiAdapter();
    const secretKey = 'AIzaSyVerySecretKeyXYZ';

    // 403 / PERMISSION_DENIED with echoed key scrubbed
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 403, message: `API key not valid: ${secretKey}`, status: 'PERMISSION_DENIED' },
        }),
        { status: 403, headers: { 'content-type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;

    const err403 = await collectEvents(
      adapter.chatCompletionStream([{ role: 'user', content: 'hi' }], createConfig({ apiKey: secretKey })),
    ).catch((e: unknown) => e);
    expect(err403).toBeInstanceOf(ProviderError);
    expect((err403 as ProviderError).statusCode).toBe(403);
    expect((err403 as ProviderError).message).not.toContain(secretKey);
    expect((err403 as ProviderError).message).toContain('[REDACTED]');

    // 429 RESOURCE_EXHAUSTED
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 429, message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' },
        }),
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
          error: { code: 400, message: 'Unsupported input modality: image is not supported' },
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

    // In-stream SSE error
    globalThis.fetch = vi.fn().mockResolvedValue(
      createChunkedSSEResponse([
        'data: {"error":{"code":429,"message":"Rate limit hit","status":"RESOURCE_EXHAUSTED"}}\n',
      ]),
    ) as unknown as typeof fetch;
    await expect(
      collectEvents(adapter.chatCompletionStream([{ role: 'user', content: 'hi' }], createConfig())),
    ).rejects.toMatchObject({ name: 'ProviderError', statusCode: 429 });
  });

  it('blocks SSRF URLs and HTTP 3xx redirects via safeProviderFetch', async () => {
    const adapter = new GeminiAdapter();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(
      collectEvents(
        adapter.chatCompletionStream(
          [{ role: 'user', content: 'hi' }],
          createConfig({ baseUrl: 'http://metadata.google.internal./v1beta' }),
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

  it('cancels stream reader when consumer stops early', async () => {
    const cancelSpy = vi.fn();
    let reads = 0;
    const stream = new ReadableStream({
      pull(controller) {
        reads++;
        const enc = new TextEncoder();
        controller.enqueue(
          enc.encode(
            `data: {"candidates":[{"content":{"role":"model","parts":[{"text":"chunk-${reads}"}]}}]}\n`,
          ),
        );
      },
      cancel() {
        cancelSpy();
      },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    ) as unknown as typeof fetch;

    const adapter = new GeminiAdapter();
    for await (const event of adapter.chatCompletionStream(
      [{ role: 'user', content: 'hi' }],
      createConfig(),
    )) {
      if (event.type === 'content') break;
    }

    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });
});
