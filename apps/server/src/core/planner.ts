import { z } from 'zod';
import type { PlanSpec } from './types';
import type { Agent, AgentRole } from '../db/store';
import { ROLE_ORDER } from './roles';

const planTaskSchema = z.object({
  key: z.string().min(1).max(16),
  title: z.string().min(1).max(140),
  description: z.string().max(2000).default(''),
  role: z.enum(['planner', 'researcher', 'fact_checker', 'coder', 'reviewer', 'designer', 'writer']),
  dependsOn: z.array(z.string().max(16)).max(12).default([]),
  tools: z.array(z.string().max(32)).max(8).optional()
});

const planSchema = z.object({
  tasks: z.array(planTaskSchema).min(1).max(12),
  strategy: z.string().max(500).optional()
});

export function buildPlannerMessages(objective: string, agents: Agent[], memoryContext: string): Array<{ role: 'system' | 'user'; content: string }> {
  const roster = agents
    .map((a) => `- ${a.name} — role: ${a.role}${a.tools?.length ? `, tools: ${a.tools.join('/')}` : ''}`)
    .join('\n');
  const roles = agents.map((a) => a.role).join(', ');
  const system = [
    'You are the Planner of a collaborative AI team.',
    'Decompose the user objective into 3-6 focused subtasks and assign each to the best-suited teammate.',
    'Respond with ONLY a JSON object, no markdown fences, matching exactly:',
    '{"strategy": "one sentence", "tasks": [{"key": "t1", "title": "short imperative title", "description": "what to do and what good looks like", "role": "<one of the listed roles>", "dependsOn": ["keys of tasks that must finish first"], "tools": ["optional tool names"]}]}',
    'Rules:',
    '- Use only these roles: ' + roles + '.',
    '- task keys are t1, t2, … dependsOn entries must reference existing keys, no cycles.',
    '- Research/verification tasks come first; a synthesis task (writer) last, depending on the others.',
    '- Prefer parallelizable independent tasks over a strict chain.'
  ].join('\n');
  const user = [
    '## Objective',
    objective,
    memoryContext,
    '',
    '## Your team',
    roster,
    '',
    `TEAM_ROLES: ${roles}`,
    '',
    'Produce the JSON plan now.'
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

/** Parse and validate a planner response. Returns undefined when unusable. */
export function parsePlan(text: string): PlanSpec | undefined {
  const json = extractJson(text);
  if (!json) return undefined;
  const parsed = planSchema.safeParse(json);
  if (!parsed.success) return undefined;
  const spec = parsed.data as PlanSpec;
  const keys = new Set(spec.tasks.map((t) => t.key));
  for (const t of spec.tasks) {
    if (t.dependsOn.some((d) => !keys.has(d) || d === t.key)) return undefined;
    t.dependsOn = t.dependsOn.filter((d) => keys.has(d) && d !== t.key);
  }
  if (hasCycle(spec.tasks)) return undefined;
  return spec;
}

/** Extract the first balanced JSON object from a possibly chatty response. */
export function extractJson(text: string): Record<string, unknown> | undefined {
  const cleaned = text.replace(/```(?:json)?/g, '').trim();
  const start = cleaned.indexOf('{');
  if (start < 0) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(cleaned.slice(start, i + 1));
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

function hasCycle(tasks: Array<{ key: string; dependsOn: string[] }>): boolean {
  const state = new Map<string, 0 | 1 | 2>();
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const visit = (key: string): boolean => {
    const s = state.get(key);
    if (s === 1) return true;
    if (s === 2) return false;
    state.set(key, 1);
    const t = byKey.get(key);
    if (t && t.dependsOn.some((d) => byKey.has(d) && visit(d))) return true;
    state.set(key, 2);
    return false;
  };
  return tasks.some((t) => visit(t.key));
}

/**
 * Deterministic fallback plan when the planner output is unusable:
 * one task per available role in a sensible fixed order.
 */
export function heuristicPlan(agents: Agent[]): PlanSpec {
  const roles = agents.map((a) => a.role);
  const order = ROLE_ORDER.filter((r) => r !== 'planner' && roles.includes(r));
  const tasks = order.map((role, i) => ({
    key: `t${i + 1}`,
    title: defaultTitleFor(role),
    description: `Handled by the ${role} agent.`,
    role: role as AgentRole,
    dependsOn: i === 0 ? [] : [`t${i}`],
    tools: []
  }));
  return { tasks, strategy: 'Heuristic sequential plan (planner output was not valid JSON).' };
}

function defaultTitleFor(role: AgentRole): string {
  switch (role) {
    case 'researcher':
      return 'Research the objective';
    case 'fact_checker':
      return 'Verify the research findings';
    case 'coder':
      return 'Implement the solution';
    case 'designer':
      return 'Design the solution';
    case 'reviewer':
      return 'Review all outputs';
    case 'writer':
      return 'Synthesize the final deliverable';
    default:
      return `Handle the ${role} workstream`;
  }
}

/** Topological wave grouping: wave[i] tasks can run concurrently. */
export function computeWaves(tasks: Array<{ key: string; dependsOn: string[] }>): string[][] {
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const done = new Set<string>();
  const waves: string[][] = [];
  let remaining = tasks.map((t) => t.key);
  while (remaining.length) {
    const wave = remaining.filter((k) => {
      const t = byKey.get(k)!;
      return t.dependsOn.every((d) => !byKey.has(d) || done.has(d));
    });
    if (!wave.length) {
      // cyclic or dangling deps — flush the rest to avoid deadlock
      waves.push(remaining);
      break;
    }
    waves.push(wave);
    wave.forEach((k) => done.add(k));
    remaining = remaining.filter((k) => !done.has(k));
  }
  return waves;
}
