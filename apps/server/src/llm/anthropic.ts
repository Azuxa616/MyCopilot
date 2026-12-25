import type {
  ProviderAdapter,
  ChatMessage,
  AdapterConfig,
  AdapterStreamOptions,
  ChatCompletionResult,
  JsonSchemaTool,
} from './base.js';
import { ProviderError } from './base.js';
import { safeProviderFetch, SsrfBlockedError } from './ssrf.js';
import { CAPABILITY_VISION_UNSUPPORTED, isVisionCapabilityError } from '../capability/classify.js';
import {
  resolveProviderEndpoints,
  type StreamEvent,
  type ToolCall,
  type WireImagePart,
} from '@my-copilot/shared';

export const DEFAULT_ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_ANTHROPIC_MAX_TOKENS = 4096;

type AnthropicContentBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | {
      type: 'image';
      source:
        | { type: 'base64'; media_type: string; data: string }
        | { type: 'url'; url: string };
    }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string };

interface AnthropicMessageParam {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

interface AnthropicResponseBody {
  id?: string;
  type?: string;
  content?: Array<{
    type: string;
    text?: string;
    thinking?: string;
    id?: string;
    name?: string;
    input?: Record<string, unknown>;
  }>;
  stop_reason?: string | null;
  error?: {
    type?: string;
    message?: string;
  };
}

interface AnthropicStreamEventPayload {
  type?: string;
  index?: number;
  content_block?: {
    type?: string;
    text?: string;
    thinking?: string;
    id?: string;
    name?: string;
    input?: Record<string, unknown>;
  };
  delta?: {
    type?: string;
    text?: string;
    thinking?: string;
    partial_json?: string;
    stop_reason?: string | null;
  };
  error?: {
    type?: string;
    message?: string;
  };
}

function scrubSecret(text: string, secret?: string): string {
  if (!secret || secret.length < 4) return text;
  return text.split(secret).join('[REDACTED]');
}

function parseDataUrlImage(url: string): { mediaType: string; data: string } | null {
  const match = /^data:([^;,]+)(?:;[^,]*?)?;base64,(.+)$/s.exec(url.trim());
  if (!match) return null;
  const mediaType = match[1]!.trim();
  const data = match[2]!.trim();
  if (!mediaType || !data) return null;
  return { mediaType, data };
}

function serializeImageBlock(img: WireImagePart): AnthropicContentBlock {
  const parsed = parseDataUrlImage(img.url);
  if (parsed) {
    return {
      type: 'image',
      source: {
        type: 'base64',
        media_type: parsed.mediaType,
        data: parsed.data,
      },
    };
  }
  return {
    type: 'image',
    source: {
      type: 'url',
      url: img.url,
    },
  };
}

function parseToolArgumentsObject(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { value: parsed };
  } catch {
    return { raw };
  }
}

function toContentBlocks(content: string | AnthropicContentBlock[]): AnthropicContentBlock[] {
  if (Array.isArray(content)) {
    return content.filter((block) => !(block.type === 'text' && block.text.trim().length === 0));
  }
  return content.trim().length > 0 ? [{ type: 'text', text: content }] : [];
}

function appendOrMergeMessage(
  target: AnthropicMessageParam[],
  role: 'user' | 'assistant',
  content: string | AnthropicContentBlock[],
): void {
  if (typeof content === 'string') {
    if (content.trim().length === 0) return;
  } else {
    const nonEmptyBlocks = toContentBlocks(content);
    if (nonEmptyBlocks.length === 0) return;
    content = nonEmptyBlocks;
  }

  const prev = target[target.length - 1];
  if (prev && prev.role === role) {
    const merged = [...toContentBlocks(prev.content), ...toContentBlocks(content)];
    if (merged.length > 0) {
      prev.content = merged;
    }
    return;
  }
  target.push({ role, content });
}

