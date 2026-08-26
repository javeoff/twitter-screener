import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

const connectionString =
  process.env.DATABASE_URL ?? 'postgres://screener:screener@localhost:5432/screener';

// Next.js в dev перезагружает модули на каждый запрос — держим один пул на процесс.
const globalForDb = globalThis as unknown as { __sql?: ReturnType<typeof postgres> };

const sql = globalForDb.__sql ?? postgres(connectionString, { max: 10 });
if (process.env.NODE_ENV !== 'production') globalForDb.__sql = sql;

export const db = drizzle(sql, { schema });
export { schema, sql };
