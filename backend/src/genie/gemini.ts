import { GoogleGenAI, type Content, type Part } from '@google/genai';
import type { ChatMessage, ModelClient, ModelEvent, ModelRequest, ToolCall } from './types';

/** Keywords Gemini's function-calling accepts; anything else (e.g. $schema) is dropped. */
const ALLOWED_SCHEMA_KEYS = new Set(['type', 'description', 'enum', 'items', 'properties', 'required', 'minimum', 'maximum']);

export function toGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (typeof schema !== 'object' || schema === null) return schema;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (!ALLOWED_SCHEMA_KEYS.has(key)) continue;
    if (key === 'properties' && typeof value === 'object' && value !== null) {
      result[key] = Object.fromEntries(Object.entries(value).map(([name, prop]) => [name, toGeminiSchema(prop)]));
    } else {
      result[key] = key === 'items' ? toGeminiSchema(value) : value;
    }
  }
  return result;
}

export function toGeminiContents(messages: ChatMessage[]): Content[] {
  return messages.map((message): Content => {
    if (message.role === 'user') return { role: 'user', parts: [{ text: message.text }] };
    if (message.role === 'assistant') {
      if (message.raw) return message.raw as Content;
      const parts: Part[] = [];
      if (message.text) parts.push({ text: message.text });
      for (const call of message.toolCalls) parts.push({ functionCall: { name: call.name, args: call.args } });
      return { role: 'model', parts };
    }
    return {
      role: 'user',
      parts: message.results.map((result) => ({
        functionResponse: {
          name: result.name,
          response: result.ok ? { output: result.content } : { error: result.content },
        },
      })),
    };
  });
}

export class GeminiModel implements ModelClient {
  readonly name: string;
  private readonly ai: GoogleGenAI;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    this.ai = new GoogleGenAI({ apiKey });
    this.name = `gemini:${model}`;
  }

  async *generate(request: ModelRequest): AsyncGenerator<ModelEvent> {
    const stream = await this.ai.models.generateContentStream({
      model: this.model,
      contents: toGeminiContents(request.messages),
      config: {
        systemInstruction: request.system,
        temperature: 0.2,
        abortSignal: request.signal,
        tools: request.tools.length
          ? [
              {
                functionDeclarations: request.tools.map((tool) => ({
                  name: tool.name,
                  description: tool.description,
                  parametersJsonSchema: toGeminiSchema(tool.parameters),
                })),
              },
            ]
          : undefined,
      },
    });

    const rawParts: Part[] = [];
    const toolCalls: ToolCall[] = [];
    const usage = { inputTokens: 0, outputTokens: 0 };

    for await (const chunk of stream) {
      for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
        rawParts.push(part);
        if (part.text && !part.thought) yield { type: 'text', text: part.text };
        if (part.functionCall?.name) {
          toolCalls.push({
            id: part.functionCall.id ?? `call_${toolCalls.length + 1}`,
            name: part.functionCall.name,
            args: (part.functionCall.args ?? {}) as Record<string, unknown>,
          });
        }
      }
      if (chunk.usageMetadata) {
        usage.inputTokens = chunk.usageMetadata.promptTokenCount ?? usage.inputTokens;
        usage.outputTokens =
          (chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0) ||
          usage.outputTokens;
      }
    }
    yield { type: 'done', toolCalls, raw: { role: 'model', parts: rawParts }, usage };
  }
}
