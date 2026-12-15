import { describe, expect, it } from 'vitest';
import { normalizeServerUrl, healthUrl, checkHealth } from '../src/connect.js';

describe('normalizeServerUrl', () => {
  it('accepts a plain https origin', () => {
    expect(normalizeServerUrl('https://hub.example.com')).toBe('https://hub.example.com');
  });

  it('accepts http with port (self-hosted LAN hub)', () => {
    expect(normalizeServerUrl('http://192.168.1.20:3000')).toBe('http://192.168.1.20:3000');
  });

  it('adds http:// when the scheme is missing', () => {
    expect(normalizeServerUrl('hub.example.com')).toBe('http://hub.example.com');
  });

  it('trims whitespace and trailing slashes', () => {
    expect(normalizeServerUrl('  https://hub.example.com/  ')).toBe('https://hub.example.com');
    expect(normalizeServerUrl('https://hub.example.com/hub///')).toBe('https://hub.example.com/hub');
  });

  it('rejects non-http(s) schemes — never load other schemes in the shell', () => {
    expect(normalizeServerUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeServerUrl('file:///etc/passwd')).toBeNull();
    expect(normalizeServerUrl('data:text/html,x')).toBeNull();
    expect(normalizeServerUrl('ws://evil.example')).toBeNull();
  });

  it('rejects empty and garbage input', () => {
    expect(normalizeServerUrl('')).toBeNull();
    expect(normalizeServerUrl('   ')).toBeNull();
    expect(normalizeServerUrl(null)).toBeNull();
    expect(normalizeServerUrl(undefined)).toBeNull();
    expect(normalizeServerUrl('http://')).toBeNull();
  });

  it('strips query and hash (only an origin/prefix is valid)', () => {
    expect(normalizeServerUrl('https://hub.example.com/?x=1#y')).toBe('https://hub.example.com');
  });
});

describe('healthUrl', () => {
  it('points at the hub health endpoint', () => {
    expect(healthUrl('https://hub.example.com')).toBe('https://hub.example.com/api/v1/health');
  });
});

describe('checkHealth', () => {
  it('returns ok with a version for a real hub response', async () => {
    const fakeFetch = async () => ({
      ok: true,
      json: async () => ({ ok: true, version: '0.1.0' })
    });
    const res = await checkHealth('https://hub.example.com', fakeFetch as never);
    expect(res).toEqual({ ok: true, version: '0.1.0' });
  });

  it('rejects a non-hub endpoint (wrong ok shape)', async () => {
    const fakeFetch = async () => ({
      ok: true,
      json: async () => ({ some: 'other api' })
    });
    const res = await checkHealth('https://other.example', fakeFetch as never);
    expect(res.ok).toBe(false);
  });

  it('rejects http error statuses', async () => {
    const fakeFetch = async () => ({ ok: false, status: 502, json: async () => ({}) });
    const res = await checkHealth('https://hub.example.com', fakeFetch as never);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('502');
  });

  it('maps network failure to a friendly error', async () => {
    const fakeFetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    const res = await checkHealth('http://10.0.0.9:3000', fakeFetch as never);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe('Failed to fetch');
  });

  it('times out against a hanging server', async () => {
    const hangingFetch = (_url: string, opts?: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        opts?.signal?.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    const res = await checkHealth('http://slow.example', hangingFetch as never, 50);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe('Timed out');
  });
});
