'use client';

import { RotateCcw, Send, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, openStream, readEventStream } from '@/lib/api';
import { useCart } from '@/lib/cart';
import { getLocation } from '@/lib/location';
import { STATUS_LABEL } from '@/lib/format';
import type { AgentEvent, Order, Preview } from '@/lib/types';
import { Markdown } from './Markdown';
import { PreviewCard } from './PreviewCard';
import { ToolTrace, type TraceStep } from './ToolTrace';
import { Button, ErrorBanner } from './ui';

interface Item {
  id: string;
  role: 'user' | 'assistant' | 'status';
  text: string;
  steps: TraceStep[];
  preview?: Preview;
  error?: string;
  streaming?: boolean;
}

const SUGGESTIONS = [
  'Find me spicy vegetarian food under ₹300',
  'Show me restaurants that deliver within 30 minutes',
  "What's in my cart?",
];

let counter = 0;
const uid = () => `m${Date.now()}-${counter++}`;

function friendly(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'LLM_NOT_CONFIGURED') return "Genie isn't switched on yet: the server needs a GEMINI_API_KEY (see the README).";
    if (error.code === 'RATE_LIMITED') return 'You are sending messages a little too fast. Give it a few seconds.';
    return error.message;
  }
  return 'Something went wrong. Please try again.';
}

export function GenieChat() {
  const { refresh, setCart } = useCart();
  const [items, setItems] = useState<Item[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);
  const watched = useRef(new Set<string>());
  const controllers = useRef(new Set<AbortController>());

  useEffect(() => {
    const live = controllers.current;
    api<{ conversation: { id: string; messages: Array<{ role: 'user' | 'assistant'; text: string }> } | null }>('/api/genie/conversations/latest')
      .then(({ conversation }) => {
        if (!conversation) return;
        setConversationId(conversation.id);
        setItems(conversation.messages.map((m) => ({ id: uid(), role: m.role, text: m.text, steps: [] })));
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
    return () => live.forEach((c) => c.abort());
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [items]);

  /** Live order tracking: shows each new status in the chat as it happens. */
  const watchOrder = useCallback((order: Order) => {
    if (watched.current.has(order.id)) return;
    watched.current.add(order.id);
    const controller = new AbortController();
    controllers.current.add(controller);
    let last: string | null = null;
    openStream(`/api/orders/${order.id}/stream`, { signal: controller.signal })
      .then((res) =>
        readEventStream<{ type: 'order'; order: Order } | { type: 'end' }>(res, (event) => {
          if (event.type !== 'order' || event.order.status === last) return;
          last = event.order.status;
          const text = `Order ${order.id.slice(0, 8)} · ${STATUS_LABEL[event.order.status]}`;
          setItems((prev) => [...prev, { id: uid(), role: 'status', text, steps: [] }]);
        }),
      )
      .catch(() => undefined)
      .finally(() => controllers.current.delete(controller));
  }, []);

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || busy) return;
    setBusy(true);
    setInput('');
    const botId = uid();
    setItems((prev) => [
      ...prev,
      { id: uid(), role: 'user', text, steps: [] },
      { id: botId, role: 'assistant', text: '', steps: [], streaming: true },
    ]);
    const patch = (change: (item: Item) => Item) => setItems((prev) => prev.map((i) => (i.id === botId ? change(i) : i)));

    const controller = new AbortController();
    controllers.current.add(controller);
    try {
      const res = await openStream('/api/genie/chat', {
        method: 'POST',
        body: { conversation_id: conversationId ?? undefined, message: text, location: await getLocation() },
        signal: controller.signal,
      });
      await readEventStream<AgentEvent>(res, (event) => {
        switch (event.type) {
          case 'text':
            patch((i) => ({ ...i, text: i.text + event.text }));
            break;
          case 'tool_call':
            patch((i) => ({ ...i, steps: [...i.steps, { id: event.id, name: event.name, description: event.description, args: event.args, status: 'running' }] }));
            break;
          case 'tool_result':
            patch((i) => ({
              ...i,
              steps: i.steps.map((s) => (s.id === event.id ? { ...s, status: event.ok ? 'ok' : 'error', summary: event.summary, data: event.data } : s)),
            }));
            break;
          case 'cart':
            setCart(event.cart);
            break;
          case 'preview':
            patch((i) => ({ ...i, preview: event.preview }));
            void refresh();
            break;
          case 'order':
            void refresh();
            if (event.order.status !== 'CANCELLED') watchOrder(event.order);
            break;
          case 'done':
            setConversationId(event.conversationId);
            break;
          case 'error':
            patch((i) => ({ ...i, error: event.message }));
            break;
        }
      });
    } catch (error) {
      if ((error as Error).name !== 'AbortError') patch((i) => ({ ...i, error: friendly(error) }));
    } finally {
      controllers.current.delete(controller);
      patch((i) => ({ ...i, streaming: false }));
      setBusy(false);
      void refresh();
    }
  }

  const lastPreviewId = [...items].reverse().find((i) => i.preview)?.id;

  return (
    <section aria-label="Chat with Genie" className="flex h-[calc(100dvh-7.5rem)] min-h-[420px] flex-col rounded-xl border border-line bg-white">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2 font-semibold">
          <Sparkles className="h-4 w-4 text-brand-500" aria-hidden /> Genie
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy || items.length === 0}
          onClick={() => {
            setItems([]);
            setConversationId(null);
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> New chat
        </Button>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
        {loading ? null : items.length === 0 ? (
          <div className="mx-auto max-w-md pt-8 text-center">
            <p className="font-medium">What would you like to eat?</p>
            <p className="mt-1 text-sm text-muted">Tell Genie in your own words. It knows your diet and allergies, shows you everything before ordering, and only orders after you say yes.</p>
            <div className="mt-4 flex flex-col gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => void send(s)} className="rounded-lg border border-line px-3 py-2 text-left text-sm hover:bg-stone-50">
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          items.map((item) =>
            item.role === 'status' ? (
              <p key={item.id} className="text-center text-xs text-muted">
                {item.text}
              </p>
            ) : item.role === 'user' ? (
              <div key={item.id} className="flex justify-end">
                <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-brand-500 px-3.5 py-2 text-sm text-white">{item.text}</p>
              </div>
            ) : (
              <div key={item.id} className="max-w-[92%] space-y-2">
                <ToolTrace steps={item.steps} />
                {item.text && (
                  <div className="rounded-2xl rounded-bl-sm bg-stone-100 px-3.5 py-2 text-sm">
                    <Markdown text={item.text} />
                  </div>
                )}
                {item.streaming && !item.text && item.steps.length === 0 && <p className="text-sm text-muted">Thinking…</p>}
                {item.preview && <PreviewCard preview={item.preview} active={item.id === lastPreviewId && !busy} onReply={(t) => void send(t)} />}
                {item.error && <ErrorBanner>{item.error}</ErrorBanner>}
              </div>
            ),
          )
        )}
        <div ref={bottomRef} />
      </div>

      <form
        className="flex items-end gap-2 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <label htmlFor="genie-input" className="sr-only">
          Message Genie
        </label>
        <textarea
          id="genie-input"
          rows={1}
          value={input}
          maxLength={2000}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send(input);
            }
          }}
          placeholder="Order something spicy under ₹300, no peanuts…"
          className="max-h-32 flex-1 resize-none rounded-lg border border-line px-3 py-2 text-sm"
        />
        <Button type="submit" disabled={busy || !input.trim()} aria-label="Send message">
          <Send className="h-4 w-4" aria-hidden />
        </Button>
      </form>
    </section>
  );
}
