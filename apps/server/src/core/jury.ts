/**
 * Independent multi-perspective AI Jury.
 *
 * Inspired by the court-skill architecture: several reviewers assess the
 * SAME solution independently (each only sees the solution + objective,
 * never the other reviewers' conclusions), then a judge synthesizes all
 * reviews into a readiness decision. Critical issues block delivery —
 * majority voting is explicitly NOT used to overrule them.
 */
import type { Task, Run, Agent, ReviewIssue } from '../db/store';
import type { EngineContext } from './executor';
import { runTask, CancelledError } from './executor';
import { createLogger } from '../util/log';

const log = createLogger('jury');

export interface JuryPerspective {
  key: string;
  name: string;
  role: string;
  prompt: string;
}

export const JURY_PERSPECTIVES: JuryPerspective[] = [
  {
    key: 'technical',
    name: 'Technical Reviewer',
    role: 'code_reviewer',
    prompt:
      'You are the Technical Reviewer on an independent jury. Assess technical correctness, completeness, maintainability and feasibility. Identify concrete flaws, missing requirements and contradictions. Challenge assumptions.'
  },
  {
    key: 'security',
    name: 'Security Reviewer',
    role: 'security_auditor',
    prompt:
      'You are the Security Reviewer on an independent jury. Hunt for vulnerabilities, unsafe data handling, auth gaps and risky dependencies. Any critical security flaw must be flagged as CRITICAL — do not approve around it.'
  },
  {
    key: 'ux',
    name: 'User Experience Reviewer',
    role: 'uiux_designer',
    prompt:
      'You are the UX Reviewer on an independent jury. Judge usability, accessibility, clarity of the deliverable and whether a real user would succeed with it. Flag confusing or exclusionary design decisions.'
  },
  {
    key: 'business',
    name: 'Business Reviewer',
    role: 'project_manager',
    prompt:
      'You are the Business Reviewer on an independent jury. Judge whether the solution actually fulfils the objective, fits scope and constraints, and delivers stakeholder value. Flag missing acceptance criteria.'
  },
  {
    key: 'performance',
    name: 'Performance Reviewer',
    role: 'qa_engineer',
    prompt:
      'You are the Performance & Quality Reviewer on an independent jury. Look for scalability risks, inefficient implementations, missing tests and operational gaps (monitoring, failure modes).'
  },
  {
    key: 'critic',
    name: 'Independent Critic',
    role: 'reviewer',
    prompt:
      'You are the Independent Critic on a jury. Your job is to attack the solution from first principles: question the framing, hunt for overlooked edge cases and second-order effects nobody else raised. Be contrarian but specific.'
  }
];

export const JUDGE_ROLE = 'chief_orchestrator';

/** The judge sees all reviews (and only the reviews) and must decide readiness. */
export function buildJudgePrompt(objective: string, solution: string, reviews: Array<{ name: string; score?: number; summary?: string; issues: ReviewIssue[] }>): string {
  return [
    '## Jury Judge task',
    'You are the final judge of an AI jury. Six independent reviewers assessed the solution below WITHOUT seeing each other.',
    'Your job: synthesize their findings into ONE readiness decision.',
    '',
    '## Objective',
    objective.slice(0, 3000),
    '',
    '## Solution under review',
    solution.slice(0, 12000),
    '',
    '## Independent reviews',
    ...reviews.map(
      (r, i) =>
        `${i + 1}. **${r.name}** — score ${r.score ?? 'n/a'}/100\n   ${r.summary ?? ''}\n   Issues: ${r.issues.map((x) => `[${x.severity}] ${x.title}`).join('; ') || 'none'}`
    ),
    '',
    '## Decision rules',
    '- ANY issue marked CRITICAL (security or correctness) means the solution is NOT ready, regardless of other reviewers.',
    '- If reviewers disagree, weigh concrete evidence over counts — never majority-vote a critical issue away.',
    '- Respond with ONLY JSON: {"ready": true|false, "score": 0-100, "summary": "3-5 sentence synthesis", "mustFix": ["critical issue 1", ...]}',
    ''
  ].join('\n');
}

