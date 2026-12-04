import { config } from '../config';
import { createLogger } from '../util/log';
import type { SqlDb } from './types';
import { createSqliteDb } from './sqlite';
import { createPgDb } from './pg';
import { migrate } from './migrations';

const log = createLogger('db');

export async function openDb(url = config.databaseUrl): Promise<SqlDb> {
  let db: SqlDb;
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    db = createPgDb(url);
    log.info(`connected to PostgreSQL`);
  } else {
    db = createSqliteDb(url);
    log.info(`opened SQLite database (${url})`);
  }
  await migrate(db, (m) => log.info(m));
  return db;
}
