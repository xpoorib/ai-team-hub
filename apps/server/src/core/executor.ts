import type { Store, Agent, Task, Run, Provider, FileRecord, Team, ToolTraceEntry, AgentRole } from '../db/store';
import { ROLES, equivalentRoles } from './roles';
import { createAdapter } from './adapters';
import type { ToolRegistry } from './tools';
import { filesContext } from './tools';
import { estimateTokens } from './pricing';
import { ProviderError, type AdapterProviderConfig, type ChatMessage, type LlmAdapter } from './types';
import type { HubEventEmitter } from '../ws';
import { redactPii } from '../util/redact';
import type { HubSettings } from '../services/settings';
import { config } from '../config';
import { computeCost, lookupPrice } from './pricing';
import { selectModel, taskTypeForRole, capabilitiesFor } from './router';
import { unsealHeaders } from '../util/crypto';

export interface EngineContext {
  store: Store;
  events: HubEventEmitter;
  tools: ToolRegistry;
  settings: HubSettings;
  providers: Provider[];
  localOnly: boolean;
  redactPiiEnabled: boolean;
  searchProvider: string;
  searchKeys: { tavily?: string; brave?: string };
}

export class CancelledError extends Error {
  constructor() {
    super('Run cancelled');
    this.name = 'CancelledError';
  }
}

/* ------------------------------ helpers ---------------------------------- */

export function adapterConfigFor(provider: Provider, apiKey: string | undefined): AdapterProviderConfig {
  return {
    id: provider.id,
    name: provider.name,
    kind: provider.kind,
    baseUrl: provider.baseUrl,
    apiKey,
    // Sealed session headers are decrypted here — server-side only.
    headers: unsealHeaders(provider.headers, config.appSecret),
    oauth: provider.oauth
  };
}

export function providerChain(agent: Agent | undefined, providers: Provider[], localOnly: boolean, allowMock: boolean): Provider[] {
  const eligible = providers.filter((p) => p.enabled && (p.kind === 'mock' ? allowMock : localOnly ? p.local : true));
  const primary = agent?.providerId ? eligible.find((p) => p.id === agent.providerId) : undefined;
  const rest = eligible.filter((p) => p.id !== primary?.id && p.kind !== 'mock');
  const mock = eligible.find((p) => p.kind === 'mock' && p.id !== primary?.id);
  // primary first, then other real providers, then the mock provider as last resort
  const chain = [...(primary ? [primary] : []), ...rest, ...(mock ? [mock] : [])].slice(0, 4);
  return chain;
}

/**
 * Pick the model for a task: an agent's explicit model wins, otherwise the
 * selection engine ranks the provider's models for the task type.
 */
export function chooseModel(agent: Agent | undefined, provider: Provider, role: string): string {
  if (agent?.model) return agent.model;
  const taskType = taskTypeForRole(role);
  const candidates = (provider.models.length ? provider.models : [provider.defaultModel].filter(Boolean) as string[]).map((m) => {
    const price = provider.priceOverride?.[m] ?? lookupPrice(m) ?? { input: 0, output: 0 };
    const caps = capabilitiesFor(m);
    return {
      model: m,
      costIn: price.input,
      costOut: price.output,
      latencyClass: caps.capabilities.includes('fast') ? ('fast' as const) : ('normal' as const)
    };
  });
  const best = selectModel(taskType, candidates, { preferLocal: provider.local });
  return best?.model ?? provider.defaultModel ?? provider.models[0] ?? 'default';
}

export function resolveAgent(role: string, team: Team, agents: Agent[]): Agent | undefined {
  const exact = agents.find((a) => a.role === role && a.providerId) ?? agents.find((a) => a.role === role);
  if (exact) return exact;
  // Role equivalence: e.g. code_reviewer ↔ reviewer, technical_writer ↔ writer.
  for (const alt of equivalentRoles(role as AgentRole)) {
    if (alt === role) continue;
    const match = agents.find((a) => a.role === alt && a.providerId) ?? agents.find((a) => a.role === alt);
    if (match) return match;
  }
  if (role === 'writer' || role === 'technical_writer') return agents[0];
  return undefined;
}

function estimateInputTokens(messages: ChatMessage[]): number {
  return Math.max(1, Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4));
}

export interface StreamOutcome {
  text: string;
  usage: { inputTokens: number; outputTokens: number };
}

