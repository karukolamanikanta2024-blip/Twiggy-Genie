import type { RequestHandler, Response } from 'express';
import { db } from '../db/client';
import type { User } from '../db/schema';
import { AppError, wrap } from '../http/errors';
import { bearerToken, findUserByToken } from './tokens';

/** Resolves the bearer token to a user, or answers 401. */
export const requireAuth: RequestHandler = wrap(async (req, res, next) => {
  const token = bearerToken(req.header('authorization'));
  const user = token ? await findUserByToken(db, token) : null;
  if (!user) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    throw new AppError(401, 'UNAUTHORIZED', 'A valid bearer token is required');
  }
  res.locals.user = user;
  next();
});

export function currentUser(res: Response): User {
  return res.locals.user as User;
}
