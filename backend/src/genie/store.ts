import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { genieConversations, orderItems, orders, restaurants } from '../db/schema';
import { AppError } from '../http/errors';
import { newGateState, type GateState } from './gate';
import type { RecentOrder } from './prompt';
import type { ChatMessage } from './types';

export interface Conversation {
  id: string;
  messages: ChatMessage[];
  state: GateState;
}

function toConversation(row: typeof genieConversations.$inferSelect): Conversation {
  const state = row.state as Partial<GateState>;
  return {
    id: row.id,
    messages: row.messages as ChatMessage[],
    state: { turn: state.turn ?? 0, pending: state.pending ?? null, limit: state.limit ?? null },
  };
}

export async function createConversation(userId: string): Promise<Conversation> {
  const [row] = await db.insert(genieConversations).values({ userId, state: newGateState() as never }).returning();
  return toConversation(row!);
}

/** A conversation that belongs to someone else is reported as not found. */
export async function loadConversation(userId: string, id: string): Promise<Conversation> {
  const [row] = await db
    .select()
    .from(genieConversations)
    .where(and(eq(genieConversations.id, id), eq(genieConversations.userId, userId)));
  if (!row) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'No conversation with that id');
  return toConversation(row);
}

export async function latestConversation(userId: string): Promise<Conversation | null> {
  const [row] = await db
    .select()
    .from(genieConversations)
    .where(eq(genieConversations.userId, userId))
    .orderBy(desc(genieConversations.updatedAt))
    .limit(1);
  return row ? toConversation(row) : null;
}

export async function saveConversation(userId: string, conversation: Conversation): Promise<void> {
  await db
    .update(genieConversations)
    .set({ messages: conversation.messages as unknown[], state: conversation.state as never, updatedAt: new Date() })
    .where(and(eq(genieConversations.id, conversation.id), eq(genieConversations.userId, userId)));
}

/** What the browser needs to redraw a conversation: just the words that were said. */
export function displayMessages(messages: ChatMessage[]): Array<{ role: 'user' | 'assistant'; text: string }> {
  const shown: Array<{ role: 'user' | 'assistant'; text: string }> = [];
  for (const message of messages) {
    if (message.role === 'user') shown.push({ role: 'user', text: message.text });
    else if (message.role === 'assistant' && message.text.trim()) shown.push({ role: 'assistant', text: message.text });
  }
  return shown;
}

/** The user's last few orders, so Genie can answer "my usual". Read-only history, never used to place orders. */
export async function loadRecentOrders(userId: string, limit = 5): Promise<RecentOrder[]> {
  const rows = await db
    .select({ id: orders.id, placedAt: orders.placedAt, total: orders.total, status: orders.status, restaurant: restaurants.name })
    .from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt))
    .limit(limit);
  const result: RecentOrder[] = [];
  for (const row of rows) {
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, row.id));
    result.push({
      placedOn: row.placedAt.toISOString().slice(0, 10),
      restaurant: row.restaurant,
      items: items.map((i) => `${i.quantity}× ${i.name}`).join(', '),
      total: row.total,
      status: row.status,
    });
  }
  return result;
}
