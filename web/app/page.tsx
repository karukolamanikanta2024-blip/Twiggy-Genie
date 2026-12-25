'use client';

import { Search, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AuthGuard } from '@/components/AuthGuard';
import { RestaurantCard } from '@/components/RestaurantCard';
import { EmptyState, ErrorBanner, Skeleton } from '@/components/ui';
import { api, ApiError, query } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { allergenLabel, DIET_LABEL } from '@/lib/format';
import type { SearchResponse } from '@/lib/types';

const inputClass = 'rounded-lg border border-line bg-white px-3 py-2 text-sm';

function Discover() {
  const { user } = useAuth();
  const [filters, setFilters] = useState({ dish_query: '', max_price: '', min_rating: '', max_eta_minutes: '', spice: '', sort: 'rating' });
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const spice = { mild: { max_spice: 1 }, medium: { min_spice: 2, max_spice: 3 }, spicy: { min_spice: 3 } }[filters.spice as 'mild'] ?? {};
    setLoading(true);
    const timer = setTimeout(() => {
      api<SearchResponse>(
        `/api/restaurants${query({ dish_query: filters.dish_query, max_price: filters.max_price, min_rating: filters.min_rating, max_eta_minutes: filters.max_eta_minutes, sort: filters.sort, limit: 30, ...spice })}`,
        { signal: controller.signal },
      )
        .then((res) => {
          setData(res);
          setError(null);
        })
        .catch((e) => {
          if ((e as Error).name !== 'AbortError') setError(e instanceof ApiError ? e.message : 'Could not load restaurants.');
        })
        .finally(() => setLoading(false));
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
      clearTimeout(timer);
    };
  }, [filters]);

  const set = (key: keyof typeof filters) => (e: { target: { value: string } }) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Restaurants in {user?.city}</h1>
          {data && (
            <p className="text-sm text-muted">
              Showing food that fits your {DIET_LABEL[user!.diet].toLowerCase()} diet
              {data.applied_restrictions.allergens.length > 0 && ` and no ${data.applied_restrictions.allergens.map(allergenLabel).join(', ')}`}. Delivering to {data.delivery_to}.
            </p>
          )}
        </div>
        <Link href="/genie" className="flex items-center gap-1.5 rounded-lg bg-brand-50 px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-100">
          <Sparkles className="h-4 w-4" aria-hidden /> Ask Genie instead
        </Link>
      </div>

      <form role="search" className="flex flex-wrap gap-2" onSubmit={(e) => e.preventDefault()}>
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" aria-hidden />
          <label htmlFor="dish" className="sr-only">
            Search for a dish
          </label>
          <input id="dish" className={`${inputClass} w-full pl-9`} placeholder="Search a dish, e.g. paneer" value={filters.dish_query} onChange={set('dish_query')} />
        </div>
        <label className="sr-only" htmlFor="price">Maximum dish price</label>
        <select id="price" className={inputClass} value={filters.max_price} onChange={set('max_price')}>
          <option value="">Any price</option>
          {[150, 250, 350, 500].map((p) => (
            <option key={p} value={p}>Under ₹{p}</option>
          ))}
        </select>
        <label className="sr-only" htmlFor="rating">Minimum rating</label>
        <select id="rating" className={inputClass} value={filters.min_rating} onChange={set('min_rating')}>
          <option value="">Any rating</option>
          {[3.5, 4, 4.5].map((r) => (
            <option key={r} value={r}>{r}★ and up</option>
          ))}
        </select>
        <label className="sr-only" htmlFor="eta">Delivery time</label>
        <select id="eta" className={inputClass} value={filters.max_eta_minutes} onChange={set('max_eta_minutes')}>
          <option value="">Any delivery time</option>
          {[30, 40, 50].map((m) => (
            <option key={m} value={m}>Within {m} min</option>
          ))}
        </select>
        <label className="sr-only" htmlFor="spice">Spice</label>
        <select id="spice" className={inputClass} value={filters.spice} onChange={set('spice')}>
          <option value="">Any spice</option>
          <option value="mild">Mild</option>
          <option value="medium">Medium</option>
          <option value="spicy">Spicy</option>
        </select>
        <label className="sr-only" htmlFor="sort">Sort by</label>
        <select id="sort" className={inputClass} value={filters.sort} onChange={set('sort')}>
          <option value="rating">Top rated</option>
          <option value="eta">Fastest</option>
          <option value="price">Cheapest</option>
        </select>
      </form>

      {error && <ErrorBanner>{error}</ErrorBanner>}
      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      ) : data && data.restaurants.length === 0 ? (
        <EmptyState title="No restaurants match">Try removing a filter. Dishes that conflict with your diet or allergies are always left out.</EmptyState>
      ) : (
        <div className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-3 ${loading ? 'opacity-60' : ''}`}>
          {data?.restaurants.map((r) => <RestaurantCard key={r.id} restaurant={r} />)}
        </div>
      )}
    </div>
  );
}

export default function Home() {
  return (
    <AuthGuard>
      <Discover />
    </AuthGuard>
  );
}
