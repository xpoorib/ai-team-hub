import { AnthropicAdapter } from './anthropic';
import { GeminiAdapter } from './gemini';
import { MockAdapter } from './mock';
import { OpenAiAdapter } from './openai';
import type { AdapterProviderConfig, LlmAdapter, ProviderKind } from '../types';

export * from './mock';
export * from './openai';
export * from './anthropic';
export * from './gemini';

/**
 * Provider-agnostic adapter factory. Any kind maps to one of four transports:
 * OpenAI-compatible HTTP (covers most services), Anthropic, Gemini, or Mock.
 */
export function createAdapter(cfg: AdapterProviderConfig): LlmAdapter {
  switch (cfg.kind) {
    case 'anthropic':
      return new AnthropicAdapter(cfg);
    case 'gemini':
      return new GeminiAdapter(cfg);
    case 'mock':
      return new MockAdapter(cfg);
    case 'openai':
    case 'custom':
    case 'web-session':
    default:
      return new OpenAiAdapter({ ...cfg, kind: 'openai' as ProviderKind } as AdapterProviderConfig);
  }
}
