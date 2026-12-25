import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { currentUser, requireAuth } from '../auth/middleware';
import { db } from '../db/client';
import { users } from '../db/schema';
import { AppError, parseInput, wrap } from '../http/errors';
import { uuid } from '../http/params';
import { addressSchema, createAddress, deleteAddress, listAddresses, useAddress } from './addresses';
import { profileUpdateSchema } from './profile';
import { toPublicUser } from './publicUser';

export const meRouter = Router();

meRouter.use(requireAuth);

meRouter.get('/', (_req, res) => {
  res.json({ user: toPublicUser(currentUser(res)) });
});

meRouter.patch(
  '/',
  wrap(async (req, res) => {
    const changes = parseInput(profileUpdateSchema, req.body);
    const [updated] = await db
      .update(users)
      .set({ ...changes, updatedAt: new Date() })
      .where(eq(users.id, currentUser(res).id))
      .returning();
    res.json({ user: toPublicUser(updated ?? currentUser(res)) });
  }),
);

meRouter.get(
  '/addresses',
  wrap(async (_req, res) => {
    res.json({ addresses: await listAddresses(currentUser(res).id) });
  }),
);

meRouter.post(
  '/addresses',
  wrap(async (req, res) => {
    const input = parseInput(addressSchema, req.body);
    res.status(201).json({ address: await createAddress(currentUser(res).id, input) });
  }),
);

/** Makes a saved address the one new orders are delivered to. */
meRouter.put(
  '/addresses/:id/default',
  wrap(async (req, res) => {
    const user = await useAddress(currentUser(res).id, parseInput(uuid, req.params.id));
    if (!user) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'No such address');
    res.json({ user: toPublicUser(user) });
  }),
);

meRouter.delete(
  '/addresses/:id',
  wrap(async (req, res) => {
    const removed = await deleteAddress(currentUser(res).id, parseInput(uuid, req.params.id));
    if (!removed) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'No such address');
    res.status(204).end();
  }),
);
