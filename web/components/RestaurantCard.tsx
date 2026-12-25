import { Clock, MapPin, Star } from 'lucide-react';
import Link from 'next/link';
import { rupees } from '@/lib/format';
import type { Restaurant } from '@/lib/types';
import { Badge, Card, VegMark } from './ui';

export function RestaurantCard({ restaurant: r }: { restaurant: Restaurant }) {
  return (
    <Link href={`/restaurants/${r.id}`} className="block focus-visible:rounded-xl">
      <Card className="h-full p-4 transition-shadow hover:shadow-md">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold leading-tight">{r.name}</h3>
            <p className="text-sm text-muted">
              {r.cuisine} · {'₹'.repeat(r.price_band)}
            </p>
          </div>
          <Badge tone={r.is_open ? 'good' : 'bad'}>{r.is_open ? 'Open' : 'Closed'}</Badge>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-600">
          <span className="flex items-center gap-1">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden /> {r.rating.toFixed(1)}
          </span>
          {r.eta_minutes !== undefined && (
            <span className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" aria-hidden /> {r.eta_minutes} min
            </span>
          )}
          <span className="flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5" aria-hidden /> {r.distance_km.toFixed(1)} km
          </span>
        </div>
        {r.description && <p className="mt-2 line-clamp-2 text-sm text-stone-600">{r.description}</p>}
        {r.top_dishes && r.top_dishes.length > 0 && (
          <ul className="mt-3 space-y-1 border-t border-line pt-2 text-sm">
            {r.top_dishes.slice(0, 3).map((d) => (
              <li key={d.id} className="flex items-center gap-2">
                <VegMark type={d.veg_type} />
                <span className="flex-1 truncate">{d.name}</span>
                <span className="text-stone-600">{rupees(d.price)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Link>
  );
}
