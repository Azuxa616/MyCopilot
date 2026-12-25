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
  resolveGeminiModelUrl,
  type StreamEvent,
  type ToolCall,
  type WireImagePart,
} from '@my-copilot/shared';

type GeminiPart =
  | { text: string; thought?: boolean }
  | { inlineData: { mimeType: string; data: string } }
  | { fileData: { mimeType: string; fileUri: string } }
  | { functionCall: { id?: string; name: string; args?: Record<string, unknown> } }
  | { functionResponse: { name: string; response: Record<string, unknown> } };

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: {
      role?: string;
      parts?: GeminiPart[];
    };
    finishReason?: string;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function scrubSecret(text: string, secret?: string): string {
  if (!secret || secret.length < 4) return text;
  return text.split(secret).join('[REDACTED]');
}

function parseDataUrlImage(url: string): { mimeType: string; data: string } | null {
  const match = /^data:([^;,]+)(?:;[^,]*?)?;base64,(.+)$/s.exec(url.trim());
  if (!match) return null;
  const mimeType = match[1]!.trim();
  const data = match[2]!.trim();
  if (!mimeType || !data) return null;
  return { mimeType, data };
}

function inferImageMimeFromUrl(url: string): string {
  const lower = url.toLowerCase().split(/[?#]/)[0] ?? '';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function serializeImagePart(img: WireImagePart): GeminiPart {
  const parsed = parseDataUrlImage(img.url);
  if (parsed) {
    return {
      inlineData: {
        mimeType: parsed.mimeType,
        data: parsed.data,
      },
    };
  }
  return {
    fileData: {
      mimeType: inferImageMimeFromUrl(img.url),
      fileUri: img.url,
    },
  };
}

function parseArgsObject(raw: string): Record<string, unknown> {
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

function parseFunctionResponseObject(content: string | null): Record<string, unknown> {
  if (content === null) return { result: '' };
  const trimmed = content.trim();
  if (!trimmed) return { result: '' };
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { result: parsed };
  } catch {
    return { result: content };
  }
}

function sanitizeJsonSchemaForGemini(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map(sanitizeJsonSchemaForGemini);
  }
  if (schema !== null && typeof schema === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
      if (key === '$schema') continue;
      out[key] = sanitizeJsonSchemaForGemini(value);
    }
    return out;
  }
  return schema;
}

function appendOrMergeContent(
  target: GeminiContent[],
  role: 'user' | 'model',
  parts: GeminiPart[],
): void {
  if (parts.length === 0) return;
  const prev = target[target.length - 1];
  if (prev && prev.role === role) {
    prev.parts.push(...parts);
    return;
  }
  target.push({ role, parts: [...parts] });
}

function serializeMessages(messages: ChatMessage[]): {
  systemInstruction?: { parts: Array<{ text: string }> };
  contents: GeminiContent[];
} {
  const systemParts: string[] = [];
  const contents: GeminiContent[] = [];
  const toolCallNameById = new Map<string, string>();

  for (const msg of messages) {
    if (msg.role === 'system') {
      if (typeof msg.content === 'string' && msg.content.trim().length > 0) {
        systemParts.push(msg.content);
      }
      continue;
    }

    if (msg.role === 'user') {
      const parts: GeminiPart[] = [];
      if (typeof msg.content === 'string' && msg.content.length > 0) {
        parts.push({ text: msg.content });
      }
      if (msg.images && msg.images.length > 0) {
        for (const img of msg.images) {
          parts.push(serializeImagePart(img));
        }
      }
      if (parts.length === 0) {
        parts.push({ text: '' });
      }
      appendOrMergeContent(contents, 'user', parts);
      continue;
    }

    if (msg.role === 'assistant') {
      const parts: GeminiPart[] = [];
      if (typeof msg.content === 'string' && msg.content.length > 0) {
        parts.push({ text: msg.content });
      }
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        for (const tc of msg.toolCalls) {
          toolCallNameById.set(tc.id, tc.name);
          parts.push({
            functionCall: {
              name: tc.name,
              args: parseArgsObject(tc.arguments),
            },
          });
        }
      }
      if (parts.length > 0) {
        appendOrMergeContent(contents, 'model', parts);
      }
      continue;
    }

    if (msg.role === 'tool') {
      const fnName =
        msg.name ||
        (msg.toolCallId ? toolCallNameById.get(msg.toolCallId) : undefined) ||
        'tool';
      appendOrMergeContent(contents, 'user', [
        {
          functionResponse: {
            name: fnName,
            response: parseFunctionResponseObject(msg.content),
          },
        },
      ]);
    }
  }

  return {
    ...(systemParts.length > 0
      ? { systemInstruction: { parts: [{ text: systemParts.join('\n\n') }] } }
      : {}),
    contents,
  };
}

function serializeTools(tools: JsonSchemaTool[]): Array<Record<string, unknown>> {
  return [
    {
      functionDeclarations: tools.map((tool) => ({
        name: tool.function.name,
        description: tool.function.description,
        parameters: sanitizeJsonSchemaForGemini(tool.function.parameters),
      })),
    },
  ];
}

