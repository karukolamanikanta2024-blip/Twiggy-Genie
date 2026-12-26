import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAgent } from '../src/genie/agent';
import { newGateState } from '../src/genie/gate';
import { limitAfter } from '../src/genie/limit';
import { McpToolSource } from '../src/genie/mcpClient';
import { ScriptedModel, chat, genieUrl, setModel, startGenieServer, stopGenieServer } from './genie-helpers';
import { makeUser, openBengaluruDishes } from './helpers';

beforeAll(startGenieServer);
afterAll(stopGenieServer);

describe('stated price limit', () => {
  it('is read from every sample intent that expects one', () => {
    const file = JSON.parse(readFileSync(new URL('../data/intents.json', import.meta.url), 'utf8'));
    const intents = (Array.isArray(file) ? file : file.intents) as Array<{ id: number; text: string; expect: { max_total?: number } }>;
    const wrong = intents
      .filter((i) => i.expect.max_total !== undefined && limitAfter(i.text, null) !== i.expect.max_total)
      .map((i) => `${i.id}: ${i.text}`);
    expect(wrong).toEqual([]);
  });

  it('ignores times, and can be kept or lifted', () => {
    expect(limitAfter('arrives within 30 minutes', null)).toBeNull();
    expect(limitAfter('make it two', 300)).toBe(300);
    expect(limitAfter('no limit', 300)).toBeNull();
    expect(limitAfter('300 ke andar kuch spicy', null)).toBe(300);
  });

  it.each([
    ['spice level under 3', null],
    ['arrives in under 1.5 hours', null],
    ['within 30-minute delivery', null],
    ['under 45 minutes', null],
    ['rating under 5', null],
    ['within 500 meters', null],
    ['under 600 calories', null],
    ['no more than 300', 300],
    ['below Rs. 250', 250],
    ['under ₹40', 40],
    ['under 30 minutes and under 300', 300],
    ['under 1,500 rupees', 1500],
  ])('reads "%s"', (text, expected) => {
    expect(limitAfter(text, null)).toBe(expected);
  });

  it('keeps the cart as it was when an addition would go over', async () => {
    const user = await makeUser();
    const [dish] = await openBengaluruDishes();
    const tools = await McpToolSource.connect(`${genieUrl}/mcp`, user.token);
    const add = (quantity: number) => () => ({ toolCalls: [{ name: 'add_to_cart', args: { dish_id: dish!.id, quantity } }] });
    const items = async () => (await tools.call('view_cart', {})).content as { total: number; items: Array<{ quantity: number }> };
    const turn = (quantity: number, userText: string) =>
      runAgent(
        { model: new ScriptedModel([add(quantity), () => ({ text: 'ok' })]), tools, system: '', maxSteps: 4 },
        { messages: [], state: newGateState(), userText, emit: () => {} },
      );

    const refused = await turn(1, 'something under ₹10');
    expect(JSON.stringify(refused.messages)).toContain('OVER_STATED_LIMIT');
    expect((await items()).items).toEqual([]);

    await turn(1, 'add it');
    const { total } = await items();
    await turn(5, `keep it under ${total}`);
    expect((await items()).items).toMatchObject([{ quantity: 1 }]);
    await tools.close();
  });
});
