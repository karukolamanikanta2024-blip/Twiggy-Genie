import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Router, type RequestHandler } from 'express';
import { currentUser, requireAuth } from '../auth/middleware';
import { wrap } from '../http/errors';
import { normalizeRpcBody } from './normalize';
import { createMcpServer } from './server';

export const mcpRouter = Router();

/** Streamable HTTP requires clients to accept both formats; plain HTTP callers often forget. */
const lenientAccept: RequestHandler = (req, _res, next) => {
  const accept = req.headers.accept ?? '';
  if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
    req.headers.accept = 'application/json, text/event-stream';
  }
  next();
};

/**
 * Stateless Streamable HTTP: each request gets its own server bound to the
 * user that the bearer token identifies, so there is no session to hijack.
 */
mcpRouter.post(
  '/',
  requireAuth,
  lenientAccept,
  wrap(async (req, res) => {
    const server = createMcpServer(currentUser(res));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, normalizeRpcBody(req.body));
  }),
);

const methodNotAllowed: RequestHandler = (_req, res) => {
  res.setHeader('Allow', 'POST');
  res.status(405).json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed. This server is stateless: use POST.' },
    id: null,
  });
};
mcpRouter.get('/', methodNotAllowed);
mcpRouter.delete('/', methodNotAllowed);
