export {
  ProviderError,
  type ChatMessage,
  type AdapterConfig,
  type AdapterStreamOptions,
  type ChatCompletionResult,
  type ProviderAdapter,
  type JsonSchemaTool,
} from './base.js';
export { OpenAIAdapter } from './openai.js';
export { OllamaAdapter } from './ollama.js';
export { AnthropicAdapter, DEFAULT_ANTHROPIC_VERSION } from './anthropic.js';
export { GeminiAdapter } from './gemini.js';
import type { ProviderAdapter } from './base.js';
import type { ProviderType } from '@my-copilot/shared';
import { OpenAIAdapter } from './openai.js';
import { OllamaAdapter } from './ollama.js';
import { AnthropicAdapter } from './anthropic.js';
import { GeminiAdapter } from './gemini.js';

/**
 * Factory to get the appropriate adapter for a provider type.
 *
 * @param type - The provider type ('openai', 'ollama', 'anthropic', or 'gemini')
 * @returns The adapter instance for the given provider type
 * @throws Error if the provider type is not supported
 */
export function getAdapter(type: ProviderType): ProviderAdapter {
  switch (type) {
    case 'openai':
      return new OpenAIAdapter();
    case 'ollama':
      return new OllamaAdapter();
    case 'anthropic':
      return new AnthropicAdapter();
    case 'gemini':
      return new GeminiAdapter();
  }
}