export function parseJudgeDecision(text: string): { ready: boolean; score: number; summary: string; mustFix: string[] } | undefined {
  const start = text.indexOf('{');
  if (start < 0) return undefined;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          const obj = JSON.parse(text.slice(start, i + 1)) as Record<string, unknown>;
          if (typeof obj.ready !== 'boolean') return undefined;
          return {
            ready: obj.ready,
            score: typeof obj.score === 'number' ? Math.max(0, Math.min(100, obj.score)) : 0,
            summary: typeof obj.summary === 'string' ? obj.summary : '',
            mustFix: Array.isArray(obj.mustFix) ? obj.mustFix.map(String).slice(0, 10) : []
          };
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

/** Reviewer output → structured issues + score (lenient JSON or bullet parsing). */
export function parseReviewerOutput(text: string): { score?: number; summary: string; issues: ReviewIssue[] } {
  const issues: ReviewIssue[] = [];
  let score: number | undefined;
  let summary = '';

  const json = (() => {
    const start = text.indexOf('{');
    if (start < 0) return undefined;
    try {
      // balanced extract
      let depth = 0, inStr = false, esc = false;
      for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) return JSON.parse(text.slice(start, i + 1)) as Record<string, unknown>;
        }
      }
    } catch {
      return undefined;
    }
    return undefined;
  })();

  if (json && typeof json === 'object') {
    if (typeof json.score === 'number') score = Math.max(0, Math.min(100, json.score));
    if (typeof json.summary === 'string') summary = json.summary;
    const raw = Array.isArray(json.issues) ? json.issues : [];
    for (const it of raw) {
      if (typeof it === 'string') issues.push({ severity: 'major', title: it.slice(0, 200) });
      else if (it && typeof it === 'object') {
        const o = it as Record<string, unknown>;
        const sev = String(o.severity ?? 'major').toLowerCase();
        issues.push({
          severity: sev === 'critical' || sev === 'blocker' ? 'critical' : sev === 'minor' ? 'minor' : 'major',
          title: String(o.title ?? o.title ?? 'issue').slice(0, 200),
          detail: o.detail ? String(o.detail).slice(0, 1000) : undefined
        });
      }
    }
  }

  // Fallback: pull severity-tagged bullet lines and a VERDICT/score line.
  if (!issues.length) {
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*(?:[-*]|\d+\.)\s*\[?(critical|blocker|major|minor)\]?\s*[:—-]?\s*(.{5,200})/i);
      if (m) {
        const sev = m[1].toLowerCase();
        issues.push({
          severity: sev === 'critical' || sev === 'blocker' ? 'critical' : sev === 'minor' ? 'minor' : 'major',
          title: m[2].trim()
        });
      }
    }
  }
  if (score === undefined) {
    const sm = text.match(/score:?\s*(\d{1,3})\s*\/?\s*100/i);
    if (sm) score = Math.max(0, Math.min(100, Number(sm[1])));
  }
  if (!summary) {
    summary = text.split('\n').filter((l) => l.trim() && !/^\s*[-*]/.test(l)).slice(0, 2).join(' ').slice(0, 500);
  }
  return { score, summary, issues };
}

export interface JuryOutcome {
  ready: boolean;
  score: number;
  summary: string;
  mustFix: string[];
  criticalCount: number;
}

/**
 * Run the jury inside an existing run: spawns independent reviewer tasks
 * (no dependencies between them), then a judge task that depends on all.
 * Returns the parsed decision. Tasks are persisted like normal tasks so the
 * live workflow graph shows them.
 */
