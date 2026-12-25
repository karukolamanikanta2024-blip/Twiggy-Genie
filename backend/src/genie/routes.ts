import { Router, type Request } from 'express';
import { z } from 'zod';
import { bearerToken } from '../auth/tokens';
import { currentUser, requireAuth } from '../auth/middleware';
import { config } from '../config';
import { AppError, parseInput, wrap } from '../http/errors';
import { uuid } from '../http/params';
import { runAgent } from './agent';
import { GeminiModel } from './gemini';
import { withRetry } from './retry';
import { McpToolSource } from './mcpClient';
import { buildSystemPrompt } from './prompt';
import { getLiveContext } from './context';
import { createConversation, displayMessages, latestConversation, loadConversation, loadRecentOrders, saveConversation } from './store';
import type { AgentEvent, ModelClient } from './types';

export interface GenieDeps {
  /** Null when no LLM is configured; the chat endpoint then says so instead of pretending. */
  modelFactory: () => ModelClient | null;
  mcpUrl: (req: Request) => string;
}

export function defaultGenieDeps(): GenieDeps {
  return {
    modelFactory: () => (config.geminiApiKey ? withRetry(new GeminiModel(config.geminiApiKey, config.geminiModel)) : null),
    mcpUrl: () => config.mcpUrl || `http://127.0.0.1:${config.port}/mcp`,
  };
}

const chatSchema = z.object({
  conversation_id: uuid.optional(),
  location: z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).optional(),
  message: z.string().trim().min(1, 'message is required').max(2000, 'message is too long (2000 characters at most)'),
});

const recentRequests = new Map<string, number[]>();
function withinRateLimit(userId: string, now = Date.now()): boolean {
  const recent = (recentRequests.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= config.genieMessagesPerMinute) {
    recentRequests.set(userId, recent);
    return false;
  }
  recent.push(now);
  recentRequests.set(userId, recent);
  return true;
}

const busy = new Set<string>();

export function createGenieRouter(deps: GenieDeps): Router {
  const router = Router();
  router.use(requireAuth);

  router.post(
    '/chat',
    wrap(async (req, res) => {
      const user = currentUser(res);
      const input = parseInput(chatSchema, req.body);

      const model = deps.modelFactory();
      if (!model) {
        throw new AppError(503, 'LLM_NOT_CONFIGURED', 'Genie needs a Gemini API key. Set GEMINI_API_KEY on the server and restart.');
      }
      if (!withinRateLimit(user.id)) {
        throw new AppError(429, 'RATE_LIMITED', 'You are sending messages too quickly. Please wait a moment.');
      }

      const conversation = input.conversation_id
        ? await loadConversation(user.id, input.conversation_id)
        : await createConversation(user.id);
      if (busy.has(conversation.id)) {
        throw new AppError(409, 'CONVERSATION_BUSY', 'Genie is still answering your previous message.');
      }
      busy.add(conversation.id);

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      const send = (event: AgentEvent) => {
        if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
      };
      const abort = new AbortController();
      res.on('close', () => {
        if (!res.writableEnded) abort.abort();
      });

      let tools: McpToolSource | undefined;
      try {
        const token = bearerToken(req.header('authorization'))!;
        tools = await McpToolSource.connect(deps.mcpUrl(req), token);
        const [recentOrders, live] = await Promise.all([loadRecentOrders(user.id), getLiveContext(user.city, input.location)]);
        console.log('Live context:', live);
        const system = buildSystemPrompt(user, recentOrders, new Date(), live);
        const result = await runAgent(
          { model, tools, system, maxSteps: config.genieMaxSteps },
          { messages: conversation.messages, state: conversation.state, userText: input.message, emit: send, signal: abort.signal },
        );
        // Saved only when the whole turn succeeded, so history never holds a half-finished tool exchange.
        await saveConversation(user.id, { id: conversation.id, messages: result.messages, state: result.state });
        send({ type: 'done', conversationId: conversation.id, usage: result.usage, toolCalls: result.toolCalls });
      } catch (error) {
        console.error('Genie turn failed', error);
        send({ type: 'error', code: 'GENIE_FAILED', message: 'Genie ran into a problem. Please try again.' });
      } finally {
        busy.delete(conversation.id);
        await tools?.close();
        res.end();
      }
    }),
  );

  router.get(
    '/conversations/latest',
    wrap(async (_req, res) => {
      const conversation = await latestConversation(currentUser(res).id);
      res.json({
        conversation: conversation ? { id: conversation.id, messages: displayMessages(conversation.messages) } : null,
      });
    }),
  );

  router.get(
    '/conversations/:id',
    wrap(async (req, res) => {
      const conversation = await loadConversation(currentUser(res).id, parseInput(uuid, req.params.id));
      res.json({ conversation: { id: conversation.id, messages: displayMessages(conversation.messages) } });
    }),
  );

  return router;
}
