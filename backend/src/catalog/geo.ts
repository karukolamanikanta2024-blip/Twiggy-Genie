import { eq, sql } from 'drizzle-orm';
import type { Executor } from '../db/executor';
import { restaurants, type User } from '../db/schema';
import { AppError } from '../http/errors';
import type { Point } from './eta';

export type DeliveryUser = Pick<User, 'city' | 'address' | 'lat' | 'lng'>;

export interface DeliveryPoint extends Point {
  label: string;
  source: 'saved_address' | 'city_centre';
}

const cityCentres = new Map<string, Point>();

async function cityCentre(db: Executor, city: string): Promise<Point> {
  const cached = cityCentres.get(city);
  if (cached) return cached;
  const [row] = await db
    .select({ lat: sql<number>`avg(${restaurants.lat})`, lng: sql<number>`avg(${restaurants.lng})` })
    .from(restaurants)
    .where(eq(restaurants.city, city));
  if (!row || row.lat === null || row.lng === null) {
    throw new AppError(409, 'NO_SERVICE_AREA', `Twiggy does not deliver in ${city} yet`);
  }
  const centre = { lat: Number(row.lat), lng: Number(row.lng) };
  cityCentres.set(city, centre);
  return centre;
}

/**
 * Where food is delivered: the user's saved coordinates if they have set them,
 * otherwise the centre of their city (average position of its restaurants).
 */
export async function deliveryPointFor(db: Executor, user: DeliveryUser): Promise<DeliveryPoint> {
  if (user.lat !== null && user.lng !== null) {
    return { lat: user.lat, lng: user.lng, label: user.address ?? 'Saved location', source: 'saved_address' };
  }
  const centre = await cityCentre(db, user.city);
  return { ...centre, label: user.address ?? `${user.city} city centre`, source: 'city_centre' };
}
