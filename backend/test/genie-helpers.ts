import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app';
import type { ChatMessage, ModelClient, ModelEvent, ModelRequest, ToolCall, ToolDeclaration, AgentEvent } from '../src/genie/types';

export interface ScriptContext {
  messages: ChatMessage[];
  tools: ToolDeclaration[];
  request: ModelRequest;
}
export interface ScriptOutput {
  text?: string;
  toolCalls?: Array<{ name: string; args: Record<string, unknown> }>;
}
export type ScriptStep = (ctx: ScriptContext) => ScriptOutput | Promise<ScriptOutput>;

/**
 * A stand-in for the LLM that follows a fixed script. It lets the tests exercise everything
 * around the model (tool calls over real MCP, the confirmation gate, history, streaming)
 * without a network call. It says nothing about how well Gemini itself behaves.
 */
export class ScriptedModel implements ModelClient {
  readonly name = 'scripted';
  readonly requests: ModelRequest[] = [];
  private index = 0;

  constructor(
    private readonly steps: ScriptStep[],
    private readonly repeatLast = false,
  ) {}

  async *generate(request: ModelRequest): AsyncGenerator<ModelEvent> {
    this.requests.push(request);
    const step = this.steps[Math.min(this.index, this.steps.length - 1)];
    if (!step || (this.index >= this.steps.length && !this.repeatLast)) throw new Error('script exhausted');
    this.index++;
    const output = await step({ messages: request.messages, tools: request.tools, request });
    if (output.text) yield { type: 'text', text: output.text };
    const toolCalls: ToolCall[] = (output.toolCalls ?? []).map((call, i) => ({ id: `call_${this.index}_${i}`, ...call }));
    yield { type: 'done', toolCalls, usage: { inputTokens: 100, outputTokens: 20 } };
  }
}

/** The result of the most recent call to `tool` anywhere in the conversation so far. */
export function lastResult(messages: ChatMessage[], tool: string): any {
  for (const message of [...messages].reverse()) {
    if (message.role !== 'tool') continue;
    const hit = [...message.results].reverse().find((r) => r.name === tool);
    if (hit) return hit.content;
  }
  return undefined;
}

let server: http.Server;
let model: ModelClient | null = null;
export let genieUrl = '';

export function setModel(next: ModelClient | null) {
  model = next;
}

export async function startGenieServer() {
  const app = createApp({
    genie: { modelFactory: () => model, mcpUrl: () => `${genieUrl}/mcp` },
  });
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  genieUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function stopGenieServer() {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

export interface ChatResponse {
  status: number;
  contentType: string;
  raw: string;
  events: AgentEvent[];
  body?: any;
}

export async function chat(token: string | null, body: Record<string, unknown>): Promise<ChatResponse> {
  const res = await fetch(`${genieUrl}/api/genie/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream')) {
    return { status: res.status, contentType, raw, events: [], body: raw ? JSON.parse(raw) : undefined };
  }
  const events = raw
    .split('\n\n')
    .filter((chunk) => chunk.startsWith('data: '))
    .map((chunk) => JSON.parse(chunk.slice(6)) as AgentEvent);
  return { status: res.status, contentType, raw, events };
}

export const textOf = (events: AgentEvent[]) =>
  events.filter((e): e is Extract<AgentEvent, { type: 'text' }> => e.type === 'text').map((e) => e.text).join('');
