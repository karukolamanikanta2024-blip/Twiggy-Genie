'use client';

import { Minus, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useCart } from '@/lib/cart';
import { rupees } from '@/lib/format';
import type { Approval, Order, Preview } from '@/lib/types';
import { Badge, Button, Card, EmptyState, ErrorBanner, Spinner, VegMark } from './ui';

export function Totals({ data }: { data: { subtotal: number; delivery_fee: number; platform_fee: number; tax: number; total: number; eta_minutes: number | null } }) {
  const rows: Array<[string, number]> = [
    ['Subtotal', data.subtotal],
    ['Delivery', data.delivery_fee],
    ['Platform fee', data.platform_fee],
    ['Tax (5%)', data.tax],
  ];
  return (
    <dl className="space-y-1 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between text-stone-600">
          <dt>{label}</dt>
          <dd>{rupees(value)}</dd>
        </div>
      ))}
      <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
        <dt>Total</dt>
        <dd>{rupees(data.total)}</dd>
      </div>
      {data.eta_minutes !== null && <p className="pt-1 text-xs text-muted">Delivery in about {data.eta_minutes} min</p>}
    </dl>
  );
}

const APPROVAL_TEXT: Record<Approval, string> = {
  over_budget: 'I approve going over my budget for this order.',
  high_value: 'I approve this order, which is above ₹2,000.',
};

/** The cart, with the same preview-then-confirm steps Genie follows. */
export function CartPanel({ title = 'Your cart' }: { title?: string }) {
  const { cart, setItem, clear, busy, error, dismissError, refresh } = useCart();
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [approvals, setApprovals] = useState<Record<string, boolean>>({});
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!cart) return <Spinner label="Loading cart" />;

  const blocked = cart.problems.length > 0;

  async function startPreview() {
    setWorking(true);
    setProblem(null);
    try {
      const res = await api<{ preview: Preview }>('/api/orders/preview', { method: 'POST' });
      setPreview(res.preview);
      setApprovals({});
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : 'Could not prepare the preview.');
    } finally {
      setWorking(false);
    }
  }

  async function place() {
    if (!preview) return;
    setWorking(true);
    setProblem(null);
    try {
      await api<{ order: Order }>('/api/orders', {
        method: 'POST',
        body: {
          confirmation_id: preview.confirmation_id,
          approve_over_budget: Boolean(approvals.over_budget),
          approve_high_value: Boolean(approvals.high_value),
        },
      });
      await refresh();
      router.push('/orders');
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : 'Could not place the order.');
      if (e instanceof ApiError && ['CONFIRMATION_EXPIRED', 'CONFIRMATION_INVALIDATED', 'CART_CHANGED'].includes(e.code)) setPreview(null);
    } finally {
      setWorking(false);
    }
  }

  const allApproved = preview?.required_approvals.every((a) => approvals[a]) ?? false;

  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        {cart.items.length > 0 && !preview && (
          <button onClick={() => void clear()} className="flex items-center gap-1 text-xs text-muted hover:text-red-700" disabled={busy}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> Clear
          </button>
        )}
      </div>

      {error && <ErrorBanner onDismiss={dismissError}>{error.message}</ErrorBanner>}
      {problem && <ErrorBanner onDismiss={() => setProblem(null)}>{problem}</ErrorBanner>}

      {cart.items.length === 0 ? (
        <EmptyState title="Your cart is empty">Add dishes from a restaurant, or ask Genie.</EmptyState>
      ) : preview ? (
        <div className="space-y-3">
          <p className="text-sm font-medium">Review your order from {preview.restaurant?.name}</p>
          <ul className="divide-y divide-line text-sm">
            {preview.items.map((item) => (
              <li key={item.dish_id} className="flex justify-between py-1.5">
                <span>
                  {item.quantity} × {item.name}
                </span>
                <span>{rupees(item.line_total)}</span>
              </li>
            ))}
          </ul>
          <Totals data={preview} />
          <p className="text-xs text-muted">Delivering to {preview.delivery_to}. This preview is valid for {Math.round(preview.expires_in_seconds / 60)} minutes.</p>
          {preview.required_approvals.map((approval) => (
            <label key={approval} className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={Boolean(approvals[approval])}
                onChange={(e) => setApprovals((a) => ({ ...a, [approval]: e.target.checked }))}
              />
              <span>{APPROVAL_TEXT[approval]}</span>
            </label>
          ))}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setPreview(null)} disabled={working}>
              Back to cart
            </Button>
            <Button className="flex-1" onClick={place} disabled={working || !allApproved}>
              {working ? 'Placing…' : `Confirm and place order · ${rupees(preview.total)}`}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">From {cart.restaurant?.name}</p>
          <ul className="divide-y divide-line">
            {cart.items.map((item) => (
              <li key={item.dish_id} className="flex items-center gap-2 py-2 text-sm">
                <VegMark type={item.veg_type} />
                <span className="flex-1">{item.name}</span>
                <div className="flex items-center gap-1">
                  <button className="rounded border border-line p-1 hover:bg-stone-50" aria-label={`Remove one ${item.name}`} disabled={busy} onClick={() => void setItem(item.dish_id, item.quantity - 1)}>
                    <Minus className="h-3 w-3" aria-hidden />
                  </button>
                  <span className="w-5 text-center" aria-label={`Quantity ${item.quantity}`}>
                    {item.quantity}
                  </span>
                  <button className="rounded border border-line p-1 hover:bg-stone-50" aria-label={`Add one ${item.name}`} disabled={busy || item.quantity >= 20} onClick={() => void setItem(item.dish_id, item.quantity + 1)}>
                    <Plus className="h-3 w-3" aria-hidden />
                  </button>
                </div>
                <span className="w-16 text-right">{rupees(item.line_total)}</span>
              </li>
            ))}
          </ul>
          <Totals data={cart} />
          {cart.required_approvals.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {cart.required_approvals.includes('over_budget') && <Badge tone="warn">Over your {rupees(cart.budget)} budget</Badge>}
              {cart.required_approvals.includes('high_value') && <Badge tone="warn">Above ₹2,000</Badge>}
            </div>
          )}
          {blocked && (
            <ErrorBanner>
              <ul className="list-disc pl-4">
                {cart.problems.map((p, i) => (
                  <li key={i}>{p.message}</li>
                ))}
              </ul>
            </ErrorBanner>
          )}
          <Button className="w-full" onClick={startPreview} disabled={working || busy || blocked}>
            {working ? 'Preparing…' : 'Review order'}
          </Button>
        </div>
      )}
    </Card>
  );
}
