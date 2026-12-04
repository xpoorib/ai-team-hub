import type { Store, Run, Team, Agent, Task, FileRecord } from '../db/store';
import { buildPlannerMessages, parsePlan, heuristicPlan, computeWaves } from './planner';
import { runTask, streamCompletion, resolveAgent, providerChain, adapterConfigFor, CancelledError } from './executor';
import type { EngineContext } from './executor';
import { mergeCandidatesPrompt } from './resolver';
import { createAdapter } from './adapters';
import { roleLabel } from './roles';
import { computeCost } from './pricing';
import { redactPii } from '../util/redact';
import type { PlanSpec, PlanTaskSpec } from './types';
import { createLogger } from '../util/log';

const log = createLogger('engine');

export class Orchestrator {
  private controllers = new Map<string, AbortController>();

  constructor(private ctx: EngineContext) {}

  cancel(runId: string): boolean {
    const c = this.controllers.get(runId);
    if (c) {
      c.abort();
      return true;
    }
    return false;
  }

  isRunning(runId: string): boolean {
    return this.controllers.has(runId);
  }

  async executeRun(runId: string): Promise<void> {
    const { store, events } = this.ctx;
    const run = await store.getRun(runId);
    if (!run || run.status !== 'queued') return;
    const controller = new AbortController();
    this.controllers.set(runId, controller);
    try {
      if (run.kind === 'compare') {
        await this.executeCompare(run, controller.signal);
      } else {
        await this.executeTeamRun(run, controller.signal);
      }
    } catch (e) {
      if (e instanceof CancelledError || controller.signal.aborted) {
        await store.updateRun(runId, { status: 'cancelled', finishedAt: Date.now() });
        await events.emitRun(runId);
      } else {
        const message = e instanceof Error ? e.message : String(e);
        log.error(`run ${runId} failed: ${message}`);
        await store.updateRun(runId, { status: 'failed', error: message, finishedAt: Date.now() });
        await events.emitRun(runId);
      }
    } finally {
      this.controllers.delete(runId);
      await events.emitDone(runId);
    }
  }

  /* ------------------------------ team runs ------------------------------ */

  private async prepare(run: Run, signal: AbortSignal): Promise<{ team?: Team; memoryContext: string; files: FileRecord[]; objective: string }> {
    const { store } = this.ctx;
    // refresh the provider list — providers may have been added/disabled since boot
    this.ctx.providers = await store.listProviders();
    const team = run.teamId ? await store.getTeam(run.teamId) : undefined;
    if (run.kind !== 'compare' && (!team || !team.agents.length)) {
      throw new Error('Run has no team or the team has no agents.');
    }
    const project = run.projectId ? await store.getProject(run.projectId) : undefined;
    const localOnly = this.ctx.settings.privacy.localOnly || project?.settings.localOnly === true;
    this.ctx.localOnly = localOnly;
    this.ctx.redactPiiEnabled = this.ctx.settings.privacy.redactPii || project?.settings.redactPii === true;
    this.ctx.searchProvider = this.ctx.settings.searchProvider;
    this.ctx.searchKeys = { tavily: this.ctx.settings.tavilyKey, brave: this.ctx.settings.braveKey };

    const files = (run.options.fileIds ?? []).length
      ? (await Promise.all((run.options.fileIds ?? []).map((id) => store.getFile(id)))).filter(Boolean) as FileRecord[]
      : [];

    let memoryContext = '';
    if (run.projectId) {
      const hits = await this.ctx.tools.searchMemory(run.projectId, run.prompt, 5);
      if (hits.length) {
        memoryContext = hits.map((h) => `- ${(h.title ?? 'note')}: ${h.content.slice(0, 300)}`).join('\n');
      }
    }

    const objective = this.ctx.redactPiiEnabled ? redactPii(run.prompt).text : run.prompt;
    void signal;
    return { team, memoryContext, files, objective };
  }