function serializeMessages(messages: ChatMessage[]): {
  system?: string;
  messages: AnthropicMessageParam[];
} {
  const systemParts: string[] = [];
  const converted: AnthropicMessageParam[] = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      if (typeof msg.content === 'string' && msg.content.trim().length > 0) {
        systemParts.push(msg.content);
      }
      continue;
    }

    if (msg.role === 'user') {
      if (msg.images && msg.images.length > 0) {
        const blocks: AnthropicContentBlock[] = [];
        if (typeof msg.content === 'string' && msg.content.trim().length > 0) {
          blocks.push({ type: 'text', text: msg.content });
        }
        for (const img of msg.images) {
          blocks.push(serializeImageBlock(img));
        }
        appendOrMergeMessage(converted, 'user', blocks);
      } else if (typeof msg.content === 'string' && msg.content.trim().length > 0) {
        appendOrMergeMessage(converted, 'user', msg.content);
      }
      continue;
    }

    if (msg.role === 'assistant') {
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        const blocks: AnthropicContentBlock[] = [];
        if (typeof msg.content === 'string' && msg.content.trim().length > 0) {
          blocks.push({ type: 'text', text: msg.content });
        }
        for (const tc of msg.toolCalls) {
          blocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.name,
            input: parseToolArgumentsObject(tc.arguments),
          });
        }
        appendOrMergeMessage(converted, 'assistant', blocks);
      } else if (typeof msg.content === 'string' && msg.content.trim().length > 0) {
        appendOrMergeMessage(converted, 'assistant', msg.content);
      }
      continue;
    }

    if (msg.role === 'tool') {
      const toolResultBlock: AnthropicContentBlock = {
        type: 'tool_result',
        tool_use_id: msg.toolCallId ?? '',
        content: msg.content ?? '',
      };
      appendOrMergeMessage(converted, 'user', [toolResultBlock]);
    }
  }

  return {
    ...(systemParts.length > 0 ? { system: systemParts.join('\n\n') } : {}),
    messages: converted,
  };
}

function serializeTools(tools: JsonSchemaTool[]): Array<Record<string, unknown>> {
  return tools.map((tool) => ({
    name: tool.function.name,
    description: tool.function.description,
    input_schema: tool.function.parameters,
  }));
}

function buildAnthropicHeaders(config: AdapterConfig): Record<string, string> {
  const headers: Record<string, string> = {};
  if (config.extraHeaders) {
    for (const [key, value] of Object.entries(config.extraHeaders)) {
      if (key.toLowerCase() === 'content-type') continue;
      headers[key] = value;
    }
  }
  headers['content-type'] = 'application/json';

  const existingLower = new Set(Object.keys(headers).map((k) => k.toLowerCase()));
  if (!existingLower.has('anthropic-version')) {
    headers['anthropic-version'] = DEFAULT_ANTHROPIC_VERSION;
  }
  if (config.apiKey && !existingLower.has('x-api-key')) {
    headers['x-api-key'] = config.apiKey;
  }
  return headers;
}

function buildRequestBody(
  messages: ChatMessage[],
  config: AdapterConfig,
  options: AdapterStreamOptions | undefined,
  stream: boolean,
): Record<string, unknown> {
  const { system, messages: serializedMessages } = serializeMessages(messages);

  const body: Record<string, unknown> = {
    model: config.model,
    max_tokens: options?.maxTokens ?? DEFAULT_ANTHROPIC_MAX_TOKENS,
    messages: serializedMessages,
    stream,
  };

  if (system) body.system = system;
  if (options?.temperature !== undefined) body.temperature = options.temperature;
  if (options?.topP !== undefined) body.top_p = options.topP;

  if (options?.tools && options.tools.length > 0) {
    body.tools = serializeTools(options.tools);
    if (options.toolChoice || options.parallelToolCalls === false) {
      const choiceType =
        options.toolChoice === 'required'
          ? 'any'
          : options.toolChoice === 'none'
            ? 'none'
            : 'auto';
      const toolChoiceObj: Record<string, unknown> = { type: choiceType };
      if (options.parallelToolCalls === false && choiceType !== 'none') {
        toolChoiceObj.disable_parallel_tool_use = true;
      }
      body.tool_choice = toolChoiceObj;
    }
  }

  return body;
}

