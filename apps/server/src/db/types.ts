/**
 * Minimal dialect-agnostic SQL layer. Two drivers implement it:
 *  - SqliteDriver: Node's built-in `node:sqlite` (zero native dependencies).
 *  - PgDriver: `pg` for PostgreSQL (used in docker-compose / production).
 *
 * Queries are written with `?` placeholders and translated for Postgres.
 */
export type Row = Record<string, unknown>;

export interface SqlDb {
  readonly driver: 'sqlite' | 'postgres';
  all<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Row>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<void>;
  /** Executes statements that cannot be parameterised (DDL). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

export function toPgPlaceholders(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}
