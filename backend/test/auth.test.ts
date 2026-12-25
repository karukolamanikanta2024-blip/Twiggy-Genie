import { eq } from 'drizzle-orm';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { hashToken } from '../src/auth/tokens';
import { db } from '../src/db/client';
import { apiTokens, users } from '../src/db/schema';

const app = createApp();
const uniqueEmail = () => `user-${Math.random().toString(36).slice(2)}@example.com`;
const validSignup = (overrides: Record<string, unknown> = {}) => ({
  email: uniqueEmail(),
  password: 'correct-horse',
  name: 'Asha',
  diet: 'veg',
  allergens: ['peanuts'],
  city: 'Bengaluru',
  budget: 400,
  ...overrides,
});

describe('registration and login', () => {
  it('registers a user, hashes the password and returns a working token', async () => {
    const body = validSignup();
    const res = await request(app).post('/api/auth/register').send(body);
    expect(res.status).toBe(201);
    expect(res.body.token).toMatch(/^tw_/);
    expect(res.body.user).toMatchObject({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 400 });
    expect(res.body.user.passwordHash).toBeUndefined();

    const [row] = await db.select().from(users).where(eq(users.email, body.email));
    expect(row?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(JSON.stringify(row)).not.toContain(body.password);

    const me = await request(app).get('/api/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(body.email);
  });

  it('stores only a hash of each token', async () => {
    const res = await request(app).post('/api/auth/register').send(validSignup());
    const plain = await db.select().from(apiTokens).where(eq(apiTokens.tokenHash, res.body.token));
    const hashed = await db.select().from(apiTokens).where(eq(apiTokens.tokenHash, hashToken(res.body.token)));
    expect(plain).toHaveLength(0);
    expect(hashed).toHaveLength(1);
  });

  it('rejects a duplicate email with 409', async () => {
    const body = validSignup();
    await request(app).post('/api/auth/register').send(body);
    const again = await request(app).post('/api/auth/register').send({ ...body, email: body.email.toUpperCase() });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('EMAIL_TAKEN');
  });

  it.each([
    ['short password', { password: 'short' }],
    ['bad email', { email: 'not-an-email' }],
    ['unknown diet', { diet: 'carnivore' }],
    ['unknown city', { city: 'Atlantis' }],
    ['zero budget', { budget: 0 }],
    ['allergens not a list', { allergens: 'peanuts' }],
  ])('rejects %s with 400', async (_label, override) => {
    const res = await request(app).post('/api/auth/register').send(validSignup(override));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('logs in with the right password and rejects the wrong one', async () => {
    const body = validSignup();
    await request(app).post('/api/auth/register').send(body);

    const ok = await request(app).post('/api/auth/login').send({ email: body.email, password: body.password });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toMatch(/^tw_/);

    const wrong = await request(app).post('/api/auth/login').send({ email: body.email, password: 'wrong-password' });
    const unknown = await request(app).post('/api/auth/login').send({ email: uniqueEmail(), password: 'whatever1' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });
});

describe('authentication', () => {
  it('requires a bearer token', async () => {
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe('Bearer');
  });

  it('rejects an unknown token and a malformed header', async () => {
    expect((await request(app).get('/api/me').set('Authorization', 'Bearer tw_nope')).status).toBe(401);
    expect((await request(app).get('/api/me').set('Authorization', 'Basic abc')).status).toBe(401);
  });

  it('rejects an expired token', async () => {
    const res = await request(app).post('/api/auth/register').send(validSignup());
    await db
      .update(apiTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(apiTokens.tokenHash, hashToken(res.body.token)));
    const me = await request(app).get('/api/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.status).toBe(401);
  });

  it('keeps users apart: each token only ever sees its own profile', async () => {
    const a = await request(app).post('/api/eval/token').send({ diet: 'veg', allergens: ['peanut'], city: 'Pune', budget: 300 });
    const b = await request(app).post('/api/eval/token').send({ diet: 'nonveg', allergens: [], city: 'Delhi', budget: 900 });
    const meA = await request(app).get('/api/me').set('Authorization', `Bearer ${a.body.token}`);
    const meB = await request(app).get('/api/me').set('Authorization', `Bearer ${b.body.token}`);
    expect(meA.body.user).toMatchObject({ diet: 'veg', city: 'Pune' });
    expect(meB.body.user).toMatchObject({ diet: 'nonveg', city: 'Delhi' });
    expect(meA.body.user.id).not.toBe(meB.body.user.id);
  });
});

describe('profile management', () => {
  it('updates diet, allergens, budget and address', async () => {
    const reg = await request(app).post('/api/auth/register').send(validSignup());
    const res = await request(app)
      .patch('/api/me')
      .set('Authorization', `Bearer ${reg.body.token}`)
      .send({ diet: 'jain', allergens: ['Soy', 'milk'], budget: 750, address: '12 MG Road', lat: 12.97, lng: 77.59 });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      diet: 'jain',
      allergens: ['dairy', 'soy'],
      budget: 750,
      address: '12 MG Road',
      lat: 12.97,
      lng: 77.59,
    });
  });

  it('rejects invalid or empty updates and ignores fields it does not own', async () => {
    const reg = await request(app).post('/api/auth/register').send(validSignup());
    const auth = { Authorization: `Bearer ${reg.body.token}` };
    expect((await request(app).patch('/api/me').set(auth).send({ diet: 'pizza' })).status).toBe(400);
    expect((await request(app).patch('/api/me').set(auth).send({})).status).toBe(400);

    const res = await request(app).patch('/api/me').set(auth).send({ budget: 600, isEval: true, id: 'x' });
    expect(res.status).toBe(200);
    const [row] = await db.select().from(users).where(eq(users.id, res.body.user.id));
    expect(row?.isEval).toBe(false);
  });
});

describe('POST /api/eval/token', () => {
  const profile = { diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 500 };

  it('returns exactly { token } and saves the profile on a new user', async () => {
    const res = await request(app).post('/api/eval/token').send(profile);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(['token']);

    const me = await request(app).get('/api/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.body.user).toMatchObject({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
    const [row] = await db.select().from(users).where(eq(users.id, me.body.user.id));
    expect(row?.isEval).toBe(true);
    expect(row?.passwordHash).toBeNull();
  });

  it('creates a fresh user and a different token on every call', async () => {
    const first = await request(app).post('/api/eval/token').send(profile);
    const second = await request(app).post('/api/eval/token').send(profile);
    expect(first.body.token).not.toBe(second.body.token);
    const idOf = async (token: string) =>
      (await request(app).get('/api/me').set('Authorization', `Bearer ${token}`)).body.user.id;
    expect(await idOf(first.body.token)).not.toBe(await idOf(second.body.token));
  });

  it('accepts all four diets and common spellings', async () => {
    for (const [input, stored] of [
      ['veg', 'veg'],
      ['vegetarian', 'veg'],
      ['jain', 'jain'],
      ['eggetarian', 'eggetarian'],
      ['nonveg', 'nonveg'],
      ['non-veg', 'nonveg'],
    ] as const) {
      const res = await request(app).post('/api/eval/token').send({ ...profile, diet: input });
      const me = await request(app).get('/api/me').set('Authorization', `Bearer ${res.body.token}`);
      expect(me.body.user.diet, input).toBe(stored);
    }
  });

  it('accepts alternate city names and defaults the budget', async () => {
    const res = await request(app).post('/api/eval/token').send({ diet: 'veg', city: 'bangalore' });
    expect(res.status).toBe(200);
    const me = await request(app).get('/api/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.body.user).toMatchObject({ city: 'Bengaluru', budget: 500, allergens: [] });
  });

  it.each([
    ['unknown diet', { ...profile, diet: 'pizza' }],
    ['missing diet', { allergens: [], city: 'Pune', budget: 100 }],
    ['missing city', { diet: 'veg', allergens: [], budget: 100 }],
    ['unknown city', { ...profile, city: 'Gotham' }],
    ['negative budget', { ...profile, budget: -5 }],
    ['text budget', { ...profile, budget: '500' }],
    ['allergens as string', { ...profile, allergens: 'peanuts' }],
    ['empty allergen name', { ...profile, allergens: [''] }],
  ])('rejects %s with 400', async (_label, body) => {
    const res = await request(app).post('/api/eval/token').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app).post('/api/eval/token').set('Content-Type', 'application/json').send('{ nope');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('does not require signup or login first', async () => {
    const res = await request(app).post('/api/eval/token').send(profile);
    expect(res.status).toBe(200);
  });
});