function mapStopReason(
  stopReason: string | null | undefined,
  hasToolCalls: boolean,
): 'stop' | 'tool_calls' | 'length' {
  if (stopReason === 'tool_use') return 'tool_calls';
  if (stopReason === 'max_tokens') return 'length';
  if (hasToolCalls && !stopReason) return 'tool_calls';
  return 'stop';
}

function mapAnthropicErrorTypeToStatus(errorType?: string): number {
  switch (errorType) {
    case 'authentication_error':
      return 401;
    case 'permission_error':
      return 403;
    case 'not_found_error':
      return 404;
    case 'rate_limit_error':
      return 429;
    case 'invalid_request_error':
    case 'request_too_large':
      return 400;
    case 'overloaded_error':
      return 529;
    default:
      return 502;
  }
}

function parseNonStreamingBody(
  body: AnthropicResponseBody,
  apiKey?: string,
): ChatCompletionResult {
  if (body.type === 'error' || body.error) {
    const errMsg = scrubSecret(body.error?.message || 'Anthropic error', apiKey);
    const status = mapAnthropicErrorTypeToStatus(body.error?.type);
    throw new ProviderError(`Anthropic error: ${errMsg}`, status, body.error);
  }

  const contentParts: string[] = [];
  const reasoningParts: string[] = [];
  const toolCalls: ToolCall[] = [];

  for (const block of body.content ?? []) {
    if (block.type === 'text' && typeof block.text === 'string') {
      contentParts.push(block.text);
    } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
      reasoningParts.push(block.thinking);
    } else if (block.type === 'tool_use') {
      toolCalls.push({
        id: block.id ?? `anthropic_call_${toolCalls.length}`,
        name: block.name ?? '',
        arguments: JSON.stringify(block.input ?? {}),
      });
    }
  }

  const reasoning = reasoningParts.join('');
  return {
    content: contentParts.join(''),
    toolCalls,
    finishReason: mapStopReason(body.stop_reason, toolCalls.length > 0),
    ...(reasoning ? { reasoning } : {}),
  };
}

export class AnthropicAdapter implements ProviderAdapter {
  readonly type = 'anthropic' as const;

