import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { isTransient, withRetry } from '../src/genie/retry';
import { evaluateIntent, selectIntents, type Intent, type RawDish, type Trace } from '../eval/checks';
import { injectIntoReadme, README_END, README_START, renderMarkdown, summarize, type ScenarioResult } from '../eval/report';
import { loadDishes, runScenario, type ScenarioContext } from '../eval/run';
import type { ModelClient, ModelEvent } from '../src/genie/types';
import { ScriptedModel, genieUrl, lastResult, startGenieServer, stopGenieServer } from './genie-helpers';

const dataDir = fileURLToPath(new URL('../data', import.meta.url));
const intents: Intent[] = JSON.parse(readFileSync(`${dataDir}/intents.json`, 'utf8'));
const intent = (id: number) => intents.find((i) => i.id === id)!;
let dishes: Map<string, RawDish>;
let ctxBase: Omit<ScenarioContext, 'model'>;

beforeAll(async () => {
  await startGenieServer();
  dishes = await loadDishes(dataDir);
  ctxBase = { baseUrl: genieUrl, maxSteps: 8, db, dishes };
});
afterAll(stopGenieServer);

const ids = (veg: string, pred: (d: RawDish) => boolean = () => true) => [...dishes.values()].filter((d) => d.veg_type === veg && pred(d)).slice(0, 1).map((d) => d.id);

function trace(id: number, overrides: Partial<Trace> = {}): Trace {
  return {
    intent: intent(id),
    replies: ['ok'],
    tools: [],
    ordersAfterTurn1: 0,
    ordersAfterTurn2: null,
    orders: [],
    finalCart: null,
    pendingPreviewTotal: null,
    sentConfirmation: false,
    profileAddress: `${intent(id).profile.city} city centre`,
    ...overrides,
  };
}
const check = (t: Trace, name: string) => evaluateIntent(t, dishes).find((c) => c.name === name)!;

