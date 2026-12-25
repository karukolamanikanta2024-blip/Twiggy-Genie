import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { genieUrl, startGenieServer, stopGenieServer } from './genie-helpers';
import { makeUser, openBengaluruDishes, setOrderElapsed, type TestUser } from './helpers';

beforeAll(async () => {
  await startGenieServer();
  config.orderStreamIntervalMs = 40;
});
afterAll(async () => {
  config.orderStreamIntervalMs = 2000;
  await stopGenieServer();
});

async function placeOrder(user: TestUser) {
  const dish = (await openBengaluruDishes()).sort((a, b) => a.price - b.price)[0]!;
  await user.put('/api/cart/items', { dish_id: dish.id });
  const preview = (await user.post('/api/orders/preview')).body.preview;
  return (await user.post('/api/orders', { confirmation_id: preview.confirmation_id })).body.order;
}

/** Reads server-sent events one at a time. */
async function openStream(token: string, orderId: string) {
  const res = await fetch(`${genieUrl}/api/orders/${orderId}/stream`, { headers: { Authorization: `Bearer ${token}` } });
  const reader = res.body?.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const next = async (timeoutMs = 3000): Promise<any | null> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const split = buffer.indexOf('\n\n');
      if (split >= 0) {
        const chunk = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        if (chunk.startsWith('data: ')) return JSON.parse(chunk.slice(6));
        continue;
      }
      const read = await Promise.race([reader!.read(), new Promise<null>((r) => setTimeout(() => r(null), 200))]);
      if (read === null) continue;
      if (read.done) return null;
      buffer += decoder.decode(read.value, { stream: true });
    }
    throw new Error('timed out waiting for an event');
  };
  return { res, next, close: () => reader?.cancel() };
}

describe('live order status stream', () => {
  it('pushes each status change and then ends', async () => {
    const user = await makeUser();
    const order = await placeOrder(user);
    const stream = await openStream(user.token, order.id);
    expect(stream.res.headers.get('content-type')).toContain('text/event-stream');

    expect((await stream.next()).order.status).toBe('PLACED');
    await setOrderElapsed(order.id, 1.5);
    expect((await stream.next()).order.status).toBe('ACCEPTED');
    await setOrderElapsed(order.id, 2.5);
    expect((await stream.next()).order.status).toBe('PREPARING');
    await setOrderElapsed(order.id, order.eta_minutes + 10);
    const delivered = await stream.next();
    expect(delivered.order.status).toBe('DELIVERED');
    expect((await stream.next()).type).toBe('end');
    expect(await stream.next()).toBeNull();
  });

  it('reports a cancelled order and closes', async () => {
    const user = await makeUser();
    const order = await placeOrder(user);
    const stream = await openStream(user.token, order.id);
    expect((await stream.next()).order.status).toBe('PLACED');
    await user.post(`/api/orders/${order.id}/cancel`);
    expect((await stream.next()).order.status).toBe('CANCELLED');
    expect((await stream.next()).type).toBe('end');
  });

  it('sends a finished order once and ends straight away', async () => {
    const user = await makeUser();
    const order = await placeOrder(user);
    await setOrderElapsed(order.id, order.eta_minutes + 10);
    const stream = await openStream(user.token, order.id);
    expect((await stream.next()).order.status).toBe('DELIVERED');
    expect((await stream.next()).type).toBe('end');
  });

  it('will not stream another user\'s order, or an unauthenticated request', async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const order = await placeOrder(owner);
    const stolen = await fetch(`${genieUrl}/api/orders/${order.id}/stream`, { headers: { Authorization: `Bearer ${other.token}` } });
    expect(stolen.status).toBe(404);
    expect(stolen.headers.get('content-type')).not.toContain('text/event-stream');
    expect((await fetch(`${genieUrl}/api/orders/${order.id}/stream`)).status).toBe(401);
    expect((await fetch(`${genieUrl}/api/orders/not-a-uuid/stream`, { headers: { Authorization: `Bearer ${owner.token}` } })).status).toBe(400);
  });
});
