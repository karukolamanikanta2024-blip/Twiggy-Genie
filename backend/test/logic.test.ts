import { describe, expect, it } from 'vitest';
import { AVERAGE_SPEED_KMPH, etaMinutes, haversineKm, travelMinutes } from '../src/catalog/eta';
import {
  PROGRESSION,
  TRANSITIONS,
  canCancel,
  canTransition,
  isTerminal,
  stageStartMinutes,
  statusAt,
} from '../src/orders/lifecycle';
import { HIGH_VALUE_THRESHOLD, priceCart } from '../src/orders/pricing';
import { hashSnapshot } from '../src/orders/confirmation';

describe('pricing', () => {
  it('adds delivery, platform fee and 5% tax to the subtotal', () => {
    const pricing = priceCart(
      [
        { unitPrice: 200, quantity: 2 },
        { unitPrice: 150, quantity: 1 },
      ],
      5,
    );
    expect(pricing).toEqual({ subtotal: 550, deliveryFee: 45, platformFee: 5, tax: 28, total: 628 });
  });

  it('always includes every fee in the total', () => {
    for (const km of [0, 0.4, 3.3, 12, 49]) {
      const p = priceCart([{ unitPrice: 99, quantity: 3 }], km);
      expect(p.total).toBe(p.subtotal + p.deliveryFee + p.platformFee + p.tax);
      expect(p.total).toBeGreaterThan(p.subtotal);
    }
  });

  it('puts the high-value line at 2000 rupees', () => {
    expect(HIGH_VALUE_THRESHOLD).toBe(2000);
  });
});

describe('delivery ETA', () => {
  it('turns distance into travel time at the documented speed', () => {
    expect(AVERAGE_SPEED_KMPH).toBe(20);
    expect(travelMinutes(0)).toBe(0);
    expect(travelMinutes(5)).toBe(15);
    expect(travelMinutes(5.1)).toBe(16);
  });

  it('is preparation time plus travel time', () => {
    expect(etaMinutes(20, 5)).toBe(35);
    expect(etaMinutes(20, 10)).toBeGreaterThan(etaMinutes(20, 5));
    expect(etaMinutes(30, 5)).toBeGreaterThan(etaMinutes(20, 5));
  });

  it('measures real distances', () => {
    const bengaluru = { lat: 12.9716, lng: 77.5946 };
    const chennai = { lat: 13.0827, lng: 80.2707 };
    expect(haversineKm(bengaluru, chennai)).toBeGreaterThan(280);
    expect(haversineKm(bengaluru, chennai)).toBeLessThan(300);
    expect(haversineKm(bengaluru, bengaluru)).toBe(0);
  });
});

describe('order lifecycle', () => {
  it('only allows the documented transitions', () => {
    expect(canTransition('PLACED', 'ACCEPTED')).toBe(true);
    expect(canTransition('ACCEPTED', 'PREPARING')).toBe(true);
    expect(canTransition('PREPARING', 'OUT_FOR_DELIVERY')).toBe(true);
    expect(canTransition('OUT_FOR_DELIVERY', 'DELIVERED')).toBe(true);
    expect(canTransition('PLACED', 'PREPARING')).toBe(false);
    expect(canTransition('PLACED', 'DELIVERED')).toBe(false);
    expect(canTransition('PREPARING', 'ACCEPTED')).toBe(false);
    expect(canTransition('DELIVERED', 'PLACED')).toBe(false);
    expect(canTransition('PREPARING', 'CANCELLED')).toBe(false);
  });

  it('treats delivered and cancelled orders as final', () => {
    expect(isTerminal('DELIVERED')).toBe(true);
    expect(isTerminal('CANCELLED')).toBe(true);
    expect(isTerminal('PLACED')).toBe(false);
    expect(TRANSITIONS.DELIVERED).toEqual([]);
    expect(TRANSITIONS.CANCELLED).toEqual([]);
  });

  it('allows cancelling only before preparation starts', () => {
    expect(canCancel('PLACED')).toBe(true);
    expect(canCancel('ACCEPTED')).toBe(true);
    for (const status of ['PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'] as const) {
      expect(canCancel(status)).toBe(false);
    }
  });

  it('schedules stages in strictly increasing order and delivers at the ETA', () => {
    expect(stageStartMinutes(20, 35)).toEqual({
      PLACED: 0,
      ACCEPTED: 1,
      PREPARING: 2,
      OUT_FOR_DELIVERY: 22,
      DELIVERED: 35,
    });
    for (const [prep, eta] of [[0, 1], [5, 5], [40, 41], [15, 90]] as const) {
      const starts = stageStartMinutes(prep, eta);
      const times = PROGRESSION.map((status) => starts[status]);
      expect([...times].sort((a, b) => a - b)).toEqual(times);
      expect(new Set(times).size).toBe(times.length);
    }
  });

  it('derives the status from elapsed time and never moves backwards', () => {
    const placedAt = new Date('2026-01-01T10:00:00Z');
    const order = { placedAt, prepMinutes: 20, etaMinutes: 35 };
    const at = (minutes: number) => statusAt(order, new Date(placedAt.getTime() + minutes * 60_000), 60);
    expect(at(0)).toBe('PLACED');
    expect(at(0.9)).toBe('PLACED');
    expect(at(1)).toBe('ACCEPTED');
    expect(at(2)).toBe('PREPARING');
    expect(at(21.9)).toBe('PREPARING');
    expect(at(22)).toBe('OUT_FOR_DELIVERY');
    expect(at(35)).toBe('DELIVERED');
    expect(at(500)).toBe('DELIVERED');

    let last = 0;
    for (let minutes = 0; minutes <= 60; minutes += 0.25) {
      const index = PROGRESSION.indexOf(at(minutes));
      expect(index).toBeGreaterThanOrEqual(last);
      last = index;
    }
  });
});

describe('confirmation fingerprint', () => {
  const base = {
    restaurantId: 'R001',
    restaurantName: 'Chaat Hub 1',
    items: [
      { dishId: 'D0002', name: 'B', quantity: 1, unitPrice: 100 },
      { dishId: 'D0001', name: 'A', quantity: 2, unitPrice: 120 },
    ],
    subtotal: 340,
    deliveryFee: 40,
    platformFee: 5,
    tax: 17,
    total: 402,
    etaMinutes: 30,
  };

  it('ignores item order and display names but nothing the user approved', () => {
    const reordered = { ...base, restaurantName: 'Renamed', items: [...base.items].reverse() };
    expect(hashSnapshot(reordered)).toBe(hashSnapshot(base));
  });

  it('changes when quantity, price, a fee, the total or the restaurant changes', () => {
    const original = hashSnapshot(base);
    const first = base.items[0]!;
    expect(hashSnapshot({ ...base, items: [{ ...first, quantity: 2 }, base.items[1]!] })).not.toBe(original);
    expect(hashSnapshot({ ...base, items: [{ ...first, unitPrice: 99 }, base.items[1]!] })).not.toBe(original);
    expect(hashSnapshot({ ...base, deliveryFee: 41 })).not.toBe(original);
    expect(hashSnapshot({ ...base, total: 403 })).not.toBe(original);
    expect(hashSnapshot({ ...base, restaurantId: 'R002' })).not.toBe(original);
  });
});
