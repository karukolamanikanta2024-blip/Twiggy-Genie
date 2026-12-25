'use client';

import { ArrowLeft, Clock, MapPin, Star } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AuthGuard } from '@/components/AuthGuard';
import { CartPanel } from '@/components/CartPanel';
import { DishCard } from '@/components/DishCard';
import { Badge, EmptyState, ErrorBanner, Skeleton } from '@/components/ui';
import { api, ApiError, query } from '@/lib/api';
import type { MenuResponse } from '@/lib/types';

function Menu() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<MenuResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api<MenuResponse>(`/api/restaurants/${id}/menu${query({ include_unsuitable: showAll })}`, { signal: controller.signal })
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((e) => {
        if ((e as Error).name !== 'AbortError') setError(e instanceof ApiError ? e.message : 'Could not load the menu.');
      });
    return () => controller.abort();
  }, [id, showAll]);

  if (error) {
    return (
      <div className="space-y-3">
        <Link href="/" className="flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ArrowLeft className="h-4 w-4" aria-hidden /> All restaurants
        </Link>
        <ErrorBanner>{error}</ErrorBanner>
      </div>
    );
  }
  if (!data) return <Skeleton className="h-64" />;
  const r = data.restaurant;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-4">
        <Link href="/" className="flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ArrowLeft className="h-4 w-4" aria-hidden /> All restaurants
        </Link>
        <header>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{r.name}</h1>
            <Badge tone={r.is_open ? 'good' : 'bad'}>{r.is_open ? 'Open' : 'Closed'}</Badge>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-stone-600">
            <span>{r.cuisine}</span>
            <span className="flex items-center gap-1">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden /> {r.rating.toFixed(1)}
            </span>
            <span className="flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5" aria-hidden /> {r.distance_km.toFixed(1)} km
            </span>
            <span className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" aria-hidden /> {r.open_hours}
            </span>
          </p>
          {r.description && <p className="mt-2 text-sm text-stone-600">{r.description}</p>}
        </header>

        {!r.is_open && <ErrorBanner>This restaurant is closed and cannot take orders right now.</ErrorBanner>}
        {r.deliverable === false && <ErrorBanner>This restaurant is too far from your delivery address.</ErrorBanner>}

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
          <span>
            {data.dishes.length} dishes
            {data.hidden_unsuitable_count > 0 && ` · ${data.hidden_unsuitable_count} hidden because of your diet or allergies`}
          </span>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show dishes I can&apos;t order
          </label>
        </div>

        {data.dishes.length === 0 ? (
          <EmptyState title="Nothing here fits your diet and allergies" />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {data.dishes.map((d) => (
              <DishCard key={d.id} dish={d} />
            ))}
          </div>
        )}
      </div>
      <aside className="lg:sticky lg:top-20 lg:self-start">
        <CartPanel />
      </aside>
    </div>
  );
}

export default function RestaurantPage() {
  return (
    <AuthGuard>
      <Menu />
    </AuthGuard>
  );
}
