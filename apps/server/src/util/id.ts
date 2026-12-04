import { randomUUID, randomBytes } from 'node:crypto';

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

export function newToken(bytes = 16): string {
  return randomBytes(bytes).toString('hex');
}

export function now(): number {
  return Date.now();
}
