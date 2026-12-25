import { fileURLToPath } from 'node:url';
import { count } from 'drizzle-orm';
import { db, pool } from './client';
import { dishes, restaurants } from './schema';
import { seedDatabase } from './seed';

const dataDir = fileURLToPath(new URL('../../data', import.meta.url));

async function main() {
  const loaded = await seedDatabase(db, dataDir);
  const [r] = await db.select({ n: count() }).from(restaurants);
  const [d] = await db.select({ n: count() }).from(dishes);
  console.log(`Seeded from files: ${loaded.restaurants} restaurants, ${loaded.dishes} dishes`);
  console.log(`In database:       ${r?.n} restaurants, ${d?.n} dishes`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