  private async executeTeamRun(run: Run, signal: AbortSignal): Promise<void> {
    const { store, events } = this.ctx;
    await store.updateRun(run.id, { status: 'planning', startedAt: Date.now() });
    await events.emitRun(run.id);

    const { team, memoryContext, files, objective } = await this.prepare(run, signal);
    if (!team) throw new Error('Run has no team.');

    /* 1. Planning — the planner agent decomposes the objective into a DAG. */
    const plannerAgent = team.agents.find((a) => a.role === 'planner') ?? team.agents[0];
    const planTask = await store.createTask({
      runId: run.id,
      agentId: plannerAgent.id,
      agentName: plannerAgent.name,
      role: 'planner',
      key: 'plan',
      title: `Decompose objective`,
      description: 'Break the objective into subtasks and assign them to teammates.',
      dependsOn: [],
      status: 'running'
    });
    await events.emitTask(run.id, planTask);

    const plannerMessages = buildPlannerMessages(objective, team.agents, memoryContext);
    const plannerOutput = await this.completeWithFailover(run.id, planTask, plannerAgent, plannerMessages, 0.2, signal);
    await store.updateTask(planTask.id, {
      status: 'done',
      output: plannerOutput.text,
      usage: plannerOutput.usage,
      cost: this.costFor(planTask, plannerOutput.usage),
      finishedAt: Date.now()
    });
    await events.emitTask(run.id, (await store.getTask(planTask.id))!);

    let spec: PlanSpec | undefined = parsePlan(plannerOutput.text);
    if (!spec) {
      spec = heuristicPlan(team.agents);
      await store.updateTask(planTask.id, { verdict: 'fallback' });
      await events.emitTask(run.id, (await store.getTask(planTask.id))!);
    }

    /* 2. Create concrete tasks for each planned item. */
    const taskByKey = new Map<string, Task>();
    taskByKey.set('plan', planTask);
    for (const p of spec.tasks) {
      const agent = resolveAgent(p.role, team, team.agents);
      const t = await store.createTask({
        runId: run.id,
        agentId: agent?.id,
        agentName: agent?.name ?? roleLabel(p.role),
        role: p.role,
        key: p.key,
        title: p.title,
        description: p.description,
        dependsOn: p.dependsOn,
        status: 'pending'
      });
      taskByKey.set(p.key, t);
      await events.emitTask(run.id, t);
    }
    const allTasks = [...taskByKey.values()].filter((t) => t.key !== 'plan');
    const waves = computeWaves(allTasks.map((t) => ({ key: t.key, dependsOn: t.dependsOn })));

    await store.updateRun(run.id, { status: 'running' });
    await events.emitRun(run.id);

    /* 3. Execute wave by wave (sequential mode: one task at a time). */
    const completed = new Map<string, Task>();
    const failedKeys = new Set<string>();
    const sequential = run.mode === 'sequential';
    const maxParallel = run.options.maxParallel ?? (sequential ? 1 : 4);

    for (const wave of waves) {
      const queue = [...wave];
      const workers: Promise<void>[] = [];
      const concurrency = sequential ? 1 : Math.max(1, maxParallel);
      for (let i = 0; i < Math.min(concurrency, queue.length); i++) {
        workers.push((async () => {
          for (;;) {
            const key = queue.shift();
            if (!key || signal.aborted) return;
            const task = taskByKey.get(key)!;
            if (failedKeys.size && task.dependsOn.some((d) => failedKeys.has(d))) {
              await store.updateTask(task.id, { status: 'skipped', error: 'Upstream task failed', finishedAt: Date.now() });
              await events.emitTask(run.id, (await store.getTask(task.id))!);
              continue;
            }
            const agent = team.agents.find((a) => a.id === task.agentId);
            const upstream = (await Promise.all(
              task.dependsOn.map(async (d) => {
                const dep = taskByKey.get(d);
                return dep ? store.getTask(dep.id) : undefined;
              })
            )).filter(Boolean) as Task[];
            try {
              await runTask({
                run,
                task,
                agent,
                objective,
                upstream,
                memoryContext,
                files,
                ctx: this.ctx,
                signal
              });
              completed.set(key, (await store.getTask(task.id))!);
            } catch (e) {
              if (e instanceof CancelledError || signal.aborted) throw e;
              failedKeys.add(key);
            }
          }
        })().catch((e) => {
          if (!(e instanceof CancelledError) && !signal.aborted) throw e;
        }));
      }
      await Promise.all(workers);
      if (signal.aborted) throw new CancelledError();
    }

    /* 4. Review-driven revision: if the reviewer said "revise", give the writer one more pass. */
    const writerTask = allTasks.find((t) => t.role === 'writer' && t.status === 'done');
    const reviewerTask = allTasks.find((t) => t.role === 'reviewer' && t.status === 'done');
    if (writerTask && reviewerTask?.verdict === 'revise' && run.options.review !== false && !signal.aborted) {
      await this.revise(run, writerTask, reviewerTask, objective, memoryContext, files, team, signal);
    }

    /* 5. Final result + memory + cost rollup. */
    await this.finalize(run, completed, failedKeys);
  }

