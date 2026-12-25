/** Provider-neutral chat format. Adapters translate it to and from a specific LLM API. */
export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResult {
  callId: string;
  name: string;
  ok: boolean;
  /** Parsed tool output (or the error body when ok is false). */
  content: unknown;
}

export type ChatMessage =
  | { role: 'user'; text: string }
  /** `raw` keeps the provider's own representation (e.g. Gemini thought signatures) for replay. */
  | { role: 'assistant'; text: string; toolCalls: ToolCall[]; raw?: unknown }
  | { role: 'tool'; results: ToolResult[] };

export interface ToolDeclaration {
  name: string;
  description: string;
  /** JSON Schema for the arguments. */
  parameters: Record<string, unknown>;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export type ModelEvent =
  | { type: 'text'; text: string }
  | { type: 'done'; toolCalls: ToolCall[]; raw?: unknown; usage: Usage };

export interface ModelRequest {
  system: string;
  messages: ChatMessage[];
  tools: ToolDeclaration[];
  signal?: AbortSignal;
}

/** Anything that can answer a chat turn, streaming text and asking for tool calls. */
export interface ModelClient {
  readonly name: string;
  generate(request: ModelRequest): AsyncIterable<ModelEvent>;
}

export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; args: Record<string, unknown>; description: string }
  | { type: 'tool_result'; id: string; name: string; ok: boolean; summary: string; data?: unknown }
  | { type: 'cart'; cart: unknown }
  | { type: 'preview'; preview: unknown }
  | { type: 'order'; order: unknown }
  | { type: 'done'; conversationId: string; usage: Usage; toolCalls: number }
  | { type: 'error'; code: string; message: string };
