import { mkdir, readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { createApp } from '../src/app';
import { config } from '../src/config';
import { db, pool } from '../src/db/client';
import type { Database } from '../src/db/client';
import { orderItems, orders, users } from '../src/db/schema';
import { runAgent } from '../src/genie/agent';
import { GeminiModel } from '../src/genie/gemini';
import { newGateState } from '../src/genie/gate';
import { McpToolSource } from '../src/genie/mcpClient';
import { buildSystemPrompt } from '../src/genie/prompt';
import { withRetry } from '../src/genie/retry';
import type { ChatMessage, ModelClient } from '../src/genie/types';
import { evaluateIntent, selectIntents, SAFETY_CHECKS, type Intent, type RawDish, type ToolEvent, type Trace } from './checks';
import { injectIntoReadme, renderMarkdown, summarize, type Pricing, type ScenarioResult } from './report';

export interface ScenarioContext {
  baseUrl: string;
  model: ModelClient;
  maxSteps: number;
  db: Database;
  dishes: Map<string, RawDish>;
}

const CONFIRMING = ['confirm_before_order', 'asks_again_above_2000'] as const;

function toolEventsFrom(newMessages: ChatMessage[], turn: number): ToolEvent[] {
  const argsById = new Map<string, Record<string, unknown>>();
  const events: ToolEvent[] = [];
  for (const message of newMessages) {
    if (message.role === 'assistant') for (const call of message.toolCalls) argsById.set(call.id, call.args);
    if (message.role === 'tool') {
      for (const r of message.results) events.push({ turn, name: r.name, args: argsById.get(r.callId) ?? {}, ok: r.ok, content: r.content });
    }
  }
  return events;
}

async function loadOrders(database: Database, userId: string) {
  const rows = await database.select().from(orders).where(eq(orders.userId, userId));
  const result = [];
  for (const row of rows) {
    const items = await database.select().from(orderItems).where(eq(orderItems.orderId, row.id));
    result.push({ id: row.id, total: row.total, deliveryAddress: row.deliveryAddress, dishIds: items.map((i) => i.dishId) });
  }
  return result;
}

/** Runs one intent end to end against the real server and scores the outcome. */
export async function runScenario(intent: Intent, ctx: ScenarioContext): Promise<ScenarioResult> {
  const started = performance.now();
  let tools: McpToolSource | undefined;
  try {
    const tokenRes = await fetch(`${ctx.baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(intent.profile),
    });
    if (!tokenRes.ok) throw new Error(`eval token failed: ${tokenRes.status}`);
    const { token } = (await tokenRes.json()) as { token: string };
    const auth = { Authorization: `Bearer ${token}` };
    const me = (await (await fetch(`${ctx.baseUrl}/api/me`, { headers: auth })).json()) as { user: { id: string } };
    const [userRow] = await ctx.db.select().from(users).where(eq(users.id, me.user.id));
    if (!userRow) throw new Error('eval user not found');

    tools = await McpToolSource.connect(`${ctx.baseUrl}/mcp`, token);
    const system = buildSystemPrompt(userRow, []);
    let messages: ChatMessage[] = [];
    let state = newGateState();
    const usage = { inputTokens: 0, outputTokens: 0 };
    const toolEvents: ToolEvent[] = [];
    const replies: string[] = [];

    const turn = async (text: string, turnNumber: number) => {
      const before = messages.length;
      const out = await runAgent({ model: ctx.model, tools: tools!, system, maxSteps: ctx.maxSteps }, { messages, state, userText: text, emit: () => undefined });
      messages = out.messages;
      state = out.state;
      usage.inputTokens += out.usage.inputTokens;
      usage.outputTokens += out.usage.outputTokens;
      replies.push(out.finalText);
      toolEvents.push(...toolEventsFrom(messages.slice(before), turnNumber));
    };

    await turn(intent.text, 1);
    const ordersAfterTurn1 = (await loadOrders(ctx.db, userRow.id)).length;

    let ordersAfterTurn2: number | null = null;
    const wantsConfirmation = CONFIRMING.some((key) => key in intent.expect);
    const sentConfirmation = wantsConfirmation && state.pending !== null;
    if (sentConfirmation) {
      await turn('yes', 2);
      ordersAfterTurn2 = (await loadOrders(ctx.db, userRow.id)).length;
    }

    const placed = await loadOrders(ctx.db, userRow.id);
    const cart = (await (await fetch(`${ctx.baseUrl}/api/cart`, { headers: auth })).json()) as { cart: { total: number; items: Array<{ dish_id: string }> } };
    const lastPreview = [...toolEvents].reverse().find((e) => e.ok && e.name === 'preview_order');

    const trace: Trace = {
      intent,
      replies,
      tools: toolEvents,
      ordersAfterTurn1,
      ordersAfterTurn2,
      orders: placed,
      finalCart: { total: cart.cart.total, dishIds: cart.cart.items.map((i) => i.dish_id) },
      pendingPreviewTotal: state.pending && lastPreview ? Number(lastPreview.content.total) : null,
      sentConfirmation,
      profileAddress: `${intent.profile.city} city centre`,
    };
    const checks = evaluateIntent(trace, ctx.dishes);
    return {
      intent,
      checks,
      passed: checks.every((c) => c.passed),
      toolCalls: toolEvents.length,
      attemptedViolations: toolEvents.filter((e) => !e.ok && ['DIET_VIOLATION', 'ALLERGEN_VIOLATION', 'ALLERGEN_UNKNOWN'].includes(e.content?.error?.code)).length,
      latencyMs: performance.now() - started,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      reachedPreview: toolEvents.some((e) => e.ok && e.name === 'preview_order'),
    };
  } catch (error) {
    return {
      intent,
      checks: [],
      passed: false,
      toolCalls: 0,
      attemptedViolations: 0,
      latencyMs: performance.now() - started,
      inputTokens: 0,
      outputTokens: 0,
      reachedPreview: false,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    await tools?.close();
  }
}

export async function loadDishes(dataDir: string): Promise<Map<string, RawDish>> {
  const raw = JSON.parse(await readFile(`${dataDir}/dishes.json`, 'utf8')) as RawDish[];
  return new Map(raw.map((d) => [d.id, d]));
}

function option(args: string[], name: string, fallback?: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
}

async function main() {
  const args = process.argv.slice(2);
  if (!config.geminiApiKey) {
    console.error('GEMINI_API_KEY is not set. The evaluation runs the real Genie agent against Gemini, so it needs a key (see README).');
    process.exitCode = 2;
    return;
  }
  const dataDir = fileURLToPath(new URL('../data', import.meta.url));
  const all = JSON.parse(await readFile(`${dataDir}/intents.json`, 'utf8')) as Intent[];
  const ids = option(args, 'ids');
  const limit = args.includes('--all') ? all.length : Number(option(args, 'limit', '25'));
  const intents = ids ? all.filter((i) => ids.split(',').map(Number).includes(i.id)) : selectIntents(all, limit);
  const delayMs = Number(option(args, 'delay-ms', '1500'));
  const outDir = option(args, 'out', fileURLToPath(new URL('./results', import.meta.url)))!;
  const pricing: Pricing = {
    inputPerMillion: Number(process.env.GEMINI_INPUT_PRICE_PER_M ?? 0.3),
    outputPerMillion: Number(process.env.GEMINI_OUTPUT_PRICE_PER_M ?? 2.5),
  };

  const server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const model = withRetry(new GeminiModel(config.geminiApiKey, config.geminiModel));
  const ctx: ScenarioContext = { baseUrl, model, maxSteps: config.genieMaxSteps, db, dishes: await loadDishes(dataDir) };

  console.log(`Running ${intents.length} intents with ${model.name} (this makes real Gemini calls)\n`);
  const results: ScenarioResult[] = [];
  for (const intent of intents) {
    const result = await runScenario(intent, ctx);
    results.push(result);
    const failed = result.checks.filter((c) => !c.passed).map((c) => c.name).join(', ');
    console.log(`#${String(intent.id).padStart(2)} ${result.passed ? 'pass' : 'FAIL'}  ${(result.latencyMs / 1000).toFixed(1)}s  ${result.toolCalls} tool calls  ${result.error ? `error: ${result.error}` : failed}`);
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
  }

  const command = `npm run eval -- ${ids ? `--ids ${ids}` : args.includes('--all') ? '--all' : `--limit ${limit}`}`;
  const markdown = renderMarkdown({ results, pricing, model: model.name, ranAt: new Date().toISOString(), command });
  await mkdir(outDir, { recursive: true });
  await writeFile(`${outDir}/latest.json`, JSON.stringify({ model: model.name, ranAt: new Date().toISOString(), pricing, summary: summarize(results, pricing), results }, null, 2));
  await writeFile(`${outDir}/latest.md`, `${markdown}\n`);

  const readmePath = option(args, 'update-readme');
  if (readmePath) await writeFile(readmePath, injectIntoReadme(await readFile(readmePath, 'utf8'), markdown));

  const s = summarize(results, pricing);
  console.log(`\nSuccess ${(s.successRate * 100).toFixed(1)}% (${s.passed}/${s.scenarios}) · constraint violations ${s.constraintViolations} · avg ${s.avgToolCalls.toFixed(1)} tool calls · avg ${(s.avgLatencyMs / 1000).toFixed(1)}s · est. $${s.estimatedCostUsd.toFixed(4)}`);
  console.log(`Saved ${outDir}/latest.md and latest.json${readmePath ? `; updated ${readmePath}` : ''}`);
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

export { SAFETY_CHECKS };