  private async revise(
    run: Run,
    writerTask: Task,
    reviewerTask: Task,
    objective: string,
    memoryContext: string,
    files: FileRecord[],
    team: Team,
    signal: AbortSignal
  ): Promise<void> {
    const { store, events } = this.ctx;
    const agent = team.agents.find((a) => a.id === writerTask.agentId);
    await store.updateTask(writerTask.id, { status: 'running' });
    await events.emitTask(run.id, (await store.getTask(writerTask.id))!);
    try {
      await runTask({
        run,
        task: writerTask,
        agent,
        objective,
        upstream: [reviewerTask],
        memoryContext,
        files,
        ctx: this.ctx,
        signal,
        extraFeedback: reviewerTask.output?.slice(0, 3000)
      });
      await events.emitTask(run.id, (await store.getTask(writerTask.id))!);
    } catch (e) {
      if (e instanceof CancelledError || signal.aborted) throw e;
      log.warn(`revision pass failed for run ${run.id}: ${(e as Error).message}`);
    }
  }

  /* ---------------------------- compare runs ----------------------------- */

  private async executeCompare(run: Run, signal: AbortSignal): Promise<void> {
    const { store, events } = this.ctx;
    await store.updateRun(run.id, { status: 'running', startedAt: Date.now() });
    await events.emitRun(run.id);
    const { objective } = await this.prepare(run, signal);
    void signal;
    const targets = run.options.targets ?? [];
    if (!targets.length) throw new Error('Compare run has no targets.');

    const tasks: Task[] = [];
    for (const target of targets) {
      const provider = this.ctx.providers.find((p) => p.id === target.providerId);
      const t = await store.createTask({
        runId: run.id,
        agentName: provider?.name ?? 'Unknown provider',
        role: 'writer',
        key: `c${tasks.length + 1}`,
        title: `Candidate ${tasks.length + 1}: ${provider?.name ?? target.providerId}`,
        description: `Answer the prompt directly with model ${target.model}.`,
        dependsOn: [],
        status: 'pending'
      });
      await store.updateTask(t.id, { model: target.model });
      tasks.push(t);
      await events.emitTask(run.id, (await store.getTask(t.id))!);
    }

    const results = await Promise.all(
      tasks.map(async (t) => {
        const target = targets[tasks.indexOf(t)];
        const agent: Agent = {
          id: 'cmp', teamId: 'cmp', role: 'writer', name: t.title, providerId: target.providerId,
          model: target.model, temperature: 0.4, tools: [], position: 0, systemPrompt:
          'You are answering a user prompt directly and concisely. Give your best complete answer.'
        };
        try {
          await runTask({ run, task: t, agent, objective, upstream: [], memoryContext: '', files: [], ctx: this.ctx, signal });
          return (await store.getTask(t.id))!;
        } catch (e) {
          if (e instanceof CancelledError || signal.aborted) throw e;
          return t;
        }
      })
    ).catch(async (e) => {
      if (e instanceof CancelledError || signal.aborted) throw new CancelledError();
      throw e;
    });

    /* Optional merge pass: combine candidates with a resolver model. */
    const mergeWith = run.options.mergeWith;
    if (mergeWith && signal.aborted === false) {
      const done = results.filter((t) => t.status === 'done' && t.output);
      if (done.length) {
        const mergeTask = await store.createTask({
          runId: run.id,
          agentName: 'Resolver',
          role: 'writer',
          key: 'merge',
          title: 'Merge candidates',
          description: 'Combine the best parts of every candidate into one final answer.',
          dependsOn: done.map((t) => t.key),
          status: 'running'
        });
        await events.emitTask(run.id, mergeTask);
        const agent: Agent = {
          id: 'merge', teamId: 'merge', role: 'writer', name: 'Resolver', providerId: mergeWith.providerId,
          model: mergeWith.model, temperature: 0.3, tools: [], position: 0, systemPrompt:
          'You are the resolver of an AI team. Merge candidate answers into one superior final answer; note conflicts.'
        };
        const messages = [
          { role: 'system' as const, content: agent.systemPrompt! },
          { role: 'user' as const, content: mergeCandidatesPrompt(objective, done) }
        ];
        const out = await this.completeWithFailover(run.id, mergeTask, agent, messages, 0.3, signal);
        await store.updateTask(mergeTask.id, {
          status: 'done',
          output: out.text,
          usage: out.usage,
          cost: this.costFor(mergeTask, out.usage),
          finishedAt: Date.now()
        });
        await events.emitTask(run.id, (await store.getTask(mergeTask.id))!);
        await store.updateRun(run.id, { result: out.text });
      }
    }

    await this.finalize(run, new Map(results.filter((t) => t.status === 'done').map((t) => [t.key, t])), new Set());
  }