  async chatCompletion(
    messages: ChatMessage[],
    config: AdapterConfig,
    options?: AdapterStreamOptions,
  ): Promise<ChatCompletionResult> {
    const { chatUrl: url } = resolveProviderEndpoints(
      'anthropic',
      config.baseUrl,
      config.apiPathMode ?? 'auto',
    );

    const body = buildRequestBody(messages, config, options, false);
    const headers = buildAnthropicHeaders(config);

    let response: Response;
    try {
      response = await safeProviderFetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: options?.signal,
      });
    } catch (err: unknown) {
      if (err instanceof SsrfBlockedError) {
        throw new ProviderError(err.message, 502);
      }
      throw new ProviderError(
        `Failed to connect to Anthropic API: ${scrubSecret(
          err instanceof Error ? err.message : String(err),
          config.apiKey,
        )}`,
        502,
      );
    }

    if (!response.ok) {
      await handleErrorResponse(response, config.apiKey);
    }

    const payload = (await response.json()) as AnthropicResponseBody;
    return parseNonStreamingBody(payload, config.apiKey);
  }

  async *chatCompletionStream(
    messages: ChatMessage[],
    config: AdapterConfig,
    options?: AdapterStreamOptions,
  ): AsyncGenerator<StreamEvent, void, unknown> {
    const { chatUrl: url } = resolveProviderEndpoints(
      'anthropic',
      config.baseUrl,
      config.apiPathMode ?? 'auto',
    );

    const body = buildRequestBody(messages, config, options, true);
    const headers = buildAnthropicHeaders(config);

    let response: Response;
    try {
      response = await safeProviderFetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: options?.signal,
      });
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (err instanceof SsrfBlockedError) {
        throw new ProviderError(err.message, 502);
      }
      throw new ProviderError(
        `Failed to connect to Anthropic API: ${scrubSecret(
          err instanceof Error ? err.message : String(err),
          config.apiKey,
        )}`,
        502,
      );
    }

    if (!response.ok) {
      await handleErrorResponse(response, config.apiKey);
    }

    // Graceful fallback if an upstream proxy returns non-streaming JSON
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = (await response.json()) as AnthropicResponseBody;
      const result = parseNonStreamingBody(payload, config.apiKey);
      if (result.reasoning) {
        yield { type: 'reasoning', text: result.reasoning };
      }
      if (result.content) {
        yield { type: 'content', text: result.content };
      }
      for (let i = 0; i < result.toolCalls.length; i++) {
        const tc = result.toolCalls[i]!;
        yield { type: 'tool_call_start', index: i };
        yield {
          type: 'tool_call_delta',
          index: i,
          id: tc.id,
          name: tc.name,
          argumentsDelta: tc.arguments,
        };
        yield {
          type: 'tool_call_done',
          index: i,
          id: tc.id,
          name: tc.name,
          arguments: tc.arguments,
        };
      }
      yield { type: 'finish', reason: result.finishReason };
      return;
    }

    if (!response.body) {
      throw new ProviderError('Anthropic response body is empty', 502);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let currentEventType = '';

    // Map Anthropic content block index -> active tool call state
    const activeTools = new Map<
      number,
      { toolIndex: number; id: string; name: string; arguments: string }
    >();
    let nextToolIndex = 0;
    let emittedToolCalls = 0;
    let stopReason: string | null | undefined;
    let finished = false;

    const processDataPayload = function* (
      rawData: string,
      eventTypeHint: string,
    ): Generator<StreamEvent, boolean, unknown> {
      const data = rawData.trim();
      if (!data) return false;

      let payload: AnthropicStreamEventPayload;
      try {
        payload = JSON.parse(data) as AnthropicStreamEventPayload;
      } catch {
        return false;
      }

      const eventType = payload.type || eventTypeHint;

      if (eventType === 'error' || payload.error) {
        const errMsg = scrubSecret(payload.error?.message || 'Anthropic stream error', config.apiKey);
        const status = mapAnthropicErrorTypeToStatus(payload.error?.type);
        if (
          status === 400 &&
          isVisionCapabilityError({ statusCode: 400, message: errMsg, details: payload.error })
        ) {
          throw new ProviderError(
            `Anthropic request failed: ${errMsg}`,
            400,
            payload.error,
            CAPABILITY_VISION_UNSUPPORTED,
          );
        }
        throw new ProviderError(`Anthropic stream error: ${errMsg}`, status, payload.error);
      }

      if (eventType === 'ping' || eventType === 'message_start') {
        return false;
      }

      if (eventType === 'content_block_start') {
        const block = payload.content_block;
        const blockIndex = payload.index ?? 0;
        if (!block) return false;

        if (block.type === 'text' && block.text) {
          yield { type: 'content', text: block.text };
        } else if (block.type === 'thinking' && block.thinking) {
          yield { type: 'reasoning', text: block.thinking };
        } else if (block.type === 'tool_use') {
          const toolIndex = nextToolIndex++;
          const id = block.id ?? `anthropic_call_${toolIndex}`;
          const name = block.name ?? '';
          const initialArgs =
            block.input && Object.keys(block.input).length > 0 ? JSON.stringify(block.input) : '';
          activeTools.set(blockIndex, { toolIndex, id, name, arguments: initialArgs });
          emittedToolCalls++;
          yield { type: 'tool_call_start', index: toolIndex };
          yield {
            type: 'tool_call_delta',
            index: toolIndex,
            id,
            name,
            ...(initialArgs ? { argumentsDelta: initialArgs } : {}),
          };
        }
        return false;
      }

      if (eventType === 'content_block_delta') {
        const delta = payload.delta;
        const blockIndex = payload.index ?? 0;
        if (!delta) return false;

        if (delta.type === 'text_delta' && delta.text) {
          yield { type: 'content', text: delta.text };
        } else if (delta.type === 'thinking_delta' && delta.thinking) {
          yield { type: 'reasoning', text: delta.thinking };
        } else if (delta.type === 'input_json_delta' && delta.partial_json !== undefined) {
          const tool = activeTools.get(blockIndex);
          if (tool) {
            tool.arguments += delta.partial_json;
            yield {
              type: 'tool_call_delta',
              index: tool.toolIndex,
              argumentsDelta: delta.partial_json,
            };
          }
        }
        return false;
      }

      if (eventType === 'content_block_stop') {
        const blockIndex = payload.index ?? 0;
        const tool = activeTools.get(blockIndex);
        if (tool) {
          const finalArgs = tool.arguments.trim().length > 0 ? tool.arguments : '{}';
          yield {
            type: 'tool_call_done',
            index: tool.toolIndex,
            id: tool.id,
            name: tool.name,
            arguments: finalArgs,
          };
          activeTools.delete(blockIndex);
        }
        return false;
      }

      if (eventType === 'message_delta') {
        if (payload.delta?.stop_reason !== undefined) {
          stopReason = payload.delta.stop_reason;
        }
        return false;
      }

      if (eventType === 'message_stop') {
        for (const [blockIndex, tool] of activeTools) {
          const finalArgs = tool.arguments.trim().length > 0 ? tool.arguments : '{}';
          yield {
            type: 'tool_call_done',
            index: tool.toolIndex,
            id: tool.id,
            name: tool.name,
            arguments: finalArgs,
          };
          activeTools.delete(blockIndex);
        }
        yield { type: 'finish', reason: mapStopReason(stopReason, emittedToolCalls > 0) };
        finished = true;
        return true;
      }

      return false;
    };

    let streamDone = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          streamDone = true;
          break;
        }

        if (value) {
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) {
              currentEventType = '';
              continue;
            }
            if (trimmed.startsWith('event:')) {
              currentEventType = trimmed.slice(6).trim();
              continue;
            }
            if (!trimmed.startsWith('data:')) continue;

            const shouldStop = yield* processDataPayload(trimmed.slice(5), currentEventType);
            if (shouldStop) return;
          }
        }
      }

      // Flush trailing buffered bytes on EOF
      buffer += decoder.decode();
      if (buffer.trim()) {
        const trimmed = buffer.trim();
        if (trimmed.startsWith('data:')) {
          const shouldStop = yield* processDataPayload(trimmed.slice(5), currentEventType);
          if (shouldStop) return;
        }
      }

      if (!finished && (activeTools.size > 0 || stopReason !== undefined)) {
        for (const [blockIndex, tool] of activeTools) {
          const finalArgs = tool.arguments.trim().length > 0 ? tool.arguments : '{}';
          yield {
            type: 'tool_call_done',
            index: tool.toolIndex,
            id: tool.id,
            name: tool.name,
            arguments: finalArgs,
          };
          activeTools.delete(blockIndex);
        }
        yield { type: 'finish', reason: mapStopReason(stopReason, emittedToolCalls > 0) };
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      throw err;
    } finally {
      if (!streamDone) {
        await reader.cancel().catch(() => {});
      }
      reader.releaseLock();
    }
  }
}

