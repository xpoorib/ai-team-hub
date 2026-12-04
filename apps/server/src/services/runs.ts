import type { Store, Run, Task } from '../db/store';
import { createLogger } from '../util/log';
import type { Orchestrator } from '../core/engine';
import type { RunQueue } from '../queue';
import { roleLabel } from '../core/roles';

const log = createLogger('runs');

export class RunService {
  constructor(
    private store: Store,
    private orchestrator: Orchestrator,
    private queue: RunQueue
  ) {}

  startWorkers(): void {
    this.queue.start(async (runId) => {
      await this.orchestrator.executeRun(runId);
    });
  }

  /** Queue a run for execution (used by tests and the API). */
  async enqueue(runId: string): Promise<void> {
    await this.queue.enqueue(runId);
  }

  async create(input: {
    projectId?: string;
    teamId?: string;
    kind?: 'team' | 'compare';
    title?: string;
    prompt: string;
    mode?: 'sequential' | 'parallel';
    options?: Run['options'];
  }): Promise<Run> {
    const run = await this.store.createRun(input);
    await this.queue.enqueue(run.id);
    log.info(`run ${run.id} queued (${input.kind ?? 'team'})`);
    return run;
  }

  async cancel(runId: string): Promise<{ ok: boolean; message: string }> {
    const run = await this.store.getRun(runId);
    if (!run) return { ok: false, message: 'Run not found' };
    if (['completed', 'failed', 'cancelled'].includes(run.status)) {
      return { ok: false, message: `Run already ${run.status}` };
    }
    const aborted = this.orchestrator.cancel(runId);
    if (!aborted) {
      await this.store.updateRun(runId, { status: 'cancelled', finishedAt: Date.now() });
    }
    return { ok: true, message: 'Cancellation requested' };
  }

  async detail(runId: string): Promise<{ run: Run; tasks: Task[] } | undefined> {
    const run = await this.store.getRun(runId);
    if (!run) return undefined;
    const tasks = await this.store.listTasks(runId);
    return { run, tasks };
  }
}

/* --------------------------------- export -------------------------------- */

export function buildMarkdown(run: Run, tasks: Task[], teamName?: string): string {
  const lines: string[] = [];
  lines.push(`# ${run.title ?? 'AI Team Run'}`);
  lines.push('');
  lines.push(`- **Run ID:** \`${run.id}\``);
  if (teamName) lines.push(`- **Team:** ${teamName}`);
  lines.push(`- **Mode:** ${run.mode}`);
  lines.push(`- **Status:** ${run.status}`);
  if (run.usage) {
    lines.push(`- **Tokens:** ${run.usage.inputTokens.toLocaleString()} in / ${run.usage.outputTokens.toLocaleString()} out`);
  }
  lines.push(`- **Cost:** $${(run.cost ?? 0).toFixed(4)}`);
  lines.push('');
  lines.push('## Prompt');
  lines.push('');
  lines.push(run.prompt);
  lines.push('');
  if (run.kind === 'team') {
    lines.push('## Workflow');
    lines.push('');
    for (const t of tasks.filter((x) => x.key !== 'plan')) {
      const status = t.status === 'done' ? '✅' : t.status === 'failed' ? '❌' : t.status === 'skipped' ? '⏭' : '⏳';
      lines.push(`- ${status} **${t.title}** — ${roleLabel(t.role)}${t.agentName ? ` (${t.agentName})` : ''} · ${t.providerName ?? 'n/a'} · ${t.model ?? 'n/a'} · $${(t.cost ?? 0).toFixed(4)}${t.attempts > 1 ? ` · ${t.attempts} attempts` : ''}`);
    }
    lines.push('');
    lines.push('## Individual outputs');
    lines.push('');
    for (const t of tasks.filter((x) => x.key !== 'plan' && x.output)) {
      lines.push(`### ${t.title} — ${roleLabel(t.role)}`);
      lines.push('');
      lines.push(t.output!);
      lines.push('');
    }
  } else {
    lines.push('## Candidates');
    lines.push('');
    for (const t of tasks.filter((x) => x.key.startsWith('c'))) {
      lines.push(`### ${t.title} (${t.model ?? 'n/a'}) — votes: ${t.vote ?? 0}`);
      lines.push('');
      lines.push(t.output ?? '_no output_');
      lines.push('');
    }
  }
  if (run.result) {
    lines.push('## Final result');
    lines.push('');
    lines.push(run.result);
    lines.push('');
  }
  return lines.join('\n');
}