export async function streamCompletion(
  adapter: LlmAdapter,
  req: { messages: ChatMessage[]; model: string; temperature?: number; maxTokens?: number; signal?: AbortSignal },
  onChunk?: (text: string) => void
): Promise<StreamOutcome> {
  let text = '';
  let usage: { inputTokens: number; outputTokens: number } | undefined;
  for await (const delta of adapter.stream(req)) {
    if (delta.text) {
      text += delta.text;
      onChunk?.(delta.text);
    }
    if (delta.usage) usage = delta.usage;
  }
  return {
    text,
    usage: usage ?? {
      inputTokens: estimateInputTokens(req.messages),
      outputTokens: estimateTokens(text).inputTokens
    }
  };
}

function isRetriable(e: unknown): boolean {
  if (e instanceof ProviderError) return e.kind === 'rate_limit' || e.kind === 'server' || e.kind === 'network';
  return false;
}

/* --------------------------- task execution ------------------------------ */

export interface RunTaskParams {
  run: Run;
  task: Task;
  agent?: Agent;
  objective: string;
  upstream: Task[];
  memoryContext: string;
  files: FileRecord[];
  ctx: EngineContext;
  signal: AbortSignal;
  /** When set, this task is the planner and must produce a plan JSON. */
  planner?: { team: Team };
  extraFeedback?: string;
  /** When set, the prompt is replaced by this jury instruction (reviewers/judge). */
  juryMode?: string;
}

const TOOL_CALL_RE = /^[\s\S]{0,2000}$/;

export function parseToolCall(text: string): { tool: string; args: Record<string, unknown> } | undefined {
  const cleaned = text.trim().replace(/^```(?:json)?/m, '').replace(/```$/m, '').trim();
  if (!cleaned.startsWith('{') || !cleaned.endsWith('}')) return undefined;
  if (!TOOL_CALL_RE.test(cleaned)) return undefined;
  try {
    const obj = JSON.parse(cleaned);
    if (obj && typeof obj.tool === 'string') {
      return { tool: obj.tool, args: typeof obj.args === 'object' && obj.args ? obj.args : {} };
    }
  } catch {
    /* not a tool call */
  }
  return undefined;
}

/**
 * Executes one task: builds context, streams from the best available provider,
 * handles tool loops, retries, provider failover and cost accounting.
 */
