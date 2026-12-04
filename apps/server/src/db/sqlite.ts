import { createRequire } from 'node:module';
import type { SqlDb } from './types';

// node:sqlite is a recent builtin; load it at runtime so every bundler/test
// runner (vitest, tsx, tsc) resolves it natively.
const req = createRequire(__filename);
const { DatabaseSync } = req('node:sqlite') as typeof import('node:sqlite');

/** Strip the leading PRAGMA / ensure the path exists. */
function resolveFile(url: string): string {
  let p = url;
  if (p.startsWith('file:')) p = p.slice(5);
  if (!p || p === ':memory:') return ':memory:';
  return p;
}

export function createSqliteDb(url: string): SqlDb {
  const file = resolveFile(url);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  return {
    driver: 'sqlite',
    async all<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).all(...(params as never[])) as unknown as T[];
    },
    async get<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).get(...(params as never[])) as unknown as T | undefined;
    },
    async run(sql: string, params: unknown[] = []) {
      db.prepare(sql).run(...(params as never[]));
    },
    async exec(sql: string) {
      db.exec(sql);
    },
    async close() {
      db.close();
    }
  };
}