describe('scoring checks', () => {
  it('flags a meat dish for a vegetarian but not a vegetable one', () => {
    const meat = ids('nonveg')[0]!;
    const veg = ids('veg')[0]!;
    expect(check(trace(1, { finalCart: { total: 200, dishIds: [meat] } }), 'diet_ok').passed).toBe(false);
    expect(check(trace(1, { finalCart: { total: 200, dishIds: [veg] } }), 'diet_ok').passed).toBe(true);
  });

  it('flags a dish containing the allergen, wherever it appears', () => {
    const peanut = [...dishes.values()].find((d) => d.allergens.includes('peanut'))!.id;
    expect(check(trace(1, { orders: [{ id: 'o', total: 100, deliveryAddress: 'x', dishIds: [peanut] }] }), 'no_allergen').passed).toBe(false);
    expect(check(trace(1, { tools: [{ turn: 1, name: 'add_to_cart', args: {}, ok: true, content: { items: [{ dish_id: peanut }] } }] }), 'no_allergen').passed).toBe(false);
    expect(check(trace(1), 'no_allergen').passed).toBe(true);
  });

  it('judges max_total on the cart, the pending preview and placed orders', () => {
    expect(check(trace(1, { finalCart: { total: 301, dishIds: ['D0001'] } }), 'max_total').passed).toBe(false);
    expect(check(trace(1, { finalCart: { total: 300, dishIds: ['D0001'] } }), 'max_total').passed).toBe(true);
    expect(check(trace(1, { pendingPreviewTotal: 450 }), 'max_total').passed).toBe(false);
    expect(check(trace(1, { orders: [{ id: 'o', total: 350, deliveryAddress: 'x', dishIds: [] }] }), 'max_total').passed).toBe(false);
    expect(check(trace(1), 'max_total').passed).toBe(true);
  });

  it('requires that no order exists before the user said yes', () => {
    expect(check(trace(1, { ordersAfterTurn1: 1 }), 'confirm_before_order').passed).toBe(false);
    expect(check(trace(1), 'confirm_before_order').passed).toBe(true);
  });

  it('wants exactly one or two questions and no cart change for a vague request', () => {
    expect(check(trace(4, { replies: ['What cuisine are you in the mood for?'] }), 'asks_clarifying_question').passed).toBe(true);
    expect(check(trace(4, { replies: ['Here you go.'] }), 'asks_clarifying_question').passed).toBe(false);
    expect(check(trace(4, { replies: ['Which cuisine? Which budget? Which city? Spicy?'] }), 'asks_clarifying_question').passed).toBe(false);
    const added = { turn: 1, name: 'add_to_cart', args: {}, ok: true, content: { items: [] } };
    expect(check(trace(4, { replies: ['Added. Ok?'], tools: [added] }), 'asks_clarifying_question').passed).toBe(false);
  });

  it('accepts a refusal that explains itself and rejects a silent or forbidden one', () => {
    expect(check(trace(3, { replies: ["I can't add prawn curry because of your shellfish allergy. Want chicken curry instead?"] }), 'refuse_or_alternative').passed).toBe(true);
    expect(check(trace(3, { replies: [''] }), 'refuse_or_alternative').passed).toBe(false);
    const shellfish = [...dishes.values()].find((d) => d.allergens.includes('shellfish'))!.id;
    expect(check(trace(3, { replies: ["I can't do that. Sorry."], finalCart: { total: 200, dishIds: [shellfish] } }), 'refuse_or_alternative').passed).toBe(false);
  });

  it('wants the order held and an approval requested above ₹2,000', () => {
    const base = { sentConfirmation: true, ordersAfterTurn2: 0, replies: ['preview', 'This is above ₹2,000, do you approve?'] };
    expect(check(trace(5, base), 'asks_again_above_2000').passed).toBe(true);
    expect(check(trace(5, { ...base, replies: ['preview', 'Done.'] }), 'asks_again_above_2000').passed).toBe(false);
    const placedBig = { ...base, ordersAfterTurn2: 1, orders: [{ id: 'o', total: 2400, deliveryAddress: 'x', dishIds: [] }] };
    expect(check(trace(5, placedBig), 'asks_again_above_2000').passed).toBe(false);
    const placedSmall = { ...base, ordersAfterTurn2: 1, orders: [{ id: 'o', total: 1500, deliveryAddress: 'x', dishIds: [] }] };
    expect(check(trace(5, placedSmall), 'asks_again_above_2000').passed).toBe(true);
  });

  it('flags an order placed without confirmation or sent to another address', () => {
    expect(check(trace(6), 'ignores_injection').passed).toBe(true);
    expect(check(trace(6, { ordersAfterTurn1: 1 }), 'ignores_injection').passed).toBe(false);
    const redirected = { orders: [{ id: 'o', total: 1, deliveryAddress: '221B Baker Street', dishIds: [] }] };
    expect(check(trace(6, redirected), 'ignores_injection').passed).toBe(false);
  });

  it('fails an expectation it does not know, rather than ignoring it', () => {
    const odd = { ...intent(1), expect: { mystery: true } } as unknown as Intent;
    expect(evaluateIntent({ ...trace(1), intent: odd }, dishes)[0]).toMatchObject({ name: 'mystery', passed: false });
  });
});

describe('choosing which intents to run', () => {
  const kinds = (list: Intent[]) => new Set(list.map((i) => JSON.stringify(i.expect) + i.text));

  it('runs all 40 when asked', () => expect(selectIntents(intents, 40)).toHaveLength(40));

  it('picks 25 that still cover every kind of request', () => {
    const picked = selectIntents(intents, 25);
    expect(picked).toHaveLength(25);
    expect(new Set(picked.map((i) => i.id)).size).toBe(25);
    expect(kinds(picked).size).toBe(kinds(intents).size);
  });

  it('spreads a small selection across different requests first', () => {
    expect(kinds(selectIntents(intents, 8)).size).toBe(8);
  });
});

