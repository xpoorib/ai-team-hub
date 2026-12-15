import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  encryptSecret,
  decryptSecret,
  maskSecret,
  sealHeaders,
  unsealHeaders
} from '../../src/util/crypto';
import { extractToken, sessionCookie } from '../../src/services/auth';

const SECRET = 'test-app-secret-for-security-suite';

describe('AES-256-GCM secret storage', () => {
  it('round-trips a secret', () => {
    const enc = encryptSecret('sk-live-super-secret-123', SECRET);
    expect(enc).not.toContain('sk-live-super-secret-123');
    expect(decryptSecret(enc, SECRET)).toBe('sk-live-super-secret-123');
  });

  it('produces different ciphertext per call (random IV)', () => {
    const a = encryptSecret('same-value', SECRET);
    const b = encryptSecret('same-value', SECRET);
    expect(a).not.toBe(b);
    expect(decryptSecret(a, SECRET)).toBe(decryptSecret(b, SECRET));
  });

  it('fails to decrypt with the wrong key (auth tag check)', () => {
    const enc = encryptSecret('secret-value', SECRET);
    expect(() => decryptSecret(enc, 'wrong-secret')).toThrow();
  });

  it('detects tampering with the ciphertext (GCM tag)', () => {
    const enc = encryptSecret('secret-value', SECRET);
    const parts = enc.split(':');
    // flip a character in the ciphertext section
    const ct = parts[3];
    const flipped = (ct[0] === 'A' ? 'B' : 'A') + ct.slice(1);
    const tampered = [parts[0], parts[1], parts[2], flipped].join(':');
    expect(() => decryptSecret(tampered, SECRET)).toThrow();
  });

  it('detects tampering with the auth tag', () => {
    const enc = encryptSecret('secret-value', SECRET);
    const parts = enc.split(':');
    const tag = parts[2];
    const flipped = (tag[0] === 'A' ? 'B' : 'A') + tag.slice(1);
    const tampered = [parts[0], parts[1], flipped, parts[3]].join(':');
    expect(() => decryptSecret(tampered, SECRET)).toThrow();
  });

  it('rejects malformed envelopes instead of guessing', () => {
    expect(() => decryptSecret('garbage', SECRET)).toThrow();
    expect(() => decryptSecret('v1:not-base64', SECRET)).toThrow();
    expect(() => decryptSecret('', SECRET)).not.toThrow(); // empty = no secret stored
  });
});

describe('header sealing', () => {
  it('seals headers to a single opaque envelope', () => {
    const sealed = sealHeaders({ 'X-Api-Key': 'hdr-secret-value' }, SECRET);
    expect(Object.keys(sealed)).toEqual(['__enc']);
    expect(JSON.stringify(sealed)).not.toContain('hdr-secret-value');
    expect(unsealHeaders(sealed, SECRET)).toEqual({ 'X-Api-Key': 'hdr-secret-value' });
  });

  it('returns {} for unreadable sealed data rather than crashing', () => {
    expect(unsealHeaders({ __enc: 'v1:bad:bad:bad' }, SECRET)).toEqual({});
    expect(unsealHeaders(undefined, SECRET)).toEqual({});
  });
});

describe('secret masking', () => {
  it('never reveals more than first 3 + last 4 chars', () => {
    const m = maskSecret('sk-abcdefghijklmnop1234');
    expect(m).not.toContain('ghijklmn');
    expect(m.startsWith('sk-')).toBe(true);
    expect(m.endsWith('1234')).toBe(true);
  });

  it('fully masks short secrets', () => {
    expect(maskSecret('abc')).toBe('••••');
    expect(maskSecret('')).toBe('');
  });
});

describe('extractToken precedence', () => {
  const req = (headers: Record<string, string>, query: Record<string, string> = {}) =>
    extractToken({ headers, query });

  it('prefers Authorization bearer over cookie and query', () => {
    expect(
      req({ authorization: 'Bearer aaa', cookie: 'hub_session=bbb' }, { token: 'ccc' })
    ).toBe('aaa');
  });

  it('falls back to the httpOnly session cookie', () => {
    expect(req({ cookie: 'other=1; hub_session=bbb; x=2' })).toBe('bbb');
  });

  it('falls back to ?token= query (WS clients)', () => {
    expect(req({}, { token: 'ccc' })).toBe('ccc');
  });

  it('returns undefined when nothing is present', () => {
    expect(req({})).toBeUndefined();
  });
});

describe('session cookie flags', () => {
  it('is HttpOnly (never readable from JS)', () => {
    expect(sessionCookie('tok')).toContain('HttpOnly');
  });

  it('has a bounded lifetime and sane path', () => {
    const c = sessionCookie('tok');
    expect(c).toContain('Path=/');
    expect(c).toContain('Max-Age=');
    const maxAge = Number(/Max-Age=(\d+)/.exec(c)?.[1]);
    expect(maxAge).toBeGreaterThan(0);
    expect(maxAge).toBeLessThanOrEqual(60 * 60 * 24 * 31); // never beyond ~31 days
  });

  it('is SameSite to limit CSRF', () => {
    expect(sessionCookie('tok')).toContain('SameSite=Lax');
  });
});

describe('frontend static security scan', () => {
  const webSrc = path.resolve(__dirname, '../../../web/src');

  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) out.push(...walk(p));
      else if (/\.(ts|tsx|js|jsx)$/.test(name)) out.push(p);
    }
    return out;
  }

  const files = walk(webSrc);

  it('scans a meaningful number of files', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('never writes tokens or API keys to localStorage/sessionStorage', () => {
    const offenders: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      const storageWrites = [...src.matchAll(/localStorage\.setItem\s*\(\s*['"`]([^'"`]+)/g)].map((m) => m[1]);
      for (const key of storageWrites) {
        if (/token|secret|apikey|api_key|password|session|credential|auth/i.test(key)) {
          offenders.push(`${f}: localStorage.setItem('${key}')`);
        }
      }
      if (/sessionStorage\.setItem/.test(src)) offenders.push(`${f}: sessionStorage.setItem`);
    }
    expect(offenders).toEqual([]);
  });

  it('never embeds hardcoded provider keys', () => {
    const keyPattern = /sk-[a-zA-Z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|ghp_[a-zA-Z0-9]{30,}/;
    const offenders = files.filter((f) => keyPattern.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('sends credentials on API requests (cookie auth) and redirects on 401', () => {
    const apiSrc = readFileSync(path.join(webSrc, 'lib/api.ts'), 'utf8');
    expect(apiSrc).toContain("credentials: 'include'");
    expect(apiSrc).toContain('/login?next=');
  });
});