export async function runJury(params: {
  run: Run;
  objective: string;
  solution: string;
  team: { id: string; agents: Agent[] };
  ctx: EngineContext;
  signal: AbortSignal;
  existingReviews?: Array<{ name: string; score?: number; summary?: string; issues: ReviewIssue[] }>;
}): Promise<JuryOutcome> {
  const { run, objective, solution, team, ctx, signal } = params;
  const { store, events } = ctx;

  // Fresh jury each time (re-jury after a revision replaces old reviews).
  await store.deleteReviews(run.id);
  const priorJuryKeys = (await store.listTasks(run.id)).filter((t) => t.key.startsWith('jury_')).map((t) => t.key);
  if (priorJuryKeys.length) await store.deleteTasks(run.id, priorJuryKeys);

  const reviews: Array<{ name: string; score?: number; summary?: string; issues: ReviewIssue[] }> = [];
  const reviewTasks: Task[] = [];

  /* Phase A — independent assessments, all in parallel, zero cross-talk. */
  for (const p of JURY_PERSPECTIVES) {
    const agent = team.agents.find((a) => a.role === p.role) ?? team.agents[0];
    const task = await store.createTask({
      runId: run.id,
      agentId: agent?.id,
      agentName: p.name,
      role: p.role as Task['role'],
      key: `jury_${p.key}`,
      title: `Jury: ${p.name}`,
      description: `${p.prompt} Score 0-100 and list issues with severities. This assessment is independent — you cannot see other reviewers.`,
      dependsOn: [],
      status: 'pending'
    });
    await events.emitTask(run.id, task);
    reviewTasks.push(task);
  }

  await Promise.all(
    reviewTasks.map(async (task, i) => {
      const p = JURY_PERSPECTIVES[i];
      const agent = team.agents.find((a) => a.role === p.role) ?? team.agents[0];
      if (signal.aborted) throw new CancelledError();
      try {
        await runTask({
          run,
          task,
          agent,
          objective,
          upstream: [],
          memoryContext: '',
          files: [],
          ctx,
          signal,
          juryMode: [
            p.prompt,
            '',
            '## Objective',
            objective.slice(0, 3000),
            '',
            '## Solution under review',
            solution.slice(0, 12000),
            '',
            'Respond with ONLY JSON: {"score": 0-100, "summary": "...", "issues": [{"severity": "critical|major|minor", "title": "...", "detail": "..."}]}',
            'End with a single line: VERDICT: approve  (only if there are no critical issues) or VERDICT: revise'
          ].join('\n')
        });
        const done = (await store.getTask(task.id))!;
        const parsed = parseReviewerOutput(done.output ?? '');
        reviews.push({ name: p.name, score: parsed.score, summary: parsed.summary, issues: parsed.issues });
        await store.addReview({
          runId: run.id,
          reviewerKey: p.key,
          reviewerName: p.name,
          perspective: p.prompt.slice(0, 300),
          score: parsed.score,
          verdict: parsed.issues.some((x) => x.severity === 'critical') ? 'block' : 'pass',
          issues: parsed.issues,
          summary: parsed.summary,
          taskId: task.id
        });
        await events.emitTask(run.id, done);
      } catch (e) {
        if (e instanceof CancelledError || signal.aborted) throw e;
        log.warn(`jury reviewer ${p.key} failed: ${(e as Error).message}`);
        reviews.push({ name: p.name, summary: `Reviewer failed: ${(e as Error).message}`, issues: [] });
      }
    })
  );

  /* Phase B — the judge synthesizes (sees reviews, not the deliberation). */
  const judgeAgent =
    team.agents.find((a) => a.role === 'chief_orchestrator') ??
    team.agents.find((a) => a.role === 'planner') ??
    team.agents[0];
  const judgeTask = await store.createTask({
    runId: run.id,
    agentId: judgeAgent?.id,
    agentName: 'Jury Judge',
    role: JUDGE_ROLE as Task['role'],
    key: 'jury_judge',
    title: 'Jury: judge decision',
    description: 'Synthesize the six independent reviews into a readiness decision.',
    dependsOn: reviewTasks.map((t) => t.key),
    status: 'pending'
  });
  await events.emitTask(run.id, judgeTask);

  const criticalCount = reviews.reduce((n, r) => n + r.issues.filter((x) => x.severity === 'critical').length, 0);

  let outcome: JuryOutcome;
  try {
    await runTask({
      run,
      task: judgeTask,
      agent: judgeAgent,
      objective,
      upstream: reviewTasks.map((t) => ({ ...t, status: 'done' as const, output: formatReviewForJudge(reviews, JURY_PERSPECTIVES[reviewTasks.indexOf(t)]?.name ?? t.agentName ?? '') })),
      memoryContext: '',
      files: [],
      ctx,
      signal,
      juryMode: buildJudgePrompt(objective, solution, reviews)
    });
    const done = (await store.getTask(judgeTask.id))!;
    const decision = parseJudgeDecision(done.output ?? '');
    // Critical issues always win — even if the judge says ready.
    const ready = decision ? decision.ready && criticalCount === 0 : criticalCount === 0;
    outcome = {
      ready,
      score: decision?.score ?? Math.round(reviews.reduce((s, r) => s + (r.score ?? 50), 0) / Math.max(1, reviews.length)),
      summary: decision?.summary ?? 'Judge output could not be parsed; falling back to critical-issue rule.',
      mustFix: decision?.mustFix ?? reviews.flatMap((r) => r.issues.filter((x) => x.severity === 'critical').map((x) => x.title)),
      criticalCount
    };
    await store.addReview({
      runId: run.id,
      reviewerKey: 'judge',
      reviewerName: 'Jury Judge',
      perspective: 'synthesis',
      score: outcome.score,
      verdict: outcome.ready ? 'ready' : 'blocked',
      issues: outcome.mustFix.map((t) => ({ severity: 'critical' as const, title: t })),
      summary: outcome.summary,
      taskId: judgeTask.id
    });
    await store.updateTask(judgeTask.id, { verdict: outcome.ready ? 'approve' : 'revise' });
    await events.emitTask(run.id, (await store.getTask(judgeTask.id))!);
  } catch (e) {
    if (e instanceof CancelledError || signal.aborted) throw e;
    log.warn(`jury judge failed: ${(e as Error).message}`);
    // Judge failure with critical findings still blocks.
    outcome = {
      ready: criticalCount === 0,
      score: Math.round(reviews.reduce((s, r) => s + (r.score ?? 50), 0) / Math.max(1, reviews.length)),
      summary: `Judge failed: ${(e as Error).message}`,
      mustFix: reviews.flatMap((r) => r.issues.filter((x) => x.severity === 'critical').map((x) => x.title)),
      criticalCount
    };
  }

  await store.notify({
    kind: 'jury',
    title: outcome.ready ? 'AI Jury: solution ready' : 'AI Jury: delivery blocked',
    body: outcome.summary.slice(0, 300),
    runId: run.id,
    projectId: run.projectId
  });
  ctx.events.emitNotification?.((await store.listNotifications({ limit: 1 }))[0]);
  return outcome;
}

function formatReviewForJudge(reviews: Array<{ name: string; score?: number; summary?: string; issues: ReviewIssue[] }>, name: string): string {
  const r = reviews.find((x) => x.name === name);
  if (!r) return '';
  return `## Review by ${r.name}\nScore: ${r.score ?? 'n/a'}/100\n${r.summary ?? ''}\nIssues:\n${r.issues.map((i) => `- [${i.severity}] ${i.title}${i.detail ? ` — ${i.detail}` : ''}`).join('\n') || '- none'}`;
}