export async function runTask(params: RunTaskParams): Promise<{ output: string; verdict?: string; usage: { inputTokens: number; outputTokens: number }; cost: number; toolTrace: ToolTraceEntry[]; providerId?: string; providerName?: string; model?: string }> {
  const { run, task, agent, objective, upstream, memoryContext, files, ctx, signal } = params;
  const store = ctx.store;
  const trace: ToolTraceEntry[] = [];

  const chain = providerChain(agent, ctx.providers, ctx.localOnly, true);
  if (!chain.length) {
    throw new Error('No enabled provider available. Add a provider (API key or the built-in Mock) in the Providers page.');
  }

  const role = task.role;
  const roleMeta = ROLES[role];
  const enabledTools = [...new Set(agent?.tools ?? roleMeta.defaultTools)].filter((t) => ctx.tools.names().includes(t));

  const systemParts = [
    agent?.systemPrompt?.trim() || roleMeta.defaultPrompt,
    '## Your role: ' + role
  ];
  if (params.planner) {
    // planner system prompt comes from buildPlannerMessages; keep base short
  }

  const userParts: string[] = [];
  if (params.juryMode) {
    // Jury members receive ONLY the prompt + solution context — never other
    // reviewers' outputs (independence guarantee).
    userParts.push(params.juryMode);
  } else {
    userParts.push(`## Objective\n${objective}`);
    if (memoryContext) userParts.push(`## Shared project memory (for context)\n${memoryContext}`);
    userParts.push(`## Your role: ${role}\nAgent: ${agent?.name ?? task.agentName ?? role}`);
    const filesCtx = filesContext(files);
    if (filesCtx) userParts.push(filesCtx);
    const inboxCtx = await ctx.tools.inbox(run.id, role, agent?.name ?? task.agentName).catch(() => '');
    if (inboxCtx) userParts.push(inboxCtx);
    userParts.push(`## Task\nTitle: ${task.title}\n${task.description ?? ''}`);
    if (params.extraFeedback) userParts.push(`## Reviewer feedback to address\n${params.extraFeedback}`);
    for (const up of upstream) {
      if (up.status === 'done' && up.output) {
        userParts.push(`## Output from ${up.title} (${up.role})\n${up.output.slice(0, 6000)}`);
      }
    }
    if (enabledTools.length) {
      userParts.push(ctx.tools.protocolPrompt(enabledTools));
    }
    userParts.push('Respond with your complete answer now.');
  }

  let messages: ChatMessage[] = [{ role: 'system', content: systemParts.join('\n\n') }];
  const userContent = ctx.redactPiiEnabled ? redactPii(userParts.join('\n\n')).text : userParts.join('\n\n');
  messages.push({ role: 'user', content: userContent });

  const maxAttempts = Math.max(1, config.maxAttemptsPerTask);
  let totalUsage = { inputTokens: 0, outputTokens: 0 };
  let totalCost = 0;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal.aborted) throw new CancelledError();
    const provider = chain[Math.min(attempt - 1, chain.length - 1)];
    const adapter = createAdapter(adapterConfigFor(provider, undefined));
    const chosenModel = chooseModel(agent, provider, role);
    await store.updateTask(task.id, {
      providerId: provider.id,
      providerName: provider.name,
      model: chosenModel,
      status: 'running',
      attempts: attempt,
      startedAt: Date.now(),
      toolTrace: trace.slice()
    });
    ctx.events.emitTask(run.id, (await store.getTask(task.id))!);

    try {
      const model = chosenModel;
      let roundOutput = '';
      let round = 0;
      for (;;) {
        round++;
        const res = await streamCompletion(adapter, {
          messages,
          model,
          temperature: agent?.temperature ?? 0.4,
          maxTokens: params.planner ? 1600 : 2048,
          signal
        }, (chunk) => {
          ctx.events.emitChunk(run.id, task.id, chunk);
        });
        totalUsage.inputTokens += res.usage.inputTokens;
        totalUsage.outputTokens += res.usage.outputTokens;
        roundOutput = res.text;
        if (signal.aborted) throw new CancelledError();

        const call = round <= 3 ? parseToolCall(roundOutput) : undefined;
        if (call) {
          const result = await ctx.tools.execute(call, trace, {
            runId: run.id,
            projectId: run.projectId,
            agentId: agent?.id,
            agentName: agent?.name ?? task.agentName,
            agentRole: role
          });
          ctx.events.emitTool(run.id, task.id, trace[trace.length - 1]);
          await store.updateTask(task.id, { toolTrace: trace.slice() });
          messages = [
            ...messages,
            { role: 'assistant', content: roundOutput },
            { role: 'user', content: `TOOL_RESULT for "${call.tool}":\n${result.result}\n\nContinue with your answer using this result.` }
          ];
          continue;
        }
        break;
      }

      const usage2 = totalUsage;
      const cost = computeCost(usage2, model, provider.priceOverride);
      await store.updateTask(task.id, {
        status: 'done',
        output: roundOutput,
        usage: usage2,
        cost,
        finishedAt: Date.now(),
        toolTrace: trace.slice(),
        attempts: attempt,
        verdict: isReviewRole(role) ? parseVerdict(roundOutput) : undefined
      });
      return {
        output: roundOutput,
        verdict: isReviewRole(role) ? parseVerdict(roundOutput) : undefined,
        usage: usage2,
        cost,
        toolTrace: trace,
        providerId: provider.id,
        providerName: provider.name,
        model
      };
    } catch (e) {
      if (signal.aborted || (e as Error).name === 'CancelledError') throw new CancelledError();
      lastError = e;
      await store.updateTask(task.id, { attempts: attempt });
      ctx.events.emitTask(run.id, (await store.getTask(task.id))!);
      if (attempt >= maxAttempts || !isRetriable(e)) {
        break;
      }
      const retryAfter = (e as ProviderError).retryAfterMs;
      if (retryAfter && retryAfter > 0 && retryAfter < 15_000) {
        await sleep(retryAfter);
      } else {
        await sleep(400 * attempt);
      }
    }
  }

  const message = lastError instanceof Error ? lastError.message : String(lastError);
  await store.updateTask(task.id, {
    status: 'failed',
    error: message,
    finishedAt: Date.now(),
    toolTrace: trace.slice()
  });
  ctx.events.emitTask(run.id, (await store.getTask(task.id))!);
  throw lastError instanceof Error ? lastError : new Error(message);
}

/** Roles whose output may carry a VERDICT line driving revision passes. */
export function isReviewRole(role: string): boolean {
  return ['reviewer', 'code_reviewer', 'security_auditor', 'qa_engineer', 'fact_checker'].includes(role);
}

export function parseVerdict(text: string): string | undefined {
  const m = text.match(/VERDICT:\s*(approve|approved|revise|revision)/i);
  if (!m) return undefined;
  return /approve/i.test(m[1]) ? 'approve' : 'revise';
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export { buildPlannerMessages, heuristicPlan, computeWaves, parsePlan } from './planner';
export type { PlanSpec } from './types';
