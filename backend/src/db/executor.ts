import type { Database } from './client';

/** Either the pool-backed database or a transaction; both expose the same query methods. */
export type Executor = Pick<Database, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;
