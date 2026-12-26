import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { config } from '../config';
import * as schema from './schema';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
// A sleeping database closes idle connections; without a listener that would crash the server.
pool.on('error', (error) => console.error('Idle database connection closed', error.message));
export const db = drizzle(pool, { schema });
export type Database = typeof db;
