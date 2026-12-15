import { createCipheriv, createDecipheriv, scryptSync, randomBytes } from 'node:crypto';

const ALGO = 'aes-256-gcm';

function deriveKey(secret: string): Buffer {
  return scryptSync(secret, 'ai-team-hub.v1', 32);
}

/** Encrypt a secret (API key) for at-rest storage. Format: v1:<iv>:<tag>:<ciphertext> (base64url parts). */
export function encryptSecret(plain: string, appSecret: string): string {
  if (!plain) return '';
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, deriveKey(appSecret), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join(':');
}

export function decryptSecret(encrypted: string, appSecret: string): string {
  if (!encrypted) return '';
  const parts = encrypted.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Malformed encrypted secret');
  const [, iv, tag, ct] = parts;
  const decipher = createDecipheriv(ALGO, deriveKey(appSecret), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
}

/** Mask a secret for display, e.g. `sk-…9f2a`. */
export function maskSecret(plain: string): string {
  if (!plain) return '';
  if (plain.length <= 8) return '••••';
  return `${plain.slice(0, 3)}…${plain.slice(-4)}`;
}

/** Seal a header bundle for at-rest storage (AES-256-GCM JSON envelope). */
export function sealHeaders(headers: Record<string, string>, secret: string): Record<string, string> {
  return { __enc: encryptSecret(JSON.stringify(headers), secret) };
}

/** Decrypt a sealed header bundle; returns {} when unreadable. */
export function unsealHeaders(headers: Record<string, string> | undefined, secret: string): Record<string, string> {
  if (!headers) return {};
  if (typeof headers.__enc === 'string') {
    try {
      return JSON.parse(decryptSecret(headers.__enc, secret)) as Record<string, string>;
    } catch {
      return {};
    }
  }
  return headers; // legacy plaintext
}
