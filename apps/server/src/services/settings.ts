import type { Store } from '../db/store';
import { config } from '../config';

export interface HubSettings {
  searchProvider: 'none' | 'duckduckgo' | 'tavily' | 'brave';
  tavilyKey: string;
  braveKey: string;
  privacy: {
    /** Redact obvious PII from prompts before sending them to providers. */
    redactPii: boolean;
    /** Restrict all runs to local providers (Ollama/LM Studio). */
    localOnly: boolean;
  };
  currency: 'USD' | 'EUR';
}

export const DEFAULT_SETTINGS: HubSettings = {
  searchProvider: config.searchProvider,
  tavilyKey: '',
  braveKey: '',
  privacy: { redactPii: false, localOnly: false },
  currency: 'USD'
};

export class SettingsService {
  constructor(private store: Store) {}

  async get(): Promise<HubSettings> {
    const stored = await this.store.getSettings<Partial<HubSettings>>({});
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      privacy: { ...DEFAULT_SETTINGS.privacy, ...(stored.privacy ?? {}) }
    };
  }

  async update(patch: {
    searchProvider?: HubSettings['searchProvider'];
    tavilyKey?: string;
    braveKey?: string;
    privacy?: Partial<HubSettings['privacy']>;
    currency?: HubSettings['currency'];
  }): Promise<HubSettings> {
    const current = await this.get();
    const next: HubSettings = {
      ...current,
      ...patch,
      privacy: { ...current.privacy, ...(patch.privacy ?? {}) }
    };
    await this.store.updateSettings(next);
    return next;
  }
}
