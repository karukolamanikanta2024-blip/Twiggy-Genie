import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { db } from '../db/client';
import { users } from '../db/schema';
import { issueToken } from '../auth/tokens';
import { parseInput, wrap } from '../http/errors';
import { profileSchema } from '../profile/profile';

export const evalRouter = Router();

/**
 * Automated-test entry point: every call creates a brand-new user with the
 * given profile and returns a bearer token that works on /mcp and /api.
 */
evalRouter.post(
  '/token',
  wrap(async (req, res) => {
    const profile = parseInput(profileSchema, req.body);
    const token = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          email: `eval-${randomUUID()}@eval.twiggy.local`,
          isEval: true,
          diet: profile.diet,
          allergens: profile.allergens,
          city: profile.city,
          budget: profile.budget,
          address: profile.address,
          lat: profile.lat,
          lng: profile.lng,
        })
        .returning({ id: users.id });
      if (!user) throw new Error('Insert returned no row');
      return issueToken(tx, user.id);
    });
    res.json({ token });
  }),
);
