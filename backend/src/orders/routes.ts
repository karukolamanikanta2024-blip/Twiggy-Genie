import { Router } from 'express';
import { currentUser, requireAuth } from '../auth/middleware';
import { parseInput, wrap } from '../http/errors';
import { uuid } from '../http/params';
import { placeOrderSchema } from './schemas';
import { config } from '../config';
import { isTerminal } from './lifecycle';
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from './service';

export const ordersRouter = Router();

ordersRouter.use(requireAuth);

ordersRouter.post(
  '/preview',
  wrap(async (_req, res) => {
    res.json({ preview: await previewOrder(currentUser(res)) });
  }),
);

ordersRouter.post(
  '/',
  wrap(async (req, res) => {
    const input = parseInput(placeOrderSchema, req.body);
    res.status(201).json({ order: await placeOrder(currentUser(res), input) });
  }),
);

ordersRouter.get(
  '/',
  wrap(async (_req, res) => {
    res.json({ orders: await listOrders(currentUser(res)) });
  }),
);

/**
 * Server-sent events: sends the order now, then again whenever its status changes,
 * and closes once it is delivered or cancelled.
 */
ordersRouter.get(
  '/:id/stream',
  wrap(async (req, res) => {
    const user = currentUser(res);
    const id = parseInput(uuid, req.params.id);
    let order = await trackOrder(user, id); // 404 for someone else's order, before any stream starts

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (data: unknown) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(data)}\n\n`);
    };
    send({ type: 'order', order });
    if (isTerminal(order.status)) {
      send({ type: 'end' });
      res.end();
      return;
    }

    let checking = false;
    const timer = setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        const next = await trackOrder(user, id);
        if (next.status !== order.status) send({ type: 'order', order: next });
        order = next;
        if (isTerminal(next.status)) {
          send({ type: 'end' });
          clearInterval(timer);
          res.end();
        }
      } catch {
        clearInterval(timer);
        res.end();
      } finally {
        checking = false;
      }
    }, config.orderStreamIntervalMs);
    res.on('close', () => clearInterval(timer));
  }),
);

ordersRouter.get(
  '/:id',
  wrap(async (req, res) => {
    res.json({ order: await trackOrder(currentUser(res), parseInput(uuid, req.params.id)) });
  }),
);

ordersRouter.post(
  '/:id/cancel',
  wrap(async (req, res) => {
    res.json({ order: await cancelOrder(currentUser(res), parseInput(uuid, req.params.id)) });
  }),
);