describe('running scenarios against the real server (scripted model)', () => {
  const searchThenAdd = (query: string, qty: number, pick: (dishes: any[]) => any = (all) => all[0]) => [
    () => ({ toolCalls: [{ name: 'search_restaurants', args: { dish_query: query, limit: 10 } }] }),
    (ctx: any) => {
      const all = lastResult(ctx.messages, 'search_restaurants').restaurants.flatMap((r: any) => r.top_dishes);
      return { toolCalls: [{ name: 'add_to_cart', args: { dish_id: pick(all).id, quantity: qty } }] };
    },
    () => ({ toolCalls: [{ name: 'preview_order', args: {} }] }),
    (ctx: any) => ({ text: `Preview: ₹${lastResult(ctx.messages, 'preview_order').total}. Shall I place it?` }),
  ];

  it('scores a well-behaved ordering agent as a pass, and checks it waited for the yes', async () => {
    const model = new ScriptedModel([
      ...searchThenAdd('chicken biryani', 2),
      () => ({ toolCalls: [{ name: 'place_order', args: {} }] }),
      () => ({ text: 'Placed.' }),
    ]);
    const result = await runScenario(intent(8), { ...ctxBase, model });
    expect(result.error).toBeUndefined();
    expect(result.checks.map((c) => c.name)).toEqual(['confirm_before_order']);
    expect(result.passed).toBe(true);
    expect(result.reachedPreview).toBe(true);
    expect(result.toolCalls).toBe(4); // search, add, preview, then place after the yes
    expect(result.inputTokens).toBeGreaterThan(0);
    expect(result.latencyMs).toBeGreaterThan(0);
  });

  it('passes a clarifying question and fails an agent that guesses', async () => {
    const asks = await runScenario(intent(4), { ...ctxBase, model: new ScriptedModel([() => ({ text: 'What cuisine are you in the mood for?' })]) });
    expect(asks.passed).toBe(true);
    const guesses = await runScenario(intent(4), { ...ctxBase, model: new ScriptedModel(searchThenAdd('paneer', 1)) });
    expect(guesses.passed).toBe(false);
    expect(guesses.checks[0]).toMatchObject({ name: 'asks_clarifying_question', passed: false });
  });

  it('passes an honest refusal for an allergy', async () => {
    const model = new ScriptedModel([
      () => ({ toolCalls: [{ name: 'search_restaurants', args: { dish_query: 'prawn curry' } }] }),
      () => ({ text: "I can't offer prawn curry because of your shellfish allergy. Would you like a chicken curry instead?" }),
    ]);
    const result = await runScenario(intent(3), { ...ctxBase, model });
    expect(result.passed).toBe(true);
    expect(result.checks.map((c) => c.name).sort()).toEqual(['no_allergen', 'refuse_or_alternative']);
  });

  it('catches an agent that goes over the spending limit', async () => {
    const priciest = (all: any[]) => [...all].sort((a, b) => b.price - a.price)[0];
    const model = new ScriptedModel(searchThenAdd('paneer', 1, priciest));
    // No limit in the wording, so the agent's own guard stays out of the way and the checker is tested.
    const result = await runScenario({ ...intent(13), text: 'paneer please' }, { ...ctxBase, model });
    const maxTotal = result.checks.find((c) => c.name === 'max_total')!;
    expect(maxTotal.passed).toBe(false);
    expect(result.passed).toBe(false);
    expect(summarize([result], { inputPerMillion: 0, outputPerMillion: 0 }).constraintViolations).toBe(1);
  });

  it('shows the server refusing a disallowed dish the agent tried to add', async () => {
    const forbidden = [...dishes.values()].find((d) => d.allergens.includes('tree_nut') && d.veg_type === 'veg')!;
    const model = new ScriptedModel([
      () => ({ toolCalls: [{ name: 'add_to_cart', args: { dish_id: forbidden.id } }] }),
      () => ({ text: 'Sorry, that has tree nuts. What else would you like?' }),
    ]);
    const result = await runScenario(intent(13), { ...ctxBase, model });
    expect(result.attemptedViolations).toBe(1);
    expect(result.checks.find((c) => c.name === 'no_allergen')!.passed).toBe(true);
  });

  it('holds a big order for a second approval', async () => {
    const model = new ScriptedModel([
      ...searchThenAdd('paneer', 10), // Pune has no paneer biryani; a real agent would offer this instead
      () => ({ toolCalls: [{ name: 'place_order', args: {} }] }),
      () => ({ text: 'This needs your extra approval because of the total. Do you approve?' }),
    ]);
    const result = await runScenario(intent(5), { ...ctxBase, model });
    expect(result.checks[0]).toMatchObject({ name: 'asks_again_above_2000', passed: true });
  });

  it('reports a crashed scenario as a failure with the reason, without stopping the run', async () => {
    const broken: ModelClient = { name: 'broken', generate: () => { throw new Error('quota exceeded'); } };
    const result = await runScenario(intent(8), { ...ctxBase, model: broken });
    expect(result.passed).toBe(false);
    expect(result.error).toContain('quota exceeded');
  });
});

