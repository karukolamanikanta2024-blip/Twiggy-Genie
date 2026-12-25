import type { User } from '../db/schema';

/** What the API returns about a user. Never includes the password hash. */
export function toPublicUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    diet: user.diet,
    allergens: user.allergens,
    city: user.city,
    budget: user.budget,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    createdAt: user.createdAt,
  };
}
