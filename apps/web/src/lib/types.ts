export type AgentRole =
  | 'chief_orchestrator' | 'project_manager' | 'researcher' | 'fact_checker'
  | 'software_architect' | 'frontend_developer' | 'backend_developer' | 'android_developer'
  | 'uiux_designer' | 'database_engineer' | 'qa_engineer' | 'security_auditor'
  | 'code_reviewer' | 'technical_writer' | 'data_analyst' | 'creative_agent'
  | 'deployment_engineer'
  | 'planner' | 'coder' | 'reviewer' | 'designer' | 'writer';

export interface Review {
  id: string;
  runId: string;
  reviewerKey: string;
  reviewerName: string;
  perspective?: string;
  score?: number;
  verdict?: string;
  issues: Array<{ severity: 'critical' | 'major' | 'minor'; title: string; detail?: string }>;
  summary?: string;
  taskId?: string;
  createdAt: number;
}

export interface AgentMessage {
  id: string;
  runId?: string;
  fromName: string;
  fromRole?: string;
  toRole?: string;
  content: string;
  kind: string;
  createdAt: number;
}

export interface Notification {
  id: string;
  kind: string;
  title: string;
  body?: string;
  runId?: string;
  projectId?: string;
  read: boolean;
  createdAt: number;
}

export interface Approval {
  id: string;
  runId?: string;
  taskId?: string;
  kind: string;
  title: string;
  detail?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
}

export interface WorkspaceFile {
  path: string;
  size: number;
  modifiedAt: number;
  isDir: boolean;
}
export type TaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped' | 'cancelled';
export type RunStatus = 'queued' | 'planning' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled' | 'blocked';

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
  expiresAt?: number;
  headerNames?: string[];
  oauthConfigured?: boolean;
  expired?: boolean;
  meta?: Record<string, unknown>;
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
    jury?: boolean;
    targets?: Array<{ providerId: string; model: string }>;
    mergeWith?: { providerId: string; model: string };
  };
  checkpoint?: { phase: string; completedKeys: string[]; failedKeys: string[]; at: number };
  pausedAt?: number;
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

export interface SessionUser {
  id: string;
  email: string;
  name?: string;
  role: 'admin' | 'member';
}
