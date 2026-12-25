'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AuthGuard } from '@/components/AuthGuard';
import { OrderCard } from '@/components/OrderCard';
import { EmptyState, ErrorBanner, Skeleton } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import type { Order } from '@/lib/types';

function Orders() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const active = orders?.some((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') ?? false;

  useEffect(() => {
    let stop = false;
    const load = () =>
      api<{ orders: Order[] }>('/api/orders')
        .then((res) => {
          if (!stop) {
            setOrders(res.orders);
            setError(null);
          }
        })
        .catch((e) => !stop && setError(e instanceof ApiError ? e.message : 'Could not load your orders.'));
    void load();
    // The status shown always comes from the backend; while an order is in flight, ask again every few seconds.
    const timer = active ? setInterval(load, 3000) : undefined;
    return () => {
      stop = true;
      if (timer) clearInterval(timer);
    };
  }, [active]);

  const replace = (order: Order) => setOrders((prev) => prev?.map((o) => (o.id === order.id ? order : o)) ?? null);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Your orders</h1>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {orders === null && !error ? (
        <Skeleton className="h-40" />
      ) : orders?.length === 0 ? (
        <EmptyState title="No orders yet">
          <Link href="/" className="text-brand-600 underline">Browse restaurants</Link> or <Link href="/genie" className="text-brand-600 underline">ask Genie</Link>.
        </EmptyState>
      ) : (
        orders?.map((o) => <OrderCard key={o.id} order={o} onChange={replace} />)
      )}
    </div>
  );
}

export default function OrdersPage() {
  return (
    <AuthGuard>
      <Orders />
    </AuthGuard>
  );
}
