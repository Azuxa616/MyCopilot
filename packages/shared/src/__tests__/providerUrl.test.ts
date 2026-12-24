import { describe, it, expect } from 'vitest';
import { resolveGeminiModelUrl, resolveProviderEndpoints } from '../providerUrl.js';

describe('resolveProviderEndpoints', () => {
  it('handles empty baseUrl safely', () => {
    const result = resolveProviderEndpoints('openai', '   ');
    expect(result.chatUrl).toBe('');
    expect(result.modelsUrl).toBe('');
    expect(result.rule).toBe('empty');
  });

  it('appends /v1 when openai auto baseUrl has no version suffix', () => {
    const result = resolveProviderEndpoints('openai', 'https://api.example.com///', 'auto');
    expect(result.chatUrl).toBe('https://api.example.com/v1/chat/completions');
    expect(result.modelsUrl).toBe('https://api.example.com/v1/models');
    expect(result.chatSuffix).toBe('/v1/chat/completions');
    expect(result.modelsSuffix).toBe('/v1/models');
    expect(result.rule).toBe('openai-auto-append-v1');
  });

  it('does not confuse v1 in hostname as a version path suffix', () => {
    const result = resolveProviderEndpoints('openai', 'https://v1.example.com', 'auto');
    expect(result.chatUrl).toBe('https://v1.example.com/v1/chat/completions');
    expect(result.modelsUrl).toBe('https://v1.example.com/v1/models');
    expect(result.rule).toBe('openai-auto-append-v1');
  });

  it('avoids double /v1 for /v1, /v3, /v4, /v1beta/openai, /compatible-mode/v1', () => {
    const cases = [
      'https://api.openai.com/v1',
      'https://api.deepseek.com/v1/',
      'https://open.bigmodel.cn/api/paas/v4',
      'https://ark.cn-beijing.volces.com/api/v3',
      'https://generativelanguage.googleapis.com/v1beta/openai',
      'https://dashscope.aliyuncs.com/compatible-mode/v1',
      'http://localhost:1234/v1',
    ];
    for (const url of cases) {
      const normalized = url.replace(/\/+$/, '');
      const result = resolveProviderEndpoints('openai', url, 'auto');
      expect(result.chatUrl).toBe(`${normalized}/chat/completions`);
      expect(result.modelsUrl).toBe(`${normalized}/models`);
      expect(result.chatUrl).not.toContain('/v1/v1');
      expect(result.modelsUrl).not.toContain('/v4/v1');
      expect(result.rule).toBe('openai-auto-version-suffix');
    }
  });

  it('handles full /chat/completions URL in auto mode', () => {
    const result = resolveProviderEndpoints(
      'openai',
      'https://gateway.corp.local/custom/chat/completions/',
      'auto',
    );
    expect(result.chatUrl).toBe('https://gateway.corp.local/custom/chat/completions');
    expect(result.modelsUrl).toBe('https://gateway.corp.local/custom/models');
    expect(result.rule).toBe('openai-auto-chat-suffix');
  });

  it('uses baseUrl directly as chatUrl in exact mode', () => {
    const custom = resolveProviderEndpoints('openai', 'https://proxy.example.com/ai/run/', 'exact');
    expect(custom.chatUrl).toBe('https://proxy.example.com/ai/run');
    expect(custom.modelsUrl).toBe('https://proxy.example.com/ai/run/models');
    expect(custom.rule).toBe('openai-exact');

    const withChatSuffix = resolveProviderEndpoints(
      'openai',
      'https://proxy.example.com/custom/chat/completions',
      'exact',
    );
    expect(withChatSuffix.chatUrl).toBe('https://proxy.example.com/custom/chat/completions');
    expect(withChatSuffix.modelsUrl).toBe('https://proxy.example.com/custom/models');
    expect(withChatSuffix.rule).toBe('openai-exact-chat-suffix');
  });

  it('resolves ollama standard endpoints (/api/chat, /api/tags, /api/show)', () => {
    const result = resolveProviderEndpoints('ollama', 'http://localhost:11434/', 'auto');
    expect(result.chatUrl).toBe('http://localhost:11434/api/chat');
    expect(result.modelsUrl).toBe('http://localhost:11434/api/tags');
    expect(result.showUrl).toBe('http://localhost:11434/api/show');
    expect(result.rule).toBe('ollama-standard');
  });

  it('resolves anthropic native endpoints in auto and exact modes without double /v1', () => {
    const autoAppend = resolveProviderEndpoints('anthropic', 'https://api.anthropic.com/', 'auto');
    expect(autoAppend.chatUrl).toBe('https://api.anthropic.com/v1/messages');
    expect(autoAppend.modelsUrl).toBe('https://api.anthropic.com/v1/models');
    expect(autoAppend.rule).toBe('anthropic-auto-append-v1');

    const autoVersioned = resolveProviderEndpoints('anthropic', 'https://api.anthropic.com/v1/', 'auto');
    expect(autoVersioned.chatUrl).toBe('https://api.anthropic.com/v1/messages');
    expect(autoVersioned.modelsUrl).toBe('https://api.anthropic.com/v1/models');
    expect(autoVersioned.rule).toBe('anthropic-auto-version-suffix');

    const autoFull = resolveProviderEndpoints(
      'anthropic',
      'https://proxy.example.com/custom/messages/',
      'auto',
    );
    expect(autoFull.chatUrl).toBe('https://proxy.example.com/custom/messages');
    expect(autoFull.modelsUrl).toBe('https://proxy.example.com/custom/models');
    expect(autoFull.rule).toBe('anthropic-auto-messages-suffix');

    const exact = resolveProviderEndpoints('anthropic', 'https://proxy.example.com/anthropic', 'exact');
    expect(exact.chatUrl).toBe('https://proxy.example.com/anthropic');
    expect(exact.modelsUrl).toBe('https://proxy.example.com/anthropic/models');
    expect(exact.rule).toBe('anthropic-exact');

    const exactMessages = resolveProviderEndpoints(
      'anthropic',
      'https://proxy.example.com/v1/messages',
      'exact',
    );
    expect(exactMessages.chatUrl).toBe('https://proxy.example.com/v1/messages');
    expect(exactMessages.modelsUrl).toBe('https://proxy.example.com/v1/models');
    expect(exactMessages.rule).toBe('anthropic-exact-messages-suffix');
  });

  it('resolves gemini native endpoints and model URLs cleanly', () => {
    const autoVersioned = resolveProviderEndpoints(
      'gemini',
      'https://generativelanguage.googleapis.com/v1beta/',
      'auto',
    );
    expect(autoVersioned.chatUrl).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse',
    );
    expect(autoVersioned.modelsUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models');
    expect(autoVersioned.rule).toBe('gemini-auto-version-suffix');

    const autoAppend = resolveProviderEndpoints(
      'gemini',
      'https://generativelanguage.googleapis.com',
      'auto',
    );
    expect(autoAppend.modelsUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models');
    expect(autoAppend.rule).toBe('gemini-auto-append-v1beta');

    expect(
      resolveGeminiModelUrl('https://generativelanguage.googleapis.com/v1beta', 'models/gemini-2.5-flash', {
        stream: true,
      }),
    ).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse',
    );
    expect(
      resolveGeminiModelUrl('https://generativelanguage.googleapis.com', 'gemini-2.5-pro', {
        stream: false,
      }),
    ).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent');
    expect(
      resolveGeminiModelUrl(
        'https://proxy.example.com/custom/{model}:streamGenerateContent',
        'gemini-2.5-flash',
        { stream: true, apiPathMode: 'exact' },
      ),
    ).toBe('https://proxy.example.com/custom/gemini-2.5-flash:streamGenerateContent?alt=sse');

    // Exact mode with :generateContent + stream=true normalizes to :streamGenerateContent and preserves query params
    expect(
      resolveGeminiModelUrl(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        'gemini-2.5-flash',
        { stream: true, apiPathMode: 'exact' },
      ),
    ).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse',
    );
    expect(
      resolveGeminiModelUrl(
        'https://proxy.example.com/v1beta/models/{model}:generateContent?region=us',
        'gemini-2.5-pro',
        { stream: true, apiPathMode: 'exact' },
      ),
    ).toBe(
      'https://proxy.example.com/v1beta/models/gemini-2.5-pro:streamGenerateContent?region=us&alt=sse',
    );
    expect(
      resolveGeminiModelUrl(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        'gemini-2.5-flash',
        { stream: false, apiPathMode: 'exact' },
      ),
    ).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    );
  });
});
