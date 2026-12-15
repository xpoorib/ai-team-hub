import path from 'node:path';
import fs from 'node:fs';

function bool(v: string | undefined, dflt = false): boolean {
  if (v === undefined || v === '') return dflt;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

function int(v: string | undefined, dflt: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

const ROOT = path.resolve(__dirname, '..', '..', '..');

export interface HubConfig {
  root: string;
  port: number;
  /** Origin of the Next.js web app that the gateway proxies to (e.g. http://127.0.0.1:3100). */
  nextOrigin?: string;
  databaseUrl: string;
  dataDir: string;
  appSecret: string;
  hubToken?: string;
  redisUrl?: string;
  mockDelayMs: number;
  searchProvider: 'none' | 'duckduckgo' | 'tavily' | 'brave';
  tavilyKey?: string;
  braveKey?: string;
  requestTimeoutMs: number;
  maxAttemptsPerTask: number;
  /** Set Secure on session cookies (enable behind HTTPS). */
  isSecureCookies: boolean;
  /** Allow new registrations after the first (admin) user. */
  allowRegistration: boolean;
}

function loadConfig(): HubConfig {
  const dataDir = path.resolve(ROOT, process.env.DATA_DIR || 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const defaultSqlite = 'file:' + path.join(dataDir, 'hub.db');
  const databaseUrl = process.env.DATABASE_URL || defaultSqlite;
  let appSecret = process.env.APP_SECRET || '';
  if (!appSecret) {
    appSecret = 'insecure-dev-secret-change-me';
  }
  const searchProvider = (process.env.SEARCH_PROVIDER as HubConfig['searchProvider']) || 'none';
  return {
    root: ROOT,
    port: int(process.env.PORT, 3000),
    nextOrigin: process.env.NEXT_ORIGIN || undefined,
    databaseUrl,
    dataDir,
    appSecret,
    hubToken: process.env.HUB_TOKEN || undefined,
    redisUrl: process.env.REDIS_URL || undefined,
    mockDelayMs: int(process.env.MOCK_DELAY_MS, 14),
    searchProvider: ['none', 'duckduckgo', 'tavily', 'brave'].includes(searchProvider) ? searchProvider : 'none',
    tavilyKey: process.env.TAVILY_API_KEY,
    braveKey: process.env.BRAVE_API_KEY,
    requestTimeoutMs: int(process.env.REQUEST_TIMEOUT_MS, 120_000),
    maxAttemptsPerTask: int(process.env.MAX_ATTEMPTS_PER_TASK, 3),
    isSecureCookies: bool(process.env.SECURE_COOKIES),
    allowRegistration: process.env.ALLOW_REGISTRATION === undefined || bool(process.env.ALLOW_REGISTRATION, true)
  };
}

export const config = loadConfig();
export const isProd = process.env.NODE_ENV === 'production';
export const isTest = process.env.NODE_ENV === 'test' || bool(process.env.VITEST);
