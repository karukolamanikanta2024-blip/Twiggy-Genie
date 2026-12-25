import express, { type RequestHandler } from 'express';
import { config } from './config';
import { authRouter } from './auth/routes';
import { cartRouter } from './cart/routes';
import { catalogRouter } from './catalog/routes';
import { evalRouter } from './eval/routes';
import { createGenieRouter, defaultGenieDeps, type GenieDeps } from './genie/routes';
import { errorHandler, notFoundHandler } from './http/errors';
import { ordersRouter } from './orders/routes';
import { mcpRouter } from './mcp/routes';
import { meRouter } from './profile/routes';

/** Lets the web app, if hosted on a different origin, call the API from the browser. */
const cors: RequestHandler = (req, res, next) => {
  const origin = req.header('origin');
  if (origin && config.webOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
};

export function createApp(options: { genie?: GenieDeps } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors);
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use('/api/auth', authRouter);
  app.use('/api/me', meRouter);
  app.use('/api/eval', evalRouter);
  app.use('/api/restaurants', catalogRouter);
  app.use('/api/cart', cartRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/mcp', mcpRouter);
  app.use('/api/genie', createGenieRouter(options.genie ?? defaultGenieDeps()));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
