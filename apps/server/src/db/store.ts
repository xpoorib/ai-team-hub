import { newId, now } from '../util/id';
import type { SqlDb, Row } from './types';

/* ---------------------------------- types --------------------------------- */

export type AgentRole =
  | 'planner'
  | 'researcher'
  | 'fact_checker'
  | 'coder'
  | 'reviewer'
  | 'designer'
  | 'writer';

export type ProviderKind =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'mock'
  | 'custom'
  | 'web-session';

export type RunStatus =
  | 'queued'
  | 'planning'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type TaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped' | 'cancelled';

export interface Provider {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl?: string;
  apiKeyEnc?: string;
  headers?: Record<string, string>;
  oauth?: Record<string, string>;
  models: string[];
  defaultModel?: string;
  priority: number;
  enabled: boolean;
  local: boolean;
  priceOverride?: Record<string, { input: number; output: number }>;
  status?: { ok: boolean; message: string; latencyMs?: number; at?: number };
  createdAt: number;
  updatedAt: number;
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

/** Input for creating/updating agents — position is assigned automatically. */
export interface AgentInput {
  role: AgentRole;
  name: string;
  providerId?: string;
  model?: string;
  systemPrompt?: string;
  temperature?: number;
  tools?: string[];
  position?: number;
}

export interface Team {
  id: string;
  name: string;
  description?: string;
  mode: 'sequential' | 'parallel';
  agents: Agent[];
  createdAt: number;
  updatedAt: number;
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

export interface Run {
  id: string;
  projectId?: string;
  teamId?: string;
  kind: 'team' | 'compare';
  title?: string;
  prompt: string;
  mode: 'sequential' | 'parallel';
  status: RunStatus;
  options: RunOptions;
  result?: string;
  error?: string;
  usage?: Usage;
  cost: number;
  startedAt?: number;
  finishedAt?: number;
  createdAt: number;
}

export interface RunOptions {
  webSearch?: boolean;
  review?: boolean;
  saveMemory?: boolean;
  maxParallel?: number;
  fileIds?: string[];
  /** for kind=compare */
  targets?: Array<{ providerId: string; model: string }>;
  mergeWith?: { providerId: string; model: string };
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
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

export interface ToolTraceEntry {
  tool: string;
  args: Record<string, unknown>;
  result: string;
  at: number;
}

export interface FileRecord {
  id: string;
  projectId?: string;
  runId?: string;
  name: string;
  mime?: string;
  size: number;
  path: string;
  text?: string;
  createdAt: number;
}

/* ---------------------------------- store --------------------------------- */

const str = (v: unknown): string | undefined => (v === null || v === undefined ? undefined : String(v));
const num = (v: unknown): number | undefined => (v === null || v === undefined ? undefined : Number(v));
function jparse<T>(v: unknown, dflt: T): T;
function jparse<T>(v: unknown): T | undefined;
function jparse<T>(v: unknown, dflt?: T): T | undefined {
  if (v === null || v === undefined || v === '') return dflt;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return dflt;
  }
}
const jstr = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));
const ts = (v: unknown): number | undefined => {
  const n = num(v);
  return n === undefined ? undefined : n;
};

export class Store {
  constructor(private db: SqlDb) {}

  /* ------------------------------ providers ------------------------------ */

  private mapProvider(r: Row): Provider {
    return {
      id: String(r.id),
      name: String(r.name),
      kind: r.kind as ProviderKind,
      baseUrl: str(r.base_url),
      apiKeyEnc: str(r.api_key_enc),
      headers: jparse<Record<string, string>>(r.headers, {}),
      oauth: jparse<Record<string, string>>(r.oauth, {}),
      models: jparse<string[]>(r.models, []),
      defaultModel: str(r.default_model),
      priority: num(r.priority) ?? 100,
      enabled: Number(r.enabled) === 1,
      local: Number(r.local) === 1,
      priceOverride: jparse<Record<string, { input: number; output: number }>>(r.price_override, {}),
      status: jparse<Provider['status']>(r.status, undefined),
      createdAt: ts(r.created_at) ?? 0,
      updatedAt: ts(r.updated_at) ?? 0
    };
  }

