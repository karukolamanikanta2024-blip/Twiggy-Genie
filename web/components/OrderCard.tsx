'use client';

import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { rupees, STATUS_LABEL, STATUS_STEPS } from '@/lib/format';
import type { Order } from '@/lib/types';
import { Badge, Button, Card, ErrorBanner } from './ui';

function Progress({ status }: { status: Order['status'] }) {
  const current = STATUS_STEPS.indexOf(status);
  return (
    <ol className="flex items-center gap-1" aria-label={`Status: ${STATUS_LABEL[status]}`}>
      {STATUS_STEPS.map((step, i) => (
        <li key={step} className="flex flex-1 flex-col items-center gap-1 text-center">
          <span
            className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] ${i <= current ? 'bg-brand-500 text-white' : 'bg-stone-200 text-stone-500'}`}
            aria-current={i === current ? 'step' : undefined}
          >
            {i < current || status === 'DELIVERED' ? <Check className="h-3 w-3" aria-hidden /> : i + 1}
          </span>
          <span className={`hidden text-[11px] sm:block ${i === current ? 'font-medium text-ink' : 'text-muted'}`}>{STATUS_LABEL[step]}</span>
        </li>
      ))}
    </ol>
  );
}

export function OrderCard({ order, onChange }: { order: Order; onChange: (order: Order) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      onChange((await api<{ order: Order }>(`/api/orders/${order.id}/cancel`, { method: 'POST' })).order);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not cancel the order.');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const cancelled = order.status === 'CANCELLED';
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{order.restaurant.name}</h3>
          <p className="text-xs text-muted">
            Order {order.id.slice(0, 8)} · placed {new Date(order.status_history.placed_at ?? '').toLocaleString('en-IN')}
          </p>
        </div>
        <Badge tone={cancelled ? 'bad' : order.status === 'DELIVERED' ? 'good' : 'warn'}>{STATUS_LABEL[order.status]}</Badge>
      </div>

      {cancelled ? <p className="text-sm text-red-700">This order was cancelled.</p> : <Progress status={order.status} />}
      {order.eta_remaining_minutes !== null && !cancelled && <p className="text-sm text-stone-600">Arriving in about {order.eta_remaining_minutes} min</p>}

      <ul className="divide-y divide-line text-sm">
        {order.items.map((item) => (
          <li key={item.dish_id} className="flex justify-between py-1">
            <span>
              {item.quantity} × {item.name}
            </span>
            <span>{rupees(item.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted">Delivering to {order.delivery_address}</span>
        <span className="font-semibold">{rupees(order.total)}</span>
      </div>

      {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}
      {order.can_cancel &&
        (confirming ? (
          <div className="flex items-center gap-2">
            <span className="text-sm">Cancel this order?</span>
            <Button size="sm" variant="danger" disabled={busy} onClick={cancel}>
              <X className="h-3.5 w-3.5" aria-hidden /> Yes, cancel
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
              Keep it
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setConfirming(true)}>
            Cancel order
          </Button>
        ))}
      {!order.can_cancel && !cancelled && order.status !== 'DELIVERED' && <p className="text-xs text-muted">The restaurant has started preparing this order, so it can no longer be cancelled.</p>}
    </Card>
  );
}
