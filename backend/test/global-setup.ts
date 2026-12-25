const DEFAULT_TEST_DB = 'postgresql://twiggy:twiggy@127.0.0.1:5432/twiggy_test';

/** Rebuilds the test database from migrations and loads the real dataset. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DB;
  const database = new URL(url).pathname.replace(/^\//, '');
  // This setup DROPS the public schema. Refuse to touch anything that is not obviously a test database.
  if (!/test/i.test(database)) {
    throw new Error(`Refusing to wipe "${database}": the test database name must contain "test" (set TEST_DATABASE_URL).`);
  }

  process.env.DATABASE_URL = url;
  process.env.BCRYPT_COST = '4';
  process.env.SIM_SECONDS_PER_MINUTE = '60';
  process.env.GEMINI_API_KEY = '';
  process.env.GOOGLE_API_KEY = '';

  const { fileURLToPath } = await import('node:url');
  const { db, pool } = await import('../src/db/client');
  const { runMigrations } = await import('../src/db/migrate');
  const { seedDatabase } = await import('../src/db/seed');
  const { sql } = await import('drizzle-orm');

  await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
  await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
  await db.execute(sql`CREATE SCHEMA public`);
  await runMigrations();
  await seedDatabase(db, fileURLToPath(new URL('../data', import.meta.url)));
  await pool.end();
}