  async listProviders(): Promise<Provider[]> {
    const rows = await this.db.all(`SELECT * FROM providers ORDER BY priority ASC, created_at ASC`);
    return rows.map((r) => this.mapProvider(r));
  }

  async getProvider(id: string): Promise<Provider | undefined> {
    const r = await this.db.get(`SELECT * FROM providers WHERE id = ?`, [id]);
    return r ? this.mapProvider(r) : undefined;
  }

  async createProvider(input: Partial<Provider> & { name: string; kind: ProviderKind }): Promise<Provider> {
    const id = input.id ?? newId('prov');
    const t = now();
    await this.db.run(
      `INSERT INTO providers (id, name, kind, base_url, api_key_enc, headers, oauth, models, default_model, priority, enabled, local, price_override, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        input.name,
        input.kind,
        input.baseUrl ?? null,
        input.apiKeyEnc ?? null,
        jstr(input.headers ?? {}),
        jstr(input.oauth ?? {}),
        jstr(input.models ?? []),
        input.defaultModel ?? null,
        input.priority ?? 100,
        input.enabled === false ? 0 : 1,
        input.local ? 1 : 0,
        jstr(input.priceOverride ?? {}),
        null,
        t,
        t
      ]
    );
    return (await this.getProvider(id))!;
  }

  async updateProvider(id: string, patch: Partial<Provider>): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];
    const map: Partial<Record<keyof Provider, string>> = {
      name: 'name',
      kind: 'kind',
      baseUrl: 'base_url',
      apiKeyEnc: 'api_key_enc',
      defaultModel: 'default_model',
      priority: 'priority',
      enabled: 'enabled',
      local: 'local',
      status: 'status'
    };
    for (const [k, col] of Object.entries(map)) {
      if (patch[k as keyof Provider] === undefined) continue;
      const v = patch[k as keyof Provider] as unknown;
      sets.push(`${col} = ?`);
      if (typeof v === 'boolean') params.push(v ? 1 : 0);
      else params.push(col === 'status' ? jstr(v) : v);
    }
    if (patch.headers !== undefined) { sets.push('headers = ?'); params.push(jstr(patch.headers)); }
    if (patch.oauth !== undefined) { sets.push('oauth = ?'); params.push(jstr(patch.oauth)); }
    if (patch.models !== undefined) { sets.push('models = ?'); params.push(jstr(patch.models)); }
    if (patch.priceOverride !== undefined) { sets.push('price_override = ?'); params.push(jstr(patch.priceOverride)); }
    sets.push('updated_at = ?');
    params.push(now(), id);
    await this.db.run(`UPDATE providers SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  async deleteProvider(id: string): Promise<void> {
    await this.db.run(`DELETE FROM providers WHERE id = ?`, [id]);
  }

  /* -------------------------------- teams -------------------------------- */

  private mapAgent(r: Row): Agent {
    return {
      id: String(r.id),
      teamId: String(r.team_id),
      role: r.role as AgentRole,
      name: String(r.name),
      providerId: str(r.provider_id),
      model: str(r.model),
      systemPrompt: str(r.system_prompt),
      temperature: num(r.temperature) ?? 0.4,
      tools: jparse<string[]>(r.tools, []),
      position: num(r.position) ?? 0
    };
  }

  private mapTeam(r: Row, agents: Agent[]): Team {
    return {
      id: String(r.id),
      name: String(r.name),
      description: str(r.description),
      mode: (r.mode as Team['mode']) || 'parallel',
      agents,
      createdAt: ts(r.created_at) ?? 0,
      updatedAt: ts(r.updated_at) ?? 0
    };
  }

  async listTeams(): Promise<Team[]> {
    const teamRows = await this.db.all(`SELECT * FROM teams ORDER BY created_at ASC`);
    const agents = await this.db.all(`SELECT * FROM agents ORDER BY position ASC, created_at ASC`);
    return teamRows.map((r) =>
      this.mapTeam(r, agents.filter((a) => a.team_id === r.id).map((a) => this.mapAgent(a)))
    );
  }

  async getTeam(id: string): Promise<Team | undefined> {
    const r = await this.db.get(`SELECT * FROM teams WHERE id = ?`, [id]);
    if (!r) return undefined;
    const agents = await this.db.all(`SELECT * FROM agents WHERE team_id = ? ORDER BY position ASC`, [id]);
    return this.mapTeam(r, agents.map((a) => this.mapAgent(a)));
  }

  async createTeam(input: { name: string; description?: string; mode?: 'sequential' | 'parallel'; agents?: AgentInput[] }): Promise<Team> {
    const id = newId('team');
    const t = now();
    await this.db.run(
      `INSERT INTO teams (id, name, description, mode, created_at, updated_at) VALUES (?,?,?,?,?,?)`,
      [id, input.name, input.description ?? null, input.mode ?? 'parallel', t, t]
    );
    if (input.agents?.length) await this.replaceAgents(id, input.agents);
    return (await this.getTeam(id))!;
  }

  async replaceAgents(teamId: string, agents: AgentInput[]): Promise<void> {
    await this.db.run(`DELETE FROM agents WHERE team_id = ?`, [teamId]);
    let pos = 0;
    for (const a of agents) {
      await this.db.run(
        `INSERT INTO agents (id, team_id, role, name, provider_id, model, system_prompt, temperature, tools, position)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [newId('agent'), teamId, a.role, a.name, a.providerId ?? null, a.model ?? null, a.systemPrompt ?? null, a.temperature ?? 0.4, jstr(a.tools ?? []), pos++]
      );
    }
  }

  async updateTeam(id: string, patch: { name?: string; description?: string; mode?: 'sequential' | 'parallel'; agents?: AgentInput[] }): Promise<void> {
    const sets: string[] = ['updated_at = ?'];
    const params: unknown[] = [now()];
    if (patch.name !== undefined) { sets.push('name = ?'); params.push(patch.name); }
    if (patch.description !== undefined) { sets.push('description = ?'); params.push(patch.description); }
    if (patch.mode !== undefined) { sets.push('mode = ?'); params.push(patch.mode); }
    params.push(id);
    await this.db.run(`UPDATE teams SET ${sets.join(', ')} WHERE id = ?`, params);
    if (patch.agents) await this.replaceAgents(id, patch.agents);
  }

  async deleteTeam(id: string): Promise<void> {
    await this.db.run(`DELETE FROM agents WHERE team_id = ?`, [id]);
    await this.db.run(`DELETE FROM teams WHERE id = ?`, [id]);
  }

  /* ------------------------------ templates ------------------------------ */

  private mapTemplate(r: Row): Template {
    return {
      id: String(r.id),
      name: String(r.name),
      description: str(r.description),
      body: String(r.body),
      tags: jparse<string[]>(r.tags, []),
      createdAt: ts(r.created_at) ?? 0
    };
  }

  async listTemplates(): Promise<Template[]> {
    const rows = await this.db.all(`SELECT * FROM templates ORDER BY created_at ASC`);
    return rows.map((r) => this.mapTemplate(r));
  }

  async getTemplate(id: string): Promise<Template | undefined> {
    const r = await this.db.get(`SELECT * FROM templates WHERE id = ?`, [id]);
    return r ? this.mapTemplate(r) : undefined;
  }

  async createTemplate(input: { name: string; description?: string; body: string; tags?: string[] }): Promise<Template> {
    const id = newId('tpl');
    await this.db.run(
      `INSERT INTO templates (id, name, description, body, tags, created_at) VALUES (?,?,?,?,?,?)`,
      [id, input.name, input.description ?? null, input.body, jstr(input.tags ?? []), now()]
    );
    return (await this.getTemplate(id))!;
  }

  async updateTemplate(id: string, patch: { name?: string; description?: string; body?: string; tags?: string[] }): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.name !== undefined) { sets.push('name = ?'); params.push(patch.name); }
    if (patch.description !== undefined) { sets.push('description = ?'); params.push(patch.description); }
    if (patch.body !== undefined) { sets.push('body = ?'); params.push(patch.body); }
    if (patch.tags !== undefined) { sets.push('tags = ?'); params.push(jstr(patch.tags)); }
    if (!sets.length) return;
    params.push(id);
    await this.db.run(`UPDATE templates SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  async deleteTemplate(id: string): Promise<void> {
    await this.db.run(`DELETE FROM templates WHERE id = ?`, [id]);
  }

  /* ------------------------------- projects ------------------------------ */

  private mapProject(r: Row): Project {
    return {
      id: String(r.id),
      name: String(r.name),
      description: str(r.description),
      settings: jparse<Project['settings']>(r.settings, {}),
      createdAt: ts(r.created_at) ?? 0
    };
  }

  async listProjects(): Promise<Project[]> {
    const rows = await this.db.all(`SELECT * FROM projects ORDER BY created_at ASC`);
    return rows.map((r) => this.mapProject(r));
  }

  async getProject(id: string): Promise<Project | undefined> {
    const r = await this.db.get(`SELECT * FROM projects WHERE id = ?`, [id]);
    return r ? this.mapProject(r) : undefined;
  }

  async createProject(input: { name: string; description?: string; settings?: Project['settings'] }): Promise<Project> {
    const id = newId('proj');
    await this.db.run(
      `INSERT INTO projects (id, name, description, settings, created_at) VALUES (?,?,?,?,?)`,
      [id, input.name, input.description ?? null, jstr(input.settings ?? {}), now()]
    );
    return (await this.getProject(id))!;
  }

  async updateProject(id: string, patch: { name?: string; description?: string; settings?: Project['settings'] }): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.name !== undefined) { sets.push('name = ?'); params.push(patch.name); }
    if (patch.description !== undefined) { sets.push('description = ?'); params.push(patch.description); }
    if (patch.settings !== undefined) { sets.push('settings = ?'); params.push(jstr(patch.settings)); }
    if (!sets.length) return;
    params.push(id);
    await this.db.run(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  async deleteProject(id: string): Promise<void> {
    await this.db.run(`DELETE FROM projects WHERE id = ?`, [id]);
    await this.db.run(`DELETE FROM memory_entries WHERE project_id = ?`, [id]);
    await this.db.run(`DELETE FROM files WHERE project_id = ?`, [id]);
  }

  /* -------------------------------- memory ------------------------------- */

  private mapMemory(r: Row): MemoryEntry {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      kind: String(r.kind ?? 'note'),
      title: str(r.title),
      content: String(r.content),
      tags: jparse<string[]>(r.tags, []),
      source: str(r.source),
      createdAt: ts(r.created_at) ?? 0
    };
  }

  async listMemory(projectId: string, limit = 200): Promise<MemoryEntry[]> {
    const rows = await this.db.all(
      `SELECT * FROM memory_entries WHERE project_id = ? ORDER BY created_at DESC LIMIT ?`,
      [projectId, limit]
    );
    return rows.map((r) => this.mapMemory(r));
  }

  async addMemory(input: { projectId: string; kind?: string; title?: string; content: string; tags?: string[]; source?: string }): Promise<MemoryEntry> {
    const id = newId('mem');
    await this.db.run(
      `INSERT INTO memory_entries (id, project_id, kind, title, content, tags, source, created_at) VALUES (?,?,?,?,?,?,?,?)`,
      [id, input.projectId, input.kind ?? 'note', input.title ?? null, input.content, jstr(input.tags ?? []), input.source ?? null, now()]
    );
    const r = await this.db.get(`SELECT * FROM memory_entries WHERE id = ?`, [id]);
    return this.mapMemory(r!);
  }

  async deleteMemory(id: string): Promise<void> {
    await this.db.run(`DELETE FROM memory_entries WHERE id = ?`, [id]);
  }

  /* --------------------------------- runs -------------------------------- */

  private mapRun(r: Row): Run {
    return {
      id: String(r.id),
      projectId: str(r.project_id),
      teamId: str(r.team_id),
      kind: (r.kind as Run['kind']) || 'team',
      title: str(r.title),
      prompt: String(r.prompt),
      mode: (r.mode as Run['mode']) || 'parallel',
      status: (r.status as RunStatus) || 'queued',
      options: jparse<RunOptions>(r.options, {}),
      result: str(r.result),
      error: str(r.error),
      usage: jparse<Usage | undefined>(r.usage, undefined),
      cost: num(r.cost) ?? 0,
      startedAt: ts(r.started_at),
      finishedAt: ts(r.finished_at),
      createdAt: ts(r.created_at) ?? 0
    };
  }

  async createRun(input: {
    projectId?: string;
    teamId?: string;
    kind?: 'team' | 'compare';
    title?: string;
    prompt: string;
    mode?: 'sequential' | 'parallel';
    options?: RunOptions;
    status?: RunStatus;
  }): Promise<Run> {
    const id = newId('run');
    await this.db.run(
      `INSERT INTO runs (id, project_id, team_id, kind, title, prompt, mode, status, options, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [id, input.projectId ?? null, input.teamId ?? null, input.kind ?? 'team', input.title ?? null, input.prompt, input.mode ?? 'parallel', input.status ?? 'queued', jstr(input.options ?? {}), now()]
    );
    return (await this.getRun(id))!;
  }

  async updateRun(id: string, patch: Partial<Pick<Run, 'status' | 'result' | 'error' | 'usage' | 'cost' | 'startedAt' | 'finishedAt' | 'title'>>): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];
    const map: Partial<Record<string, string>> = {
      status: 'status', result: 'result', error: 'error', title: 'title'
    };
    for (const [k, col] of Object.entries(map)) {
      const v = (patch as Record<string, unknown>)[k];
      if (v === undefined) continue;
      sets.push(`${col} = ?`);
      params.push(v);
    }
    if (patch.usage !== undefined) { sets.push('usage = ?'); params.push(jstr(patch.usage)); }
    if (patch.cost !== undefined) { sets.push('cost = ?'); params.push(patch.cost); }
    if (patch.startedAt !== undefined) { sets.push('started_at = ?'); params.push(patch.startedAt); }
    if (patch.finishedAt !== undefined) { sets.push('finished_at = ?'); params.push(patch.finishedAt); }
    if (!sets.length) return;
    params.push(id);
    await this.db.run(`UPDATE runs SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  async getRun(id: string): Promise<Run | undefined> {
    const r = await this.db.get(`SELECT * FROM runs WHERE id = ?`, [id]);
    return r ? this.mapRun(r) : undefined;
  }

  async listRuns(filter: { projectId?: string; teamId?: string; limit?: number } = {}): Promise<Run[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.projectId) { where.push('project_id = ?'); params.push(filter.projectId); }
    if (filter.teamId) { where.push('team_id = ?'); params.push(filter.teamId); }
    const sql = `SELECT * FROM runs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT ?`;
    params.push(filter.limit ?? 100);
    const rows = await this.db.all(sql, params);
    return rows.map((r) => this.mapRun(r));
  }

  /* -------------------------------- tasks -------------------------------- */

  private mapTask(r: Row): Task {
    return {
      id: String(r.id),
      runId: String(r.run_id),
      agentId: str(r.agent_id),
      agentName: str(r.agent_name),
      role: r.role as AgentRole,
      key: String(r.key),
      title: String(r.title),
      description: str(r.description),
      dependsOn: jparse<string[]>(r.depends_on, []),
      status: (r.status as TaskStatus) || 'pending',
      attempts: num(r.attempts) ?? 0,
      output: str(r.output),
      verdict: str(r.verdict),
      error: str(r.error),
      providerId: str(r.provider_id),
      providerName: str(r.provider_name),
      model: str(r.model),
      usage: jparse<Usage | undefined>(r.usage, undefined),
      cost: num(r.cost) ?? 0,
      vote: num(r.vote) ?? 0,
      toolTrace: jparse<ToolTraceEntry[]>(r.tool_trace, []),
      startedAt: ts(r.started_at),
      finishedAt: ts(r.finished_at),
      createdAt: ts(r.created_at) ?? 0
    };
  }

  async createTask(input: {
    runId: string;
    agentId?: string;
    agentName?: string;
    role: AgentRole;
    key: string;
    title: string;
    description?: string;
    dependsOn?: string[];
    status?: TaskStatus;
  }): Promise<Task> {
    const id = newId('task');
    await this.db.run(
      `INSERT INTO tasks (id, run_id, agent_id, agent_name, role, key, title, description, depends_on, status, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, input.runId, input.agentId ?? null, input.agentName ?? null, input.role, input.key, input.title, input.description ?? null, jstr(input.dependsOn ?? []), input.status ?? 'pending', now()]
    );
    return (await this.getTask(id))!;
  }

  async updateTask(id: string, patch: Partial<Pick<Task, 'status' | 'attempts' | 'output' | 'verdict' | 'error' | 'providerId' | 'providerName' | 'model' | 'usage' | 'cost' | 'vote' | 'toolTrace' | 'startedAt' | 'finishedAt'>>): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];
    const map: Partial<Record<string, string>> = {
      status: 'status', attempts: 'attempts', output: 'output', verdict: 'verdict', error: 'error',
      providerId: 'provider_id', providerName: 'provider_name', model: 'model'
    };
    for (const [k, col] of Object.entries(map)) {
      const v = (patch as Record<string, unknown>)[k];
      if (v === undefined) continue;
      sets.push(`${col} = ?`);
      params.push(v);
    }
    if (patch.usage !== undefined) { sets.push('usage = ?'); params.push(jstr(patch.usage)); }
    if (patch.cost !== undefined) { sets.push('cost = ?'); params.push(patch.cost); }
    if (patch.vote !== undefined) { sets.push('vote = ?'); params.push(patch.vote); }
    if (patch.toolTrace !== undefined) { sets.push('tool_trace = ?'); params.push(jstr(patch.toolTrace)); }
    if (patch.startedAt !== undefined) { sets.push('started_at = ?'); params.push(patch.startedAt); }
    if (patch.finishedAt !== undefined) { sets.push('finished_at = ?'); params.push(patch.finishedAt); }
    if (!sets.length) return;
    params.push(id);
    await this.db.run(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  async getTask(id: string): Promise<Task | undefined> {
    const r = await this.db.get(`SELECT * FROM tasks WHERE id = ?`, [id]);
    return r ? this.mapTask(r) : undefined;
  }

  async listTasks(runId: string): Promise<Task[]> {
    const rows = await this.db.all(`SELECT * FROM tasks WHERE run_id = ? ORDER BY created_at ASC`, [runId]);
    return rows.map((r) => this.mapTask(r));
  }

  /* -------------------------------- files -------------------------------- */

  private mapFile(r: Row): FileRecord {
    return {
      id: String(r.id),
      projectId: str(r.project_id),
      runId: str(r.run_id),
      name: String(r.name),
      mime: str(r.mime),
      size: num(r.size) ?? 0,
      path: String(r.path),
      text: str(r.text),
      createdAt: ts(r.created_at) ?? 0
    };
  }

  async createFile(input: { projectId?: string; runId?: string; name: string; mime?: string; size: number; path: string; text?: string }): Promise<FileRecord> {
    const id = newId('file');
    await this.db.run(
      `INSERT INTO files (id, project_id, run_id, name, mime, size, path, text, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [id, input.projectId ?? null, input.runId ?? null, input.name, input.mime ?? null, input.size, input.path, input.text ?? null, now()]
    );
    const r = await this.db.get(`SELECT * FROM files WHERE id = ?`, [id]);
    return this.mapFile(r!);
  }

  async getFile(id: string): Promise<FileRecord | undefined> {
    const r = await this.db.get(`SELECT * FROM files WHERE id = ?`, [id]);
    return r ? this.mapFile(r) : undefined;
  }

  async listFiles(projectId?: string): Promise<FileRecord[]> {
    const rows = projectId
      ? await this.db.all(`SELECT * FROM files WHERE project_id = ? ORDER BY created_at DESC`, [projectId])
      : await this.db.all(`SELECT * FROM files ORDER BY created_at DESC`);
    return rows.map((r) => this.mapFile(r));
  }

  async deleteFile(id: string): Promise<void> {
    await this.db.run(`DELETE FROM files WHERE id = ?`, [id]);
  }

  /* ------------------------------- settings ------------------------------ */

  async getSettings<T>(dflt: T): Promise<T> {
    const r = await this.db.get<{ data: string }>(`SELECT data FROM settings WHERE id = 1`);
    if (!r) return dflt;
    return jparse<T>(r.data, dflt);
  }

  async updateSettings<T>(data: T): Promise<void> {
    await this.db.run(
      `INSERT INTO settings (id, data) VALUES (1, ?)
       ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
      [JSON.stringify(data)]
    );
  }
}
