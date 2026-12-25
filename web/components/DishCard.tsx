'use client';

import { Clock, Minus, Plus, Star } from 'lucide-react';
import { useCart } from '@/lib/cart';
import { rupees } from '@/lib/format';
import type { Dish } from '@/lib/types';
import { AllergenChips, Badge, Button, Card, Spice, VegMark } from './ui';

export function DishCard({ dish }: { dish: Dish }) {
  const { cart, setItem, busy, error, dismissError } = useCart();
  const inCart = cart?.items.find((i) => i.dish_id === dish.id)?.quantity ?? 0;
  const suitable = dish.suitable !== false;
  const orderable = dish.available && suitable;
  const clash = error?.code === 'DIFFERENT_RESTAURANT' && cart?.restaurant?.id !== dish.restaurant_id;

  return (
    <Card className={`flex flex-col gap-2 p-4 ${orderable ? '' : 'opacity-70'}`}>
      <div className="flex items-start gap-2">
        <span className="mt-1">
          <VegMark type={dish.veg_type} />
        </span>
        <div className="flex-1">
          <h3 className="font-medium leading-tight">{dish.name}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
            <Spice level={dish.spice_level} />
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3" aria-hidden /> {dish.eta_minutes} min
            </span>
            <span className="flex items-center gap-1">
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden /> {dish.rating.toFixed(1)}
            </span>
            {dish.jain_friendly && <Badge tone="good">Jain-friendly</Badge>}
          </div>
        </div>
        <span className="font-semibold">{rupees(dish.price)}</span>
      </div>
      <AllergenChips allergens={dish.allergens} />
      {!suitable && <p className="text-xs text-red-700">Not for you: {dish.unsuitable_reasons?.join('; ')}</p>}
      {suitable && !dish.available && <p className="text-xs text-muted">Not available right now</p>}
      {orderable && (
        <div className="mt-auto flex items-center justify-between pt-1">
          {inCart === 0 ? (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void setItem(dish.id, 1, { mode: 'add' })}>
              <Plus className="h-3.5 w-3.5" aria-hidden /> Add
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" aria-label={`Remove one ${dish.name}`} disabled={busy} onClick={() => void setItem(dish.id, inCart - 1)}>
                <Minus className="h-3.5 w-3.5" aria-hidden />
              </Button>
              <span className="w-5 text-center text-sm font-medium" aria-label={`${inCart} in cart`}>
                {inCart}
              </span>
              <Button size="sm" variant="secondary" aria-label={`Add one more ${dish.name}`} disabled={busy || inCart >= 20} onClick={() => void setItem(dish.id, inCart + 1)}>
                <Plus className="h-3.5 w-3.5" aria-hidden />
              </Button>
            </div>
          )}
          {clash && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                dismissError();
                void setItem(dish.id, 1, { mode: 'add', replaceCart: true });
              }}
            >
              Start a new cart
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
