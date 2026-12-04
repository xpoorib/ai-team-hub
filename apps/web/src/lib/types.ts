export type AgentRole = 'planner' | 'researcher' | 'fact_checker' | 'coder' | 'reviewer' | 'designer' | 'writer';
export type TaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped' | 'cancelled';
export type RunStatus = 'queued' | 'planning' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface Provider {
  id: string;
  name: string;
  kind: 'openai' | 'anthropic' | 'gemini' | 'mock' | 'custom' | 'web-session';
  baseUrl?: string;
  headers?: Record<string, string>;
  models: string[];
  defaultModel?: string;
  priority: number;
  enabled: boolean;
  local: boolean;
  status?: { ok: boolean; message: string; latencyMs?: number; at?: number };
  hasKey?: boolean;
  keyPreview?: string;
}

export interface ProviderPreset {
  id: string;
  label: string;
  kind: Provider['kind'];
  baseUrl?: string;
  local?: boolean;
  needsKey: boolean;
  models: string[];
  defaultModel?: string;
  description: string;
  docsUrl?: string;
}

export interface Agent {
  id: string;
  teamId: string;
  role: AgentRole;
  name: string;
  providerId?: string;
  model?: string;
  systemPrompt?: string;
  temperature: number;
  tools: string[];
  position: number;
}

export interface Team {
  id: string;
  name: string;
  description?: string;
  mode: 'sequential' | 'parallel';
  agents: Agent[];
  createdAt: number;
}

export interface Template {
  id: string;
  name: string;
  description?: string;
  body: string;
  tags: string[];
  createdAt: number;
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  settings: { redactPii?: boolean; localOnly?: boolean };
  createdAt: number;
}

export interface MemoryEntry {
  id: string;
  projectId: string;
  kind: string;
  title?: string;
  content: string;
  tags: string[];
  source?: string;
  createdAt: number;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export interface ToolTraceEntry {
  tool: string;
  args: Record<string, unknown>;
  result: string;
  at: number;
}

export interface Task {
  id: string;
  runId: string;
  agentId?: string;
  agentName?: string;
  role: AgentRole;
  key: string;
  title: string;
  description?: string;
  dependsOn: string[];
  status: TaskStatus;
  attempts: number;
  output?: string;
  verdict?: string;
  error?: string;
  providerId?: string;
  providerName?: string;
  model?: string;
  usage?: Usage;
  cost: number;
  vote: number;
  toolTrace?: ToolTraceEntry[];
  startedAt?: number;
  finishedAt?: number;
  createdAt: number;
}

export interface Run {
  id: string;
  projectId?: string;
  teamId?: string;
  kind: 'team' | 'compare';
  title?: string;
  prompt: string;
  mode: 'sequential' | 'parallel';
  status: RunStatus;
  options: {
    webSearch?: boolean;
    review?: boolean;
    saveMemory?: boolean;
    maxParallel?: number;
    fileIds?: string[];
    targets?: Array<{ providerId: string; model: string }>;
    mergeWith?: { providerId: string; model: string };
  };
  result?: string;
  error?: string;
  usage?: Usage;
  cost: number;
  startedAt?: number;
  finishedAt?: number;
  createdAt: number;
}

export interface FileRecord {
  id: string;
  projectId?: string;
  name: string;
  mime?: string;
  size: number;
  text?: string;
  createdAt: number;
}

export interface UsageSummary {
  totals: { cost: number; runs: number; inputTokens: number; outputTokens: number };
  byProvider: Array<{ provider: string; cost: number; inputTokens: number; outputTokens: number; tasks: number }>;
  byDay: Array<{ day: string; cost: number; runs: number }>;
  byRole: Array<{ role: string; cost: number; tasks: number }>;
}

export interface HubSettings {
  searchProvider: 'none' | 'duckduckgo' | 'tavily' | 'brave';
  tavilyKey: string;
  braveKey: string;
  privacy: { redactPii: boolean; localOnly: boolean };
  currency: 'USD' | 'EUR';
}

export interface RoleMeta {
  label: string;
  icon: string;
  color: string;
  defaultPrompt: string;
  defaultTools: string[];
}
