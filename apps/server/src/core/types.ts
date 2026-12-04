import type { AgentRole, RunOptions, ToolTraceEntry, Usage } from '../db/store';

export type ProviderKind = 'openai' | 'anthropic' | 'gemini' | 'mock' | 'custom' | 'web-session';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  messages: ChatMessage[];
  model: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export type StreamDelta = { text?: string; usage?: Usage };

export interface LlmAdapter {
  readonly kind: ProviderKind;
  /** Stream a completion. Yields text deltas and finally reports usage. */
  stream(req: CompletionRequest): AsyncIterable<StreamDelta>;
  /** Health check / model discovery. */
  listModels(): Promise<string[]>;
}

export interface AdapterProviderConfig {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl?: string;
  apiKey?: string;
  headers?: Record<string, string>;
  oauth?: Record<string, string>;
}

export class ProviderError extends Error {
  constructor(message: string, readonly kind: 'auth' | 'rate_limit' | 'server' | 'network' | 'bad_request', readonly retryAfterMs?: number, readonly status?: number) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface PlanTaskSpec {
  key: string;
  title: string;
  description: string;
  role: AgentRole;
  dependsOn: string[];
  tools?: string[];
}

export interface PlanSpec {
  tasks: PlanTaskSpec[];
  strategy?: string;
}

export interface AgentRuntimeConfig {
  id?: string;
  name: string;
  role: AgentRole;
  providerId?: string;
  model?: string;
  systemPrompt?: string;
  temperature?: number;
  tools?: string[];
}

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

export type { RunOptions, Usage, ToolTraceEntry, AgentRole };
