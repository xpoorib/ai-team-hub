import { Pool } from 'pg';
import { toPgPlaceholders, type SqlDb } from './types';

export function createPgDb(url: string): SqlDb {
  const pool = new Pool({ connectionString: url, max: 10 });
  return {
    driver: 'postgres',
    async all<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(toPgPlaceholders(sql), params);
      return res.rows as unknown as T[];
    },
    async get<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(toPgPlaceholders(sql), params);
      return (res.rows[0] ?? undefined) as unknown as T | undefined;
    },
    async run(sql: string, params: unknown[] = []) {
      await pool.query(toPgPlaceholders(sql), params);
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async close() {
      await pool.end();
    }
  };
}
