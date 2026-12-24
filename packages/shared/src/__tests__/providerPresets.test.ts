import { describe, it, expect } from 'vitest';
import { PROVIDER_PRESETS, getProviderPreset } from '../providerPresets.js';
import { resolveProviderEndpoints } from '../providerUrl.js';

describe('PROVIDER_PRESETS', () => {
  it('defines all 11 mainstream cloud and local provider presets with unique IDs', () => {
    expect(PROVIDER_PRESETS).toHaveLength(11);
    const ids = new Set(PROVIDER_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(11);
    expect(ids.has('openai')).toBe(true);
    expect(ids.has('gemini')).toBe(true);
    expect(ids.has('deepseek')).toBe(true);
    expect(ids.has('openrouter')).toBe(true);
    expect(ids.has('siliconflow')).toBe(true);
    expect(ids.has('zhipu')).toBe(true);
    expect(ids.has('qwen')).toBe(true);
    expect(ids.has('ollama')).toBe(true);
    expect(ids.has('lmstudio')).toBe(true);
    expect(ids.has('anthropic')).toBe(true);
    expect(ids.has('custom-openai')).toBe(true);
  });

  it('marks local and custom presets as not requiring API keys', () => {
    expect(getProviderPreset('ollama')?.requiresApiKey).toBe(false);
    expect(getProviderPreset('lmstudio')?.requiresApiKey).toBe(false);
    expect(getProviderPreset('custom-openai')?.requiresApiKey).toBe(false);
    expect(getProviderPreset('openai')?.requiresApiKey).toBe(true);
  });

  it('configures anthropic and gemini presets with native Wave 2 protocols', () => {
    const anthropic = getProviderPreset('anthropic');
    expect(anthropic?.type).toBe('anthropic');
    expect(anthropic?.defaultBaseUrl).toBe('https://api.anthropic.com');

    const gemini = getProviderPreset('gemini');
    expect(gemini?.type).toBe('gemini');
    expect(gemini?.defaultBaseUrl).toBe('https://generativelanguage.googleapis.com/v1beta');
  });

  it('resolves every non-empty preset defaultBaseUrl without double /v1', () => {
    for (const preset of PROVIDER_PRESETS) {
      if (!preset.defaultBaseUrl) continue;
      const resolved = resolveProviderEndpoints(
        preset.type,
        preset.defaultBaseUrl,
        preset.defaultApiPathMode,
      );
      expect(resolved.chatUrl).not.toContain('/v1/v1');
      expect(resolved.modelsUrl).not.toContain('/v1/v1');
      expect(resolved.modelsUrl).not.toContain('/v4/v1');
      expect(resolved.modelsUrl).not.toContain('/v1beta/v1beta');
    }
  });
});
