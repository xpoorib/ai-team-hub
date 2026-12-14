/**
 * Conservative model capability registry + task-aware model selection.
 *
 * Honesty rule: a capability is only reported when it is either
 *  - `registry`: a documented fact we maintain here, or
 *  - `declared`:  the user/provider explicitly declared it for this model.
 * Anything else is `unknown` — we never advertise unverified features.
 */

export type Capability = 'reasoning' | 'coding' | 'vision' | 'longContext' | 'fast' | 'cheap' | 'jsonMode' | 'webSearch';

export interface ModelCapabilities {
  model: string;
  capabilities: Capability[];
  contextWindow?: number;
  source: 'registry' | 'declared' | 'unknown';
}

interface RegistryEntry {
  pattern: RegExp;
  capabilities: Capability[];
  contextWindow?: number;
}

/**
 * Curated, documented capability facts. Patterns are intentionally narrow —
 * when unsure we return `unknown` rather than guess.
 */
const REGISTRY: RegistryEntry[] = [
  { pattern: /^gpt-4o(-mini)?$/, capabilities: ['vision', 'coding', 'jsonMode'], contextWindow: 128000 },
  { pattern: /^gpt-4\.1/, capabilities: ['vision', 'coding', 'jsonMode', 'longContext'], contextWindow: 1000000 },
  { pattern: /^o3(-mini)?$/, capabilities: ['reasoning', 'coding', 'vision'], contextWindow: 200000 },
  { pattern: /^claude-3(-\d+)?-(opus|sonnet|haiku)/, capabilities: ['reasoning', 'coding', 'vision', 'longContext'], contextWindow: 200000 },
  { pattern: /^claude-(opus|sonnet|haiku)-\d/, capabilities: ['reasoning', 'coding', 'vision', 'longContext'], contextWindow: 200000 },
  { pattern: /^gemini-2\.0-flash/, capabilities: ['vision', 'fast', 'jsonMode'], contextWindow: 1000000 },
  { pattern: /^gemini-1\.5-(pro|flash)/, capabilities: ['vision', 'longContext'], contextWindow: 2000000 },
  { pattern: /^gemini-2\.5-(pro|flash)/, capabilities: ['reasoning', 'vision', 'longContext'], contextWindow: 1000000 },
  { pattern: /^deepseek-r1/, capabilities: ['reasoning', 'coding'], contextWindow: 64000 },
  { pattern: /^deepseek-chat|^deepseek-v\d/, capabilities: ['coding', 'cheap'], contextWindow: 64000 },
  { pattern: /^llama-3\.3-70b/, capabilities: ['coding', 'fast'], contextWindow: 128000 },
  { pattern: /^llama-3\.1-8b/, capabilities: ['fast', 'cheap'], contextWindow: 128000 },
  { pattern: /^qwen2\.5-coder/, capabilities: ['coding'], contextWindow: 32000 },
  { pattern: /^mistral-large|^mistral-small|^mixtral/, capabilities: ['coding', 'jsonMode'], contextWindow: 32000 },
  { pattern: /^sonar(-pro|-reasoning)?$/, capabilities: ['webSearch', 'reasoning'], contextWindow: 128000 },
  { pattern: /r1$|reasoner/i, capabilities: ['reasoning'] },
  { pattern: /coder/i, capabilities: ['coding'] },
  { pattern: /vision|-vl/i, capabilities: ['vision'] }
];

/** Task types the router knows how to score. */
export type TaskType =
  | 'plan' | 'research' | 'code' | 'design' | 'review' | 'write'
  | 'security' | 'qa' | 'analysis' | 'android' | 'creative' | 'deploy' | 'general';

/** Preferred capabilities per task type (ordered by importance). */
const TASK_PREFERENCES: Record<TaskType, Capability[]> = {
  plan: ['reasoning', 'longContext'],
  research: ['webSearch', 'longContext', 'reasoning'],
  code: ['coding', 'reasoning'],
  design: ['vision', 'coding'],
  review: ['reasoning', 'coding'],
  write: ['reasoning', 'longContext'],
  security: ['reasoning', 'coding'],
  qa: ['coding', 'reasoning'],
  analysis: ['reasoning', 'coding'],
  android: ['coding', 'reasoning'],
  creative: ['vision', 'reasoning'],
  deploy: ['coding'],
  general: ['reasoning']
};

export function capabilitiesFor(model: string, declared?: string[]): ModelCapabilities {
  if (declared?.length) {
    return { model, capabilities: declared as Capability[], source: 'declared' };
  }
  for (const entry of REGISTRY) {
    if (entry.pattern.test(model)) {
      return { model, capabilities: entry.capabilities, contextWindow: entry.contextWindow, source: 'registry' };
    }
  }
  return { model, capabilities: [], source: 'unknown' };
}

/** Roles → task types for routing. */
export function taskTypeForRole(role: string): TaskType {
  switch (role) {
    case 'chief_orchestrator': case 'planner': case 'project_manager': return 'plan';
    case 'researcher': case 'fact_checker': return 'research';
    case 'coder': case 'software_architect': case 'frontend_developer': case 'backend_developer':
    case 'database_engineer': case 'deployment_engineer': return 'code';
    case 'android_developer': return 'android';
    case 'uiux_designer': case 'designer': case 'creative_agent': return 'design';
    case 'reviewer': case 'code_reviewer': return 'review';
    case 'security_auditor': return 'security';
    case 'qa_engineer': return 'qa';
    case 'data_analyst': return 'analysis';
    case 'technical_writer': case 'writer': return 'write';
    default: return 'general';
  }
}

export interface ModelCandidate {
  model: string;
  /** 0 = free/local, otherwise USD per 1M tokens (input, output). */
  costIn: number;
  costOut: number;
  latencyClass?: 'fast' | 'normal' | 'slow';
}

export interface SelectionResult {
  model: string;
  score: number;
  reasons: string[];
}

/**
 * Rank candidate models for a task type. Pure function — used by the engine
 * when an agent has no explicit model, and exposed via API for transparency.
 */
export function selectModel(taskType: TaskType, candidates: ModelCandidate[], opts?: { preferLocal?: boolean; budgetPerTaskUsd?: number }): SelectionResult | undefined {
  if (!candidates.length) return undefined;
  const prefs = TASK_PREFERENCES[taskType] ?? TASK_PREFERENCES.general;
  const scored = candidates.map((c) => {
    const caps = capabilitiesFor(c.model);
    const reasons: string[] = [];
    let score = 0;
    prefs.forEach((cap, i) => {
      if (caps.capabilities.includes(cap)) {
        score += (prefs.length - i) * 10;
        reasons.push(cap);
      }
    });
    if (caps.source === 'unknown') score -= 5;
    // cost shaping: cheaper is better, but never at the price of a wanted capability
    const costPenalty = Math.min(30, (c.costIn + c.costOut) / 10);
    score -= costPenalty;
    if (costPenalty > 0) reasons.push(`cost ${c.costIn}/${c.costOut} per 1M`);
    if (c.latencyClass === 'fast') score += 4;
    if (opts?.preferLocal && c.costIn === 0 && c.costOut === 0) {
      score += 12;
      reasons.push('local');
    }
    if (opts?.budgetPerTaskUsd !== undefined && c.costIn > opts.budgetPerTaskUsd * 1000) score -= 50;
    return { model: c.model, score, reasons };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0];
}
