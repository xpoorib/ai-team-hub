import { ProviderError, type CompletionRequest, type LlmAdapter, type ProviderKind, type StreamDelta } from '../types';

/** Shared plumbing for HTTP/SSE based adapters. */
export abstract class BaseAdapter implements LlmAdapter {
  abstract readonly kind: ProviderKind;
  constructor(protected readonly cfg: { id: string; name: string; kind?: ProviderKind; baseUrl?: string; apiKey?: string; headers?: Record<string, string>; oauth?: Record<string, string> }) {}

  abstract stream(req: CompletionRequest): AsyncIterable<StreamDelta>;
  abstract listModels(): Promise<string[]>;

  protected assertBaseUrl(): string {
    if (!this.cfg.baseUrl) throw new ProviderError(`Provider "${this.cfg.name}" has no base URL configured`, 'bad_request');
    return this.cfg.baseUrl.replace(/\/+$/, '');
  }

  protected authHeaders(): Record<string, string> {
    return {};
  }

  protected extraHeaders(): Record<string, string> {
    return { ...(this.cfg.headers ?? {}) };
  }

  protected async fetchJson(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: init.signal ?? controller.signal });
      return res;
    } catch (e) {
      throw new ProviderError(`Network error calling ${this.cfg.name}: ${(e as Error).message}`, 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  /** Fetch + throw typed ProviderErrors for non-OK responses. */
  protected async fetchOk(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const res = await this.fetchJson(url, init, timeoutMs);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      if (res.status === 401 || res.status === 403) {
        throw new ProviderError(`${this.cfg.name} rejected credentials (${res.status}): ${truncate(body)}`, 'auth', undefined, res.status);
      }
      if (res.status === 429) {
        const ra = res.headers.get('retry-after');
        const retryAfterMs = ra ? (Number.isFinite(Number(ra)) ? Number(ra) * 1000 : Date.parse(ra) - Date.now()) : undefined;
        throw new ProviderError(`${this.cfg.name} rate limit reached (429): ${truncate(body)}`, 'rate_limit', retryAfterMs, res.status);
      }
      if (res.status >= 500) {
        throw new ProviderError(`${this.cfg.name} server error (${res.status}): ${truncate(body)}`, 'server', undefined, res.status);
      }
      throw new ProviderError(`${this.cfg.name} bad request (${res.status}): ${truncate(body)}`, 'bad_request', undefined, res.status);
    }
    return res;
  }

  /** Iterate over SSE `data:` payloads of a response stream. */
  protected async *sseData(res: Response): AsyncGenerator<string> {
    const reader = res.body?.getReader();
    if (!reader) throw new ProviderError(`${this.cfg.name} returned an empty stream`, 'server');
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (line.startsWith('data:')) {
            yield line.slice(5).trim();
          }
        }
      }
      const rest = buffer.trim();
      if (rest.startsWith('data:')) yield rest.slice(5).trim();
    } catch (e) {
      throw new ProviderError(`Stream error from ${this.cfg.name}: ${(e as Error).message}`, 'network');
    }
  }
}

function truncate(s: string, n = 300): string {
  return s.length > n ? s.slice(0, n) + '…' : s;
}