async function handleErrorResponse(response: Response, apiKey?: string): Promise<never> {
  let message = `HTTP ${response.status}: ${response.statusText}`;
  let details: unknown;

  try {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      details = await response.json();
      const errorBody = details as { error?: { message?: string }; message?: string };
      const errorMsg = errorBody?.error?.message ?? errorBody?.message;
      if (errorMsg) message = errorMsg;
    } else {
      const text = await response.text();
      if (text) message = text;
    }
  } catch {
    // ignore body parsing errors
  }

  message = scrubSecret(message, apiKey);
  const statusCode =
    response.status >= 400 && response.status < 600 ? response.status : 502;

  if (
    response.status === 400 &&
    isVisionCapabilityError({ statusCode: response.status, message, details })
  ) {
    throw new ProviderError(
      `Anthropic request failed: ${message}`,
      statusCode,
      details,
      CAPABILITY_VISION_UNSUPPORTED,
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new ProviderError(`Authentication failed: ${message}`, statusCode);
  }
  if (response.status === 429) {
    throw new ProviderError(`Rate limited: ${message}`, statusCode);
  }
  if (response.status === 400) {
    throw new ProviderError(`Anthropic invalid request: ${message}`, statusCode, details);
  }

  throw new ProviderError(`Anthropic request failed: ${message}`, statusCode);
}