function buildGeminiHeaders(config: AdapterConfig): Record<string, string> {
  const headers: Record<string, string> = {};
  if (config.extraHeaders) {
    for (const [key, value] of Object.entries(config.extraHeaders)) {
      if (key.toLowerCase() === 'content-type') continue;
      headers[key] = value;
    }
  }
  headers['Content-Type'] = 'application/json';

  const existingLower = new Set(Object.keys(headers).map((k) => k.toLowerCase()));
  const hasCustomKey =
    existingLower.has('x-goog-api-key') || existingLower.has('authorization');
  if (config.apiKey && !hasCustomKey) {
    headers['x-goog-api-key'] = config.apiKey;
  }
  return headers;
}

function buildRequestBody(
  messages: ChatMessage[],
  options: AdapterStreamOptions | undefined,
): Record<string, unknown> {
  const { systemInstruction, contents } = serializeMessages(messages);
  const body: Record<string, unknown> = { contents };

  if (systemInstruction) {
    body.systemInstruction = systemInstruction;
  }

  const generationConfig: Record<string, unknown> = {};
  if (options?.temperature !== undefined) generationConfig.temperature = options.temperature;
  if (options?.maxTokens !== undefined) generationConfig.maxOutputTokens = options.maxTokens;
  if (options?.topP !== undefined) generationConfig.topP = options.topP;
  if (Object.keys(generationConfig).length > 0) {
    body.generationConfig = generationConfig;
  }

  if (options?.tools && options.tools.length > 0) {
    body.tools = serializeTools(options.tools);
    if (options.toolChoice) {
      const mode =
        options.toolChoice === 'required'
          ? 'ANY'
          : options.toolChoice === 'none'
            ? 'NONE'
            : 'AUTO';
      body.toolConfig = { functionCallingConfig: { mode } };
    }
  }

  return body;
}

function mapGeminiFinishReason(
  finishReason: string | undefined,
  hasToolCalls: boolean,
): 'stop' | 'tool_calls' | 'length' {
  if (finishReason === 'MAX_TOKENS') return 'length';
  if (hasToolCalls) return 'tool_calls';
  return 'stop';
}

function mapGeminiErrorStatus(code?: number, status?: string): number {
  if (typeof code === 'number' && code >= 400 && code < 600) return code;
  switch (status) {
    case 'UNAUTHENTICATED':
      return 401;
    case 'PERMISSION_DENIED':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'RESOURCE_EXHAUSTED':
      return 429;
    case 'INVALID_ARGUMENT':
      return 400;
    default:
      return 502;
  }
}

function parseNonStreamingPayload(
  payload: GeminiResponsePayload,
  apiKey?: string,
): ChatCompletionResult {
  if (payload.error) {
    const errMsg = scrubSecret(payload.error.message || 'Gemini error', apiKey);
    const status = mapGeminiErrorStatus(payload.error.code, payload.error.status);
    throw new ProviderError(`Gemini error: ${errMsg}`, status, payload.error);
  }

  const candidate = payload.candidates?.[0];
  const contentParts: string[] = [];
  const reasoningParts: string[] = [];
  const toolCalls: ToolCall[] = [];

  for (const part of candidate?.content?.parts ?? []) {
    if ('text' in part && typeof part.text === 'string') {
      if (part.thought) {
        reasoningParts.push(part.text);
      } else {
        contentParts.push(part.text);
      }
    } else if ('functionCall' in part && part.functionCall) {
      const fc = part.functionCall;
      toolCalls.push({
        id: fc.id || `gemini_call_${toolCalls.length}`,
        name: fc.name,
        arguments: JSON.stringify(fc.args ?? {}),
      });
    }
  }

  const reasoning = reasoningParts.join('');
  return {
    content: contentParts.join(''),
    toolCalls,
    finishReason: mapGeminiFinishReason(candidate?.finishReason, toolCalls.length > 0),
    ...(reasoning ? { reasoning } : {}),
  };
}

export class GeminiAdapter implements ProviderAdapter {
  readonly type = 'gemini' as const;

