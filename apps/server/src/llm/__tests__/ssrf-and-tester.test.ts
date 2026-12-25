import { describe, it, expect, afterEach, vi } from 'vitest';
import { checkProviderUrlSsrf } from '../ssrf.js';
import { testProvider, fetchRemoteModels, testModelChat } from '../tester.js';
import { OpenAIAdapter } from '../openai.js';
import { OllamaAdapter } from '../ollama.js';
import { ProviderError } from '../base.js';
import { fetchOllamaShowCapabilities, clearOllamaShowCache } from '../../capability/resolve.js';
import type { Provider } from '@my-copilot/shared';

const originalEnv = { ...process.env };

function makeProvider(over: Partial<Provider> = {}): Provider {
  return {
    id: 'p1',
    name: 'Test',
    type: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiKey: 'sk-1234567890abcdef',
    enabled: true,
    apiPathMode: 'auto',
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

describe('checkProviderUrlSsrf (localized-friendly SSRF)', () => {
  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('always blocks non-http(s), 0.0.0.0/8, [::], fe80::/10, AWS IPv6 IMDS, IPv4-compatible/mapped metadata, and trailing-dot metadata FQDNs', () => {
    const alwaysBlocked = [
      'file:///etc/passwd',
      'ftp://example.com',
      'http://0.0.0.0:8080',
      'http://0.1.2.3/',
      'http://[::]:8080',
      'http://169.254.169.254/latest/meta-data/',
      'http://[fe80::1]/',
      'http://[fe81::1]/',
      'http://[febf::1]/',
      'http://[fd00:ec2::254]/',
      'http://[::169.254.169.254]/',
      'http://[::ffff:169.254.169.254]/',
      'http://[::0.1.2.3]/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://metadata.google.internal./computeMetadata/v1/',
      'http://metadata.goog./',
    ];
    for (const url of alwaysBlocked) {
      expect(checkProviderUrlSsrf(url, { allowLocal: true }).allowed, url).toBe(false);
    }
  });

  it('allows localhost, 127.0.0.1, [::1], and RFC1918 private IPs in default local mode', () => {
    delete process.env.DEMO_MODE;
    delete process.env.ALLOW_LOCAL_PROVIDERS;
    const localUrls = [
      'http://localhost:11434',
      'http://127.0.0.1:1234/v1',
      'http://[::1]:11434',
      'http://192.168.1.50:8000/v1',
      'http://10.0.0.12:8080/v1',
      'http://172.16.0.8:8080/v1',
    ];
    for (const url of localUrls) {
      expect(checkProviderUrlSsrf(url).allowed).toBe(true);
    }
  });

  it('strictly blocks localhost (including trailing-dot and IPv4-compatible IPv6) and private IPs when DEMO_MODE=1 or ALLOW_LOCAL_PROVIDERS=0', () => {
    process.env.DEMO_MODE = '1';
    expect(checkProviderUrlSsrf('http://localhost:11434').allowed).toBe(false);
    expect(checkProviderUrlSsrf('http://localhost.:11434/').allowed).toBe(false);
    expect(checkProviderUrlSsrf('http://127.0.0.1:1234/v1').allowed).toBe(false);
    expect(checkProviderUrlSsrf('http://[::127.0.0.1]:11434/').allowed).toBe(false);
    expect(checkProviderUrlSsrf('http://192.168.1.10:8000/v1').allowed).toBe(false);
    expect(checkProviderUrlSsrf('https://api.openai.com/v1').allowed).toBe(true);

    delete process.env.DEMO_MODE;
    process.env.ALLOW_LOCAL_PROVIDERS = '0';
    expect(checkProviderUrlSsrf('http://localhost:11434').allowed).toBe(false);
    expect(checkProviderUrlSsrf('http://localhost.:11434/').allowed).toBe(false);
    expect(checkProviderUrlSsrf('http://[::127.0.0.1]:11434/').allowed).toBe(false);
    expect(checkProviderUrlSsrf('http://10.0.0.1:8000').allowed).toBe(false);
  });
});

describe('testProvider, fetchRemoteModels, and testModelChat', () => {
  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('testProvider avoids double /v1 and passes extraHeaders', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'glm-4-plus' }, { id: 'glm-4v-plus' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await testProvider(
      'openai',
      'https://open.bigmodel.cn/api/paas/v4',
      'sk-secret',
      {
        apiPathMode: 'auto',
        extraHeaders: { 'X-Title': 'MyCopilot' },
      },
    );

    expect(result.success).toBe(true);
    expect(result.modelCount).toBe(2);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://open.bigmodel.cn/api/paas/v4/models');
    expect((init.headers as Record<string, string>)['X-Title']).toBe('MyCopilot');
  });

  it('testProvider allows localhost Ollama in local mode', async () => {
    delete process.env.DEMO_MODE;
    delete process.env.ALLOW_LOCAL_PROVIDERS;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ models: [{ name: 'llama3.2' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await testProvider('ollama', 'http://localhost:11434');
    expect(result.success).toBe(true);
    expect(result.modelCount).toBe(1);
    expect(fetchSpy.mock.calls[0]![0]).toBe('http://localhost:11434/api/tags');
  });

  it('fetchRemoteModels deduplicates, sorts, and marks suggestedVision & alreadyAdded', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ id: 'gpt-4o' }, { id: 'deepseek-chat' }, { id: 'gpt-4o' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const items = await fetchRemoteModels('openai', 'https://api.openai.com/v1', 'sk-test', {
      existingModelNames: new Set(['gpt-4o']),
    });

    expect(items).toEqual([
      { id: 'deepseek-chat', name: 'deepseek-chat', alreadyAdded: false },
      { id: 'gpt-4o', name: 'gpt-4o', suggestedVision: 'yes', alreadyAdded: true },
    ]);
  });

  it('testModelChat streams reply preview and forwards apiPathMode & extraHeaders', async () => {
    const sse = new ReadableStream({
      start(controller) {
        const enc = new TextEncoder();
        controller.enqueue(
          enc.encode(
            'data: {"choices":[{"delta":{"content":"OK!"}}]}\n' +
            'data: {"choices":[{"finish_reason":"stop"}]}\n' +
            'data: [DONE]\n',
          ),
        );
        controller.close();
      },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    );

    const result = await testModelChat(
      makeProvider({
        baseUrl: 'https://proxy.example.com/custom/endpoint',
        apiPathMode: 'exact',
        extraHeaders: { 'X-Workspace': 'alpha' },
      }),
      'glm-4-plus',
    );

    expect(result.success).toBe(true);
    expect(result.replyPreview).toBe('OK!');
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://proxy.example.com/custom/endpoint');
    expect((init.headers as Record<string, string>)['X-Workspace']).toBe('alpha');
    expect(JSON.parse(init.body as string).max_tokens).toBe(16);
  });

  it('OpenAIAdapter & OllamaAdapter forward extraHeaders and use shared URL resolver', async () => {
    const sse = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('data: [DONE]\n'));
        c.close();
      },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    );

    const openai = new OpenAIAdapter();
    for await (const _e of openai.chatCompletionStream(
      [{ role: 'user', content: 'hi' }],
      {
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: 'key',
        model: 'gemini-2.5-flash',
        extraHeaders: { 'X-Custom': '123' },
      },
    )) {
      void _e;
    }
    expect(fetchSpy.mock.calls[0]![0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );
    expect((fetchSpy.mock.calls[0]![1]?.headers as Record<string, string>)['X-Custom']).toBe('123');

    const ndjson = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"done":true}\n'));
        c.close();
      },
    });
    fetchSpy.mockResolvedValueOnce(
      new Response(ndjson, { status: 200, headers: { 'content-type': 'application/x-ndjson' } }),
    );

    const ollama = new OllamaAdapter();
    for await (const _e of ollama.chatCompletionStream(
      [{ role: 'user', content: 'hi' }],
      {
        baseUrl: 'http://localhost:11434/',
        model: 'llama3.2',
        extraHeaders: { 'X-Ollama-Tag': 'dev' },
      },
    )) {
      void _e;
    }
    expect(fetchSpy.mock.calls[1]![0]).toBe('http://localhost:11434/api/chat');
    expect((fetchSpy.mock.calls[1]![1]?.headers as Record<string, string>)['X-Ollama-Tag']).toBe('dev');
  });

  it('rejects HTTP 302 redirects (redirect: manual) across tester, fetchRemoteModels, adapters, and ollama /api/show', async () => {
    clearOllamaShowCache();
    const redirectResponse = () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
      });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => redirectResponse());

    const testRes = await testProvider('openai', 'https://api.openai.com/v1', 'sk-test');
    expect(testRes.success).toBe(false);
    expect(testRes.errorClass).toBe('network');
    expect(testRes.message).toMatch(/redirect/i);
    expect(fetchSpy.mock.calls[0]![1]?.redirect).toBe('manual');

    await expect(
      fetchRemoteModels('openai', 'https://api.openai.com/v1', 'sk-test'),
    ).rejects.toThrow(/redirect/i);

    const openai = new OpenAIAdapter();
    await expect(async () => {
      for await (const _e of openai.chatCompletionStream(
        [{ role: 'user', content: 'hi' }],
        { baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test', model: 'gpt-4o' },
      )) {
        void _e;
      }
    }).rejects.toMatchObject({ name: 'ProviderError', statusCode: 502 });

    const ollama = new OllamaAdapter();
    await expect(async () => {
      for await (const _e of ollama.chatCompletionStream(
        [{ role: 'user', content: 'hi' }],
        { baseUrl: 'https://ollama.example.com', model: 'llama3' },
      )) {
        void _e;
      }
    }).rejects.toMatchObject({ name: 'ProviderError', statusCode: 502 });

    await expect(
      fetchOllamaShowCapabilities(
        makeProvider({ type: 'ollama', baseUrl: 'https://ollama.example.com' }),
        'llava',
      ),
    ).rejects.toMatchObject({ name: 'ProviderError', statusCode: 502 });
  });

  it('blocks SSRF URLs directly in OpenAIAdapter, OllamaAdapter, and fetchOllamaShowCapabilities before calling fetch', async () => {
    clearOllamaShowCache();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const openai = new OpenAIAdapter();
    await expect(async () => {
      for await (const _e of openai.chatCompletionStream(
        [{ role: 'user', content: 'hi' }],
        { baseUrl: 'http://169.254.169.254/latest/meta-data', apiKey: 'sk-test', model: 'gpt-4o' },
      )) {
        void _e;
      }
    }).rejects.toThrow(ProviderError);

    const ollama = new OllamaAdapter();
    await expect(async () => {
      for await (const _e of ollama.chatCompletionStream(
        [{ role: 'user', content: 'hi' }],
        { baseUrl: 'http://[fd00:ec2::254]', model: 'llama3' },
      )) {
        void _e;
      }
    }).rejects.toThrow(ProviderError);

    await expect(
      fetchOllamaShowCapabilities(
        makeProvider({ type: 'ollama', baseUrl: 'http://metadata.google.internal.' }),
        'llava',
      ),
    ).rejects.toThrow(ProviderError);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('testProvider, fetchRemoteModels, and testModelChat support native anthropic and gemini with SSRF & 3xx protection', async () => {
    // 1. Anthropic testProvider + fetchRemoteModels (/v1/models with x-api-key + anthropic-version)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { id: 'claude-sonnet-4-20250514', display_name: 'Claude Sonnet 4', type: 'model' },
            { id: 'claude-3-5-haiku-20241022', display_name: 'Claude 3.5 Haiku', type: 'model' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const antTest = await testProvider('anthropic', 'https://api.anthropic.com', 'sk-ant-test');
    expect(antTest.success).toBe(true);
    expect(antTest.modelCount).toBe(2);
    const [antUrl, antInit] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(antUrl).toBe('https://api.anthropic.com/v1/models');
    expect((antInit.headers as Record<string, string>)['x-api-key']).toBe('sk-ant-test');
    expect((antInit.headers as Record<string, string>)['anthropic-version']).toBe('2023-06-01');
    expect(antInit.redirect).toBe('manual');

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { id: 'claude-sonnet-4-20250514', display_name: 'Claude Sonnet 4', type: 'model' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const antModels = await fetchRemoteModels('anthropic', 'https://api.anthropic.com', 'sk-ant-test', {
      existingModelNames: new Set(['claude-sonnet-4-20250514']),
    });
    expect(antModels).toEqual([
      {
        id: 'claude-sonnet-4-20250514',
        name: 'Claude Sonnet 4',
        suggestedVision: 'yes',
        alreadyAdded: true,
      },
    ]);

    // 2. Gemini testProvider + fetchRemoteModels (/v1beta/models with x-goog-api-key, strips models/ prefix, skips non-generateContent)
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          models: [
            {
              name: 'models/gemini-2.5-flash',
              displayName: 'Gemini 2.5 Flash',
              supportedGenerationMethods: ['generateContent', 'countTokens'],
            },
            {
              name: 'models/text-embedding-004',
              displayName: 'Embedding',
              supportedGenerationMethods: ['embedContent'],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const gemModels = await fetchRemoteModels(
      'gemini',
      'https://generativelanguage.googleapis.com/v1beta',
      'AIza-test-key',
    );
    expect(gemModels).toEqual([
      {
        id: 'gemini-2.5-flash',
        name: 'Gemini 2.5 Flash',
        suggestedVision: 'yes',
      },
    ]);
    const [gemUrl, gemInit] = fetchSpy.mock.calls[2] as [string, RequestInit];
    expect(gemUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models');
    expect(gemUrl).not.toContain('AIza-test-key');
    expect((gemInit.headers as Record<string, string>)['x-goog-api-key']).toBe('AIza-test-key');

    // 3. testModelChat on native Gemini provider
    const gemSse = new ReadableStream({
      start(c) {
        c.enqueue(
          new TextEncoder().encode(
            'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"OK"}]},"finishReason":"STOP"}]}\n',
          ),
        );
        c.close();
      },
    });
    fetchSpy.mockResolvedValueOnce(
      new Response(gemSse, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    );
    const chatRes = await testModelChat(
      makeProvider({
        type: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: 'AIza-test-key',
      }),
      'gemini-2.5-flash',
    );
    expect(chatRes.success).toBe(true);
    expect(chatRes.replyPreview).toBe('OK');

    // 4. 3xx redirect rejected for Anthropic/Gemini tester
    fetchSpy.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } }),
    );
    const redirRes = await testProvider('anthropic', 'https://api.anthropic.com', 'sk-ant-test');
    expect(redirRes.success).toBe(false);
    expect(redirRes.errorClass).toBe('network');
    expect(redirRes.message).toMatch(/redirect/i);
  });
});