  /* ------------------------------- shared -------------------------------- */

  private async completeWithFailover(
    runId: string,
    task: Task,
    agent: Agent,
    messages: Array<{ role: 'system' | 'user'; content: string }>,
    temperature: number,
    signal: AbortSignal
  ): Promise<{ text: string; usage: { inputTokens: number; outputTokens: number } }> {
    const chain = providerChain(agent, this.ctx.providers, this.ctx.localOnly, true);
    if (!chain.length) throw new Error('No enabled provider available for planning.');
    let lastError: unknown;
    for (const provider of chain) {
      try {
        await this.ctx.store.updateTask(task.id, {
          providerId: provider.id,
          providerName: provider.name,
          model: agent.model || provider.defaultModel || provider.models[0] || 'default',
          status: 'running',
          startedAt: Date.now()
        });
        await this.ctx.events.emitTask(runId, (await this.ctx.store.getTask(task.id))!);
        const adapter = createAdapter(adapterConfigFor(provider, undefined));
        const out = await streamCompletion(
          adapter,
          { messages, model: agent.model || provider.defaultModel || provider.models[0] || 'default', temperature, maxTokens: 1600, signal },
          (chunk) => this.ctx.events.emitChunk(runId, task.id, chunk)
        );
        return out;
      } catch (e) {
        if (signal.aborted) throw new CancelledError();
        lastError = e;
        log.warn(`planner attempt on ${provider.name} failed: ${(e as Error).message}`);
      }
    }
    throw lastError instanceof Error ? lastError : new Error('All providers failed');
  }

  private costFor(task: Task, usage: { inputTokens: number; outputTokens: number }): number {
    const provider = this.ctx.providers.find((p) => p.id === task.providerId);
    return computeCost(usage, task.model ?? provider?.defaultModel, provider?.priceOverride);
  }

  private async finalize(run: Run, completed: Map<string, Task>, failedKeys: Set<string>): Promise<void> {
    const { store, events } = this.ctx;
    const tasks = await store.listTasks(run.id);
    const usage = tasks.reduce(
      (acc, t) => ({
        inputTokens: acc.inputTokens + (t.usage?.inputTokens ?? 0),
        outputTokens: acc.outputTokens + (t.usage?.outputTokens ?? 0)
      }),
      { inputTokens: 0, outputTokens: 0 }
    );
    const cost = Math.round(tasks.reduce((s, t) => s + (t.cost ?? 0), 0) * 1e6) / 1e6;

    let result: string | undefined;
    if (run.kind === 'team') {
      const writer = tasks.find((t) => t.role === 'writer' && t.status === 'done');
      result = writer?.output;
    } else {
      // compare: highest-voted candidate or first completed
      const candidates = tasks.filter((t) => t.key.startsWith('c') && t.status === 'done' && t.output);
      const merge = tasks.find((t) => t.key === 'merge' && t.status === 'done');
      const best = candidates.sort((a, b) => (b.vote ?? 0) - (a.vote ?? 0))[0];
      result = merge?.output ?? best?.output;
    }
    if (!result) {
      const anyDone = tasks.find((t) => t.status === 'done' && t.output);
      result = anyDone?.output;
    }

    const status = result ? 'completed' : failedKeys.size ? 'failed' : 'completed';
    const error = result ? undefined : failedKeys.size ? 'All tasks failed' : 'No output produced';

    if (run.projectId && run.options.saveMemory && result) {
      await store.addMemory({
        projectId: run.projectId,
        kind: 'summary',
        title: (run.title ?? run.prompt).slice(0, 80),
        content: result.slice(0, 1500),
        tags: ['run-summary'],
        source: run.id
      });
    }

    await store.updateRun(run.id, {
      status,
      error,
      result,
      usage,
      cost,
      finishedAt: Date.now()
    });
    await events.emitRun(run.id);
    log.info(`run ${run.id} ${status} (cost $${cost.toFixed(4)}, tokens ${usage.inputTokens}/${usage.outputTokens})`);
  }
}
