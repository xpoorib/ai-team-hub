/**
 * Accounts & sessions.
 *
 * - Passwords: scrypt with per-user random salt (node:crypto, no deps).
 * - Session tokens: 256-bit random, stored only as SHA-256 hashes.
 * - Delivered as httpOnly cookies (web) and usable as Bearer tokens (API/Android).
 * - First registered user becomes admin; later registrations can be disabled.
 */
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import type { Store } from '../db/store';
import { newId } from '../util/id';
import { config } from '../config';

const SESSION_TTL_MS = 30 * 24 * 3600_000; // 30 days

export interface SessionUser {
  id: string;
  email: string;
  name?: string;
  role: 'admin' | 'member';
}

export interface AuthResult {
  ok: boolean;
  user?: SessionUser;
  token?: string;
  error?: string;
}

function hashPassword(password: string, salt?: Buffer): Promise<{ hash: string; salt: Buffer }> {
  const s = salt ?? randomBytes(16);
  return new Promise((resolve, reject) => {
    scrypt(password, s, 64, (err, derived) => {
      if (err) reject(err);
      else resolve({ hash: derived.toString('hex'), salt: s });
    });
  });
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  // stored format: <saltHex>:<hashHex>
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const { hash } = await hashPassword(password, Buffer.from(saltHex, 'hex'));
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(hashHex, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

function sha256(v: string): string {
  return createHash('sha256').update(v).digest('hex');
}

export class AuthService {
  constructor(private store: Store) {}

  /** How many users exist — zero means open registration (first user = admin). */
  async userCount(): Promise<number> {
    const r = await this.store.get<{ n: number | null }>(`SELECT COUNT(*) AS n FROM users`);
    return Number(r?.n ?? 0);
  }

  async register(email: string, password: string, name?: string): Promise<AuthResult> {
    const clean = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { ok: false, error: 'Invalid email address' };
    if (password.length < 8) return { ok: false, error: 'Password must be at least 8 characters' };
    const count = await this.userCount();
    const existing = await this.store.get(`SELECT id FROM users WHERE email = ?`, [clean]);
    if (existing) return { ok: false, error: 'An account with this email already exists' };
    const { hash, salt } = await hashPassword(password);
    const id = newId('user');
    const now = Date.now();
    await this.store.run(
      `INSERT INTO users (id, email, name, password_hash, role, created_at, updated_at) VALUES (?,?,?,?,?,?,?)`,
      [id, clean, name ?? null, `${salt.toString('hex')}:${hash}`, count === 0 ? 'admin' : 'member', now, now]
    );
    await this.store.audit({ actor: id, action: 'auth.register', target: clean });
    return this.login(clean, password);
  }

  async login(email: string, password: string, userAgent?: string): Promise<AuthResult> {
    const clean = email.trim().toLowerCase();
    const row = await this.store.get<{ id: string; email: string; name: string | null; role: string; password_hash: string }>(
      `SELECT id, email, name, role, password_hash FROM users WHERE email = ?`,
      [clean]
    );
    if (!row) return { ok: false, error: 'Invalid email or password' };
    const valid = await verifyPassword(password, row.password_hash);
    if (!valid) {
      await this.store.audit({ actor: row.id, action: 'auth.login_failed', target: clean });
      return { ok: false, error: 'Invalid email or password' };
    }
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    await this.store.run(
      `INSERT INTO sessions (id, user_id, token_hash, user_agent, created_at, expires_at, last_seen_at) VALUES (?,?,?,?,?,?,?)`,
      [newId('sess'), row.id, sha256(token), userAgent ?? null, now, now + SESSION_TTL_MS, now]
    );
    await this.store.audit({ actor: row.id, action: 'auth.login', target: clean });
    return {
      ok: true,
      token,
      user: { id: row.id, email: row.email, name: row.name ?? undefined, role: row.role === 'admin' ? 'admin' : 'member' }
    };
  }

  /** Resolve a bearer/cookie token to a live user; refreshes last_seen_at. */
  async resolve(token: string | undefined): Promise<SessionUser | undefined> {
    if (!token) return undefined;
    const hash = sha256(token);
    const row = await this.store.get<{ user_id: string; expires_at: number }>(
      `SELECT user_id, expires_at FROM sessions WHERE token_hash = ?`,
      [hash]
    );
    if (!row) return undefined;
    if (row.expires_at < Date.now()) {
      await this.store.run(`DELETE FROM sessions WHERE token_hash = ?`, [hash]);
      return undefined;
    }
    const user = await this.store.get<{ id: string; email: string; name: string | null; role: string }>(
      `SELECT id, email, name, role FROM users WHERE id = ?`,
      [row.user_id]
    );
    if (!user) return undefined;
    await this.store.run(`UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?`, [Date.now(), hash]);
    return { id: user.id, email: user.email, name: user.name ?? undefined, role: user.role === 'admin' ? 'admin' : 'member' };
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    await this.store.run(`DELETE FROM sessions WHERE token_hash = ?`, [sha256(token)]);
  }

  async me(token: string | undefined): Promise<SessionUser | undefined> {
    return this.resolve(token);
  }

  /** Simple per-IP fixed-window limiter for sensitive endpoints. */
  private loginAttempts = new Map<string, { count: number; resetAt: number }>();
  checkLoginRate(ip: string, max = 20, windowMs = 60_000): boolean {
    const now = Date.now();
    const entry = this.loginAttempts.get(ip);
    if (!entry || entry.resetAt < now) {
      this.loginAttempts.set(ip, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count++;
    return entry.count <= max;
  }
}

export function extractToken(req: { headers: Record<string, unknown>; query: Record<string, unknown> }): string | undefined {
  const auth = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  if (auth) return auth;
  const cookie = String(req.headers.cookie ?? '');
  const m = cookie.match(/(?:^|;\s*)hub_session=([^;]+)/);
  if (m) return decodeURIComponent(m[1]);
  const q = typeof req.query.token === 'string' ? req.query.token : undefined;
  return q;
}

export const sessionCookie = (token: string): string =>
  `hub_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${config.isSecureCookies ? '; Secure' : ''}`;
