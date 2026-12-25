import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/client';
import { users } from '../db/schema';
import { AppError, isUniqueViolation, parseInput, wrap } from '../http/errors';
import { profileSchema } from '../profile/profile';
import { toPublicUser } from '../profile/publicUser';
import { hashPassword, verifyPassword } from './passwords';
import { issueToken } from './tokens';

const email = z.string().trim().toLowerCase().email().max(254);

// bcrypt only reads the first 72 bytes of a password.
const password = z
  .string()
  .min(8, 'password must be at least 8 characters')
  .refine((value) => Buffer.byteLength(value) <= 72, 'password must be at most 72 bytes');

const registerSchema = profileSchema.extend({
  email,
  password,
  name: z.string().trim().min(1).max(100).optional(),
});

const loginSchema = z.object({ email, password: z.string().min(1).max(72) });

export const authRouter = Router();

authRouter.post(
  '/register',
  wrap(async (req, res) => {
    const input = parseInput(registerSchema, req.body);
    const passwordHash = await hashPassword(input.password);
    try {
      const result = await db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({
            email: input.email,
            passwordHash,
            name: input.name,
            diet: input.diet,
            allergens: input.allergens,
            city: input.city,
            budget: input.budget,
            address: input.address,
            lat: input.lat,
            lng: input.lng,
          })
          .returning();
        if (!user) throw new Error('Insert returned no row');
        return { user, token: await issueToken(tx, user.id) };
      });
      res.status(201).json({ token: result.token, user: toPublicUser(result.user) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
      }
      throw error;
    }
  }),
);

authRouter.post(
  '/login',
  wrap(async (req, res) => {
    const input = parseInput(loginSchema, req.body);
    const [user] = await db.select().from(users).where(eq(users.email, input.email)).limit(1);
    const valid = await verifyPassword(input.password, user?.passwordHash ?? null);
    if (!user || !valid) throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password');
    res.json({ token: await issueToken(db, user.id), user: toPublicUser(user) });
  }),
);