  async chatCompletion(
    messages: ChatMessage[],
    config: AdapterConfig,
    options?: AdapterStreamOptions,
  ): Promise<ChatCompletionResult> {
    const url = resolveGeminiModelUrl(config.baseUrl, config.model, {
      stream: false,
      apiPathMode: config.apiPathMode ?? 'auto',
    });

    const body = buildRequestBody(messages, options);
    const headers = buildGeminiHeaders(config);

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
        `Failed to connect to Gemini API: ${scrubSecret(
          err instanceof Error ? err.message : String(err),
          config.apiKey,
        )}`,
        502,
      );
    }

    if (!response.ok) {
      await handleErrorResponse(response, config.apiKey);
    }

    const payload = (await response.json()) as GeminiResponsePayload;
    return parseNonStreamingPayload(payload, config.apiKey);
  }

  async *chatCompletionStream(
    messages: ChatMessage[],
    config: AdapterConfig,
    options?: AdapterStreamOptions,
  ): AsyncGenerator<StreamEvent, void, unknown> {
    const url = resolveGeminiModelUrl(config.baseUrl, config.model, {
      stream: true,
      apiPathMode: config.apiPathMode ?? 'auto',
    });

    const body = buildRequestBody(messages, options);
    const headers = buildGeminiHeaders(config);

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
        `Failed to connect to Gemini API: ${scrubSecret(
          err instanceof Error ? err.message : String(err),
          config.apiKey,
        )}`,
        502,
      );
    }

    if (!response.ok) {
      await handleErrorResponse(response, config.apiKey);
    }

    // Graceful fallback if upstream responds with non-streaming JSON
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = (await response.json()) as GeminiResponsePayload;
      const result = parseNonStreamingPayload(payload, config.apiKey);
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
      throw new ProviderError('Gemini response body is empty', 502);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let nextToolIndex = 0;
    let lastFinishReason: string | undefined;
    let yieldedAnyEvent = false;

    const processChunkJson = function* (rawData: string): Generator<StreamEvent, void, unknown> {
      const data = rawData.trim();
      if (!data || data === '[DONE]') return;

      let chunk: GeminiResponsePayload;
      try {
        chunk = JSON.parse(data) as GeminiResponsePayload;
      } catch {
        return;
      }

      if (chunk.error) {
        const errMsg = scrubSecret(chunk.error.message || 'Gemini stream error', config.apiKey);
        const status = mapGeminiErrorStatus(chunk.error.code, chunk.error.status);
        if (
          status === 400 &&
          isVisionCapabilityError({ statusCode: 400, message: errMsg, details: chunk.error })
        ) {
          throw new ProviderError(
            `Gemini request failed: ${errMsg}`,
            400,
            chunk.error,
            CAPABILITY_VISION_UNSUPPORTED,
          );
        }
        throw new ProviderError(`Gemini stream error: ${errMsg}`, status, chunk.error);
      }

      const candidate = chunk.candidates?.[0];
      if (!candidate) return;

      for (const part of candidate.content?.parts ?? []) {
        if ('text' in part && typeof part.text === 'string' && part.text) {
          yieldedAnyEvent = true;
          if (part.thought) {
            yield { type: 'reasoning', text: part.text };
          } else {
            yield { type: 'content', text: part.text };
          }
        } else if ('functionCall' in part && part.functionCall) {
          const fc = part.functionCall;
          const index = nextToolIndex++;
          const id = fc.id || `gemini_call_${index}`;
          const argsStr = JSON.stringify(fc.args ?? {});
          yieldedAnyEvent = true;
          yield { type: 'tool_call_start', index };
          yield {
            type: 'tool_call_delta',
            index,
            id,
            name: fc.name,
            argumentsDelta: argsStr,
          };
          yield {
            type: 'tool_call_done',
            index,
            id,
            name: fc.name,
            arguments: argsStr,
          };
        }
      }

      if (candidate.finishReason) {
        lastFinishReason = candidate.finishReason;
      }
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
            if (!trimmed || !trimmed.startsWith('data:')) continue;
            yield* processChunkJson(trimmed.slice(5));
          }
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        const trimmed = buffer.trim();
        if (trimmed.startsWith('data:')) {
          yield* processChunkJson(trimmed.slice(5));
        }
      }

      if (yieldedAnyEvent || lastFinishReason !== undefined) {
        yield {
          type: 'finish',
          reason: mapGeminiFinishReason(lastFinishReason, nextToolIndex > 0),
        };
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
  let geminiStatus: string | undefined;

  try {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      details = await response.json();
      const normalized = Array.isArray(details) ? details[0] : details;
      const errorBody = normalized as {
        error?: { message?: string; status?: string };
        message?: string;
      };
      const errorMsg = errorBody?.error?.message ?? errorBody?.message;
      geminiStatus = errorBody?.error?.status;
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
      `Gemini request failed: ${message}`,
      statusCode,
      details,
      CAPABILITY_VISION_UNSUPPORTED,
    );
  }

  if (
    response.status === 401 ||
    response.status === 403 ||
    geminiStatus === 'UNAUTHENTICATED' ||
    geminiStatus === 'PERMISSION_DENIED'
  ) {
    throw new ProviderError(`Authentication failed: ${message}`, statusCode);
  }
  if (response.status === 429 || geminiStatus === 'RESOURCE_EXHAUSTED') {
    throw new ProviderError(`Rate limited: ${message}`, statusCode);
  }
  if (response.status === 404 || geminiStatus === 'NOT_FOUND') {
    throw new ProviderError(`Gemini model or endpoint not found: ${message}`, statusCode);
  }

  throw new ProviderError(`Gemini request failed: ${message}`, statusCode);
}
