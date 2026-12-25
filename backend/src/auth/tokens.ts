import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { config } from '../config';
import type { Database } from '../db/client';
import { apiTokens, users, type User } from '../db/schema';

/** Tokens are 256 random bits, so a plain SHA-256 is enough to store them safely. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function generateToken(): string {
  return `tw_${randomBytes(32).toString('base64url')}`;
}

type DbOrTx = Pick<Database, 'insert' | 'select'>;

export async function issueToken(executor: DbOrTx, userId: string): Promise<string> {
  const token = generateToken();
  await executor.insert(apiTokens).values({
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + config.tokenTtlHours * 3_600_000),
  });
  return token;
}

export async function findUserByToken(db: Database, token: string): Promise<User | null> {
  const rows = await db
    .select({ user: users })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), gt(apiTokens.expiresAt, new Date())))
    .limit(1);
  return rows[0]?.user ?? null;
}

export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return match?.[1] ?? null;
}
