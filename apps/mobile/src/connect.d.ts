/** Type declarations for the plain-JS module loaded by index.html. */

export function normalizeServerUrl(raw: unknown): string | null;
export function healthUrl(origin: string): string;
export function checkHealth(
  origin: string,
  fetchImpl?: typeof fetch,
  timeoutMs?: number
): Promise<{ ok: true; version?: string } | { ok: false; error: string }>;
export const SERVER_KEY: string;
export function loadServerUrl(): Promise<string | null>;
export function saveServerUrl(origin: string): Promise<void>;
export function clearServerUrl(): Promise<void>;
