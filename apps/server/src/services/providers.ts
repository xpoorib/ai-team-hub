import type { Store, Provider, ProviderKind } from '../db/store';
import { encryptSecret, decryptSecret, maskSecret, sealHeaders, unsealHeaders as unseal } from '../util/crypto';
import { config } from '../config';
import { createAdapter } from '../core/adapters';
import { adapterConfigFor } from '../core/executor';
import { newToken } from '../util/id';

export class ProviderService {
  /** Pending OAuth state → providerId, exchanged on the callback route. */
  private oauthPending = new Map<string, { providerId: string; issuedAt: number }>();

  constructor(private store: Store) {}

  async list(): Promise<Array<Omit<Provider, 'apiKeyEnc' | 'headers' | 'oauth'> & { hasKey: boolean; keyPreview?: string; headerNames?: string[]; oauthConfigured?: boolean; expired?: boolean }>> {
    const providers = await this.store.listProviders();
    const now = Date.now();
    return providers.map((p) => {
      const { apiKeyEnc, headers, oauth, ...rest } = p;
      return {
        ...rest,
        // Secrets never leave the server: only structural metadata is exposed.
        // Sealed bundles are decrypted in-process solely to learn the header
        // names (e.g. "X-Api-Key") — values and the envelope stay server-side.
        headerNames: Object.keys(unseal(headers, config.appSecret)),
        oauthConfigured: Boolean(oauth?.clientId),
        expired: p.expiresAt !== undefined && p.expiresAt < now,
        hasKey: Boolean(apiKeyEnc) || Boolean(oauth?.access_token) || p.kind === 'mock' || isKeylessUrl(p),
        keyPreview: apiKeyEnc ? maskSecret(safeDecrypt(apiKeyEnc)) : undefined
      };
    });
  }

  async get(id: string): Promise<Provider | undefined> {
    return this.store.getProvider(id);
  }

  async create(input: {
    name: string;
    kind: ProviderKind;
    baseUrl?: string;
    apiKey?: string;
    headers?: Record<string, string>;
    models?: string[];
    defaultModel?: string;
    priority?: number;
    enabled?: boolean;
    local?: boolean;
    priceOverride?: Record<string, { input: number; output: number }>;
  }): Promise<Provider> {
    return this.store.createProvider({
      name: input.name,
      kind: input.kind,
      baseUrl: input.baseUrl,
      apiKeyEnc: input.apiKey ? encryptSecret(input.apiKey, config.appSecret) : undefined,
      headers: input.headers ? sealHeaders(input.headers, config.appSecret) : undefined,
      oauth: undefined,
      models: input.models ?? [],
      defaultModel: input.defaultModel,
      priority: input.priority ?? 100,
      enabled: input.enabled ?? true,
      local: input.local ?? isLocalUrl(input.baseUrl),
      priceOverride: input.priceOverride
    });
  }

  async update(
    id: string,
    patch: {
      name?: string;
      baseUrl?: string;
      apiKey?: string | null;
      headers?: Record<string, string>;
      models?: string[];
      defaultModel?: string;
      priority?: number;
      enabled?: boolean;
      local?: boolean;
      priceOverride?: Record<string, { input: number; output: number }>;
    }
  ): Promise<void> {
    const existing = await this.store.getProvider(id);
    if (!existing) throw new Error('Provider not found');
    await this.store.updateProvider(id, {
      name: patch.name,
      baseUrl: patch.baseUrl,
      // Session headers (cookies/tokens for browser connectors) are encrypted
      // at rest with the same AES-256-GCM scheme as API keys.
      headers: patch.headers ? sealHeaders(patch.headers, config.appSecret) : undefined,
      models: patch.models,
      defaultModel: patch.defaultModel,
      priority: patch.priority,
      enabled: patch.enabled,
      local: patch.local,
      priceOverride: patch.priceOverride,
      expiresAt: (patch as { expiresAt?: number }).expiresAt
    });
    if (patch.apiKey !== undefined) {
      await this.store.updateProvider(id, {
        apiKeyEnc: patch.apiKey === null || patch.apiKey === '' ? undefined : encryptSecret(patch.apiKey, config.appSecret)
      });
    }
  }

  async delete(id: string): Promise<void> {
    await this.store.deleteProvider(id);
  }