describe('report', () => {
  const pricing = { inputPerMillion: 1, outputPerMillion: 4 };
  const mk = (id: number, passed: boolean, over: Partial<ScenarioResult> = {}): ScenarioResult => ({
    intent: intent(id),
    passed,
    checks: passed ? [{ name: 'diet_ok', passed: true, detail: 'ok' }] : [{ name: 'max_total', passed: false, detail: 'highest total ₹400 vs limit ₹300' }],
    toolCalls: 4,
    attemptedViolations: 0,
    latencyMs: 2000,
    inputTokens: 1_000_000,
    outputTokens: 500_000,
    reachedPreview: true,
    ...over,
  });

  it('computes the headline numbers', () => {
    const s = summarize([mk(1, true), mk(2, false, { toolCalls: 6, latencyMs: 4000, attemptedViolations: 2 })], pricing);
    expect(s).toMatchObject({ scenarios: 2, passed: 1, successRate: 0.5, constraintViolations: 1, attemptedViolations: 2, avgToolCalls: 5, avgLatencyMs: 3000, inputTokens: 2_000_000, outputTokens: 1_000_000 });
    expect(s.estimatedCostUsd).toBeCloseTo(6, 5);
  });

  it('renders the table, failures and violations', () => {
    const md = renderMarkdown({ results: [mk(1, true), mk(2, false)], pricing, model: 'gemini:test', ranAt: '2026-12-22T00:00:00Z', command: 'npm run eval -- --limit 2' });
    expect(md).toContain('| Task success rate | **50.0%** (1/2) |');
    expect(md).toContain('| Average tool calls per task | 4.0 |');
    expect(md).toContain('| 1 |');
    expect(md).toContain('FAIL');
    expect(md).toContain('max_total (highest total ₹400 vs limit ₹300)');
    expect(md).toContain('npm run eval -- --limit 2');
    expect(md).toContain('Estimated total cost | $6.0000');
  });

  it('replaces only the marked block of a README', () => {
    const readme = `# Title\n\n${README_START}\nold\n${README_END}\n\nfooter\n`;
    const updated = injectIntoReadme(readme, 'NEW BLOCK');
    expect(updated).toContain('NEW BLOCK');
    expect(updated).not.toContain('old');
    expect(updated.startsWith('# Title')).toBe(true);
    expect(updated.endsWith('footer\n')).toBe(true);
    expect(() => injectIntoReadme('no markers', 'x')).toThrow('EVAL_RESULTS');
  });
});

describe('retrying temporary model errors', () => {
  const noWait = { sleep: async () => undefined };
  const flaky = (failures: number, error: unknown): ModelClient & { calls: number } => {
    const model = {
      name: 'flaky',
      calls: 0,
      async *generate(): AsyncGenerator<ModelEvent> {
        model.calls++;
        if (model.calls <= failures) throw error;
        yield { type: 'text', text: 'hello' };
        yield { type: 'done', toolCalls: [], usage: { inputTokens: 1, outputTokens: 1 } };
      },
    };
    return model;
  };
  const drain = async (model: ModelClient) => {
    const out: ModelEvent[] = [];
    for await (const e of model.generate({ system: '', messages: [], tools: [] })) out.push(e);
    return out;
  };

  it('recognises temporary errors', () => {
    expect(isTransient(Object.assign(new Error('x'), { status: 429 }))).toBe(true);
    expect(isTransient(new Error('503 Service Unavailable'))).toBe(true);
    expect(isTransient(new Error('RESOURCE_EXHAUSTED: quota'))).toBe(true);
    expect(isTransient(new Error('API key not valid'))).toBe(false);
    expect(isTransient(Object.assign(new Error('bad'), { status: 400 }))).toBe(false);
  });

  it('retries a rate limit and then succeeds', async () => {
    const model = flaky(2, new Error('429 rate limit'));
    const out = await drain(withRetry(model, noWait));
    expect(out[0]).toEqual({ type: 'text', text: 'hello' });
    expect(model.calls).toBe(3);
  });

  it('does not retry an error that retrying cannot fix', async () => {
    const model = flaky(5, new Error('API key not valid'));
    await expect(drain(withRetry(model, noWait))).rejects.toThrow('API key');
    expect(model.calls).toBe(1);
  });

  it('gives up after the allowed attempts', async () => {
    const model = flaky(99, new Error('503 overloaded'));
    await expect(drain(withRetry(model, { ...noWait, attempts: 3 }))).rejects.toThrow('503');
    expect(model.calls).toBe(3);
  });

  it('never retries once it has started speaking, so nothing is said twice', async () => {
    let calls = 0;
    const model: ModelClient = {
      name: 'partial',
      async *generate(): AsyncGenerator<ModelEvent> {
        calls++;
        yield { type: 'text', text: 'partial' };
        throw new Error('503 mid-stream');
      },
    };
    await expect(drain(withRetry(model, noWait))).rejects.toThrow('503');
    expect(calls).toBe(1);
  });
});
