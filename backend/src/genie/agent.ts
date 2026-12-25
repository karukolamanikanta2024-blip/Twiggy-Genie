import { gateCancelOrder, gatePlaceOrder, observeToolResult, type GateDecision, type GateState } from './gate';
import type { ToolSource } from './mcpClient';
import { describeToolCall, summarizeResult, truncateForTrace } from './trace';
import type { AgentEvent, ChatMessage, ModelClient, ModelEvent, ToolCall, ToolResult, Usage } from './types';

export interface AgentDeps {
  model: ModelClient;
  tools: ToolSource;
  system: string;
  maxSteps: number;
}

export interface RunInput {
  messages: ChatMessage[];
  state: GateState;
  userText: string;
  emit: (event: AgentEvent) => void;
  signal?: AbortSignal;
}

export interface RunOutput {
  messages: ChatMessage[];
  state: GateState;
  usage: Usage;
  toolCalls: number;
  finalText: string;
}

const MAX_HISTORY_MESSAGES = 80;
const EMPTY_REPLY = "Sorry, I didn't catch that. Could you tell me again what you'd like to order?";
const STEP_LIMIT_REPLY = "I'm having trouble finishing that. Could you say again what you'd like, or check your cart?";

/** Keeps the most recent messages, starting at a user message so no tool result is left orphaned. */
export function trimHistory(messages: ChatMessage[]): ChatMessage[] {
  if (messages.length <= MAX_HISTORY_MESSAGES) return messages;
  const tail = messages.slice(-MAX_HISTORY_MESSAGES);
  const firstUser = tail.findIndex((m) => m.role === 'user');
  return firstUser === -1 ? tail : tail.slice(firstUser);
}

function decide(call: ToolCall, state: GateState, userText: string): GateDecision {
  if (call.name === 'place_order') return gatePlaceOrder(state, call.args, userText);
  if (call.name === 'cancel_order') return gateCancelOrder(userText) ?? { allow: true, args: call.args };
  return { allow: true, args: call.args };
}

/**
 * One user turn: ask the model, run the tools it requests through MCP, give it the results,
 * and repeat until it answers in words. Tool calls to place_order and cancel_order pass
 * through the gate first.
 */
export async function runAgent(deps: AgentDeps, input: RunInput): Promise<RunOutput> {
  const messages: ChatMessage[] = [...input.messages, { role: 'user', text: input.userText }];
  const state: GateState = {
    turn: input.state.turn + 1,
    pending: input.state.pending ? { ...input.state.pending } : null,
  };
  const declarations = await deps.tools.tools();
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  let toolCallCount = 0;
  let finalText = '';

  for (let step = 0; step <= deps.maxSteps; step++) {
    const lastStep = step === deps.maxSteps;
    let text = '';
    let done: Extract<ModelEvent, { type: 'done' }> | undefined;

    for await (const event of deps.model.generate({
      system: deps.system,
      messages: [...trimHistory(messages)],
      tools: lastStep ? [] : declarations,
      signal: input.signal,
    })) {
      if (event.type === 'text') {
        text += event.text;
        input.emit({ type: 'text', text: event.text });
      } else {
        done = event;
      }
    }
    if (!done) throw new Error('The model ended its reply without a final event');
    usage.inputTokens += done.usage.inputTokens;
    usage.outputTokens += done.usage.outputTokens;

    const wantsTools = done.toolCalls.length > 0 && !lastStep;
    if (!wantsTools) {
      // Never store tool calls that will not be answered: the next request would be malformed.
      if (!text.trim()) {
        text = done.toolCalls.length > 0 ? STEP_LIMIT_REPLY : EMPTY_REPLY;
        input.emit({ type: 'text', text });
      }
      messages.push({ role: 'assistant', text, toolCalls: [] });
      finalText = text;
      break;
    }

    messages.push({ role: 'assistant', text, toolCalls: done.toolCalls, raw: done.raw });
    const results: ToolResult[] = [];
    for (const call of done.toolCalls) {
      toolCallCount++;
      results.push(await execute(deps.tools, call, state, input.userText, input.emit));
    }
    messages.push({ role: 'tool', results });
  }

  return { messages, state, usage, toolCalls: toolCallCount, finalText };
}

async function execute(
  tools: ToolSource,
  call: ToolCall,
  state: GateState,
  userText: string,
  emit: (event: AgentEvent) => void,
): Promise<ToolResult> {
  emit({ type: 'tool_call', id: call.id, name: call.name, args: call.args, description: describeToolCall(call.name, call.args) });

  const decision = decide(call, state, userText);
  let ok: boolean;
  let content: unknown;
  if (decision.allow) {
    ({ ok, content } = await tools.call(call.name, decision.args));
  } else {
    ok = false;
    content = { error: { code: 'NEEDS_USER_CONFIRMATION', message: decision.message } };
  }
  observeToolResult(state, call.name, ok, content);

  emit({
    type: 'tool_result',
    id: call.id,
    name: call.name,
    ok,
    summary: summarizeResult(call.name, ok, content),
    data: truncateForTrace(content),
  });
  if (ok && (call.name === 'add_to_cart' || call.name === 'view_cart')) emit({ type: 'cart', cart: content });
  if (ok && call.name === 'preview_order') emit({ type: 'preview', preview: content });
  if (ok && (call.name === 'place_order' || call.name === 'track_order' || call.name === 'cancel_order')) {
    emit({ type: 'order', order: content });
  }
  return { callId: call.id, name: call.name, ok, content };
}