  /** Connectivity check: list models (or fall back to a 1-token ping). */
  async test(id: string): Promise<{ ok: boolean; message: string; latencyMs?: number; models?: string[] }> {
    const provider = await this.store.getProvider(id);
    if (!provider) return { ok: false, message: 'Provider not found' };
    const started = Date.now();
    try {
      const adapter = createAdapter(
        adapterConfigFor(provider, provider.apiKeyEnc ? safeDecrypt(provider.apiKeyEnc) : undefined)
      );
      const models = await adapter.listModels();
      const latencyMs = Date.now() - started;
      const status = { ok: true, message: `OK — ${models.length || provider.models.length || 0} models`, latencyMs, at: Date.now() };
      await this.store.updateProvider(id, { status });
      return { ok: true, message: status.message, latencyMs, models };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const status = { ok: false, message, at: Date.now() };
      await this.store.updateProvider(id, { status });
      return { ok: false, message };
    }
  }

  /** Decrypted credentials for engine use (never sent to the client). */
  async adapterCredentials(id: string): Promise<{ apiKey?: string; headers?: Record<string, string> }> {
    const p = await this.store.getProvider(id);
    if (!p) return {};
    const out: { apiKey?: string; headers?: Record<string, string> } = {};
    if (p.apiKeyEnc) {
      try {
        out.apiKey = decryptSecret(p.apiKeyEnc, config.appSecret);
      } catch {
        /* ignore */
      }
    }
    const headers = unsealHeaders(p.headers);
    if (Object.keys(headers).length) out.headers = headers;
    return out;
  }

  /** True when a browser-session connector's session has expired. */
  isExpired(p: Provider): boolean {
    return p.expiresAt !== undefined && p.expiresAt < Date.now();
  }

  /* ------------------------------ OAuth ---------------------------------- */

  buildOAuthStart(provider: Provider, redirectUri: string): { url: string; state: string } | undefined {
    const oauth = provider.oauth ?? {};
    if (!oauth.clientId || provider.kind !== 'gemini') return undefined;
    const state = newToken(12);
    this.oauthPending.set(state, { providerId: provider.id, issuedAt: Date.now() });
    const params = new URLSearchParams({
      client_id: oauth.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: oauth.scope ?? 'https://www.googleapis.com/auth/generative-language',
      access_type: 'offline',
      prompt: 'consent',
      state
    });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`, state };
  }

  async handleOAuthCallback(code: string, state: string, redirectUri: string): Promise<{ ok: boolean; message: string }> {
    const pending = this.oauthPending.get(state);
    if (!pending || Date.now() - pending.issuedAt > 10 * 60_000) {
      return { ok: false, message: 'Unknown or expired OAuth state' };
    }
    this.oauthPending.delete(state);
    const provider = await this.store.getProvider(pending.providerId);
    const oauth = provider?.oauth ?? {};
    if (!provider || !oauth.clientId || !oauth.clientSecret) {
      return { ok: false, message: 'Provider has no OAuth client configured' };
    }
    try {
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: oauth.clientId,
          client_secret: oauth.clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code'
        })
      });
      if (!res.ok) return { ok: false, message: `Token exchange failed (${res.status})` };
      const json = (await res.json()) as Record<string, string>;
      await this.store.updateProvider(provider.id, {
        oauth: { ...oauth, access_token: json.access_token, refresh_token: json.refresh_token ?? oauth.refresh_token ?? '', expires_at: String(Date.now() + Number(json.expires_in ?? 3600) * 1000) }
      });
      return { ok: true, message: 'OAuth connected' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }
}

/** Decrypt a sealed header bundle for engine use (server-side only). */
export function unsealHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  return unseal(headers, config.appSecret);
}

function safeDecrypt(enc: string): string {
  try {
    return decryptSecret(enc, config.appSecret);
  } catch {
    return '';
  }
}

function isLocalUrl(url?: string): boolean {
  return Boolean(url && (url.includes('localhost') || url.includes('127.0.0.1')));
}

function isKeylessUrl(p: Provider): boolean {
  return Boolean(p.baseUrl && !p.apiKeyEnc && !p.oauth?.access_token && /localhost|127\.0\.0\.1/.test(p.baseUrl));
}
