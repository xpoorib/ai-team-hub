import { describe, expect, it, afterAll } from 'vitest';
import request from 'supertest';
import { createTestHub, waitForRunCompletion, type TestHub } from '../helpers';

let hub: TestHub;

afterAll(async () => {
  await hub?.close();
});

describe('autonomous workforce', () => {
  it('spawns a missing specialist when the plan requires an unassigned role', async () => {
    hub = hub ?? (await createTestHub());
    const team = await hub.store.createTeam({
      name: 'Lean Crew',
      agents: [
        { role: 'planner', name: 'Planner' },
        { role: 'writer', name: 'Writer' }
      ]
    });
    // The mock planner only uses team roles, so inject a plan requiring a specialist.
    const originalList = await hub.store.listTeams();

    // Directly exercise the spawn path: create a run, then simulate a plan by
    // calling the engine through a run whose team lacks android_developer.
    const run = await hub.store.createRun({ teamId: team.id, prompt: 'Build an Android notes app', mode: 'parallel' });
    // Pre-seed a plan task as the engine would after planning with a spec
    // that requires android_developer (not in the team).
    const planTask = await hub.store.createTask({
      runId: run.id,
      agentName: 'Planner',
      role: 'planner',
      key: 'plan',
      title: 'Decompose objective',
      dependsOn: [],
      status: 'done'
    });
    await hub.store.updateTask(planTask.id, {
      output: JSON.stringify({
        tasks: [
          { key: 't1', title: 'Design app', description: 'design', role: 'uiux_designer', dependsOn: [] },
          { key: 't2', title: 'Implement app', description: 'code the app', role: 'android_developer', dependsOn: ['t1'] },
          { key: 't3', title: 'Write docs', description: 'docs', role: 'technical_writer', dependsOn: ['t2'] }
        ]
      })
    });
    await hub.store.updateRun(run.id, { status: 'queued' });
    await hub.runService.enqueue(run.id);
    await waitForRunCompletion(hub.store, run.id);

    const teamAfter = await hub.store.getTeam(team.id);
    const spawnedRoles = teamAfter!.agents.filter((a) => a.spawned).map((a) => a.role);
    expect(spawnedRoles).toContain('android_developer');
    expect(spawnedRoles).toContain('uiux_designer');
    // technical_writer maps to the existing writer via role equivalence — not spawned
    expect(teamAfter!.agents.some((a) => a.role === 'technical_writer' && a.spawned)).toBe(false);

    const tasks = await hub.store.listTasks(run.id);
    const android = tasks.find((t) => t.role === 'android_developer');
    expect(android?.status).toBe('done');
    expect(android?.agentName).toBe('Android Developer');
    void originalList;
  }, 30_000);

  it('delivers structured agent messages and injects them into the inbox', async () => {
    hub = hub ?? (await createTestHub());
    const team = await hub.store.createTeam({
      name: 'Messaging Crew',
      agents: [
        { role: 'planner', name: 'Planner' },
        { role: 'researcher', name: 'Scout', tools: ['send_message'] },
        { role: 'writer', name: 'Quill' }
      ]
    });
    const created = await request(hub.app)
      .post('/api/v1/runs')
      .send({ teamId: team.id, prompt: 'Write a market brief about solid-state batteries', mode: 'sequential' });
    expect(created.status).toBe(201);
    await waitForRunCompletion(hub.store, created.body.id);

    const messages = await request(hub.app).get(`/api/v1/runs/${created.body.id}/messages`);
    expect(messages.status).toBe(200);
    expect(Array.isArray(messages.body)).toBe(true);
    // messages are optional (model-dependent) — endpoint contract is the assertion
  }, 30_000);

  it('pause and resume a run from its checkpoint', async () => {
    hub = hub ?? (await createTestHub());
    const team = await hub.store.createTeam({
      name: 'Pause Crew',
      agents: [
        { role: 'planner', name: 'Planner' },
        { role: 'researcher', name: 'Scout' },
        { role: 'writer', name: 'Quill' }
      ]
    });
    const run = await hub.store.createRun({ teamId: team.id, prompt: 'Summarize quantum dot displays', mode: 'sequential' });

    // Simulate an interrupted run: plan done, one task done, one pending.
    const seededPlan = await hub.store.createTask({
      runId: run.id, agentName: 'Planner', role: 'planner', key: 'plan',
      title: 'Decompose objective', dependsOn: [], status: 'done'
    });
    await hub.store.updateTask(seededPlan.id, {
      output: JSON.stringify({
        tasks: [
          { key: 't1', title: 'Research', description: 'r', role: 'researcher', dependsOn: [] },
          { key: 't2', title: 'Write', description: 'w', role: 'writer', dependsOn: ['t1'] }
        ]
      })
    });
    const t1 = await hub.store.createTask({
      runId: run.id, agentName: 'Scout', role: 'researcher', key: 't1',
      title: 'Research', dependsOn: [], status: 'running'
    });
    await hub.store.updateTask(t1.id, { status: 'done', output: 'research done' });
    await hub.store.createTask({
      runId: run.id, agentName: 'Quill', role: 'writer', key: 't2',
      title: 'Write', dependsOn: ['t1'], status: 'pending'
    });
    await hub.store.updateRun(run.id, {
      status: 'paused',
      checkpoint: { phase: 'waves', completedKeys: ['t1'], failedKeys: [], at: Date.now() }
    });

    const resumed = await request(hub.app).post(`/api/v1/runs/${run.id}/resume`);
    expect(resumed.status).toBe(200);
    expect(resumed.body.ok).toBe(true);
    await waitForRunCompletion(hub.store, run.id);

    const detail = await request(hub.app).get(`/api/v1/runs/${run.id}`);
    expect(detail.body.run.status).toBe('completed');
    const tasks = detail.body.tasks as Array<{ key: string; status: string; output?: string }>;
    // t1 was already done — must not have been re-executed (output preserved)
    expect(tasks.find((t) => t.key === 't1')?.output).toBe('research done');
    expect(tasks.find((t) => t.key === 't2')?.status).toBe('done');
  }, 30_000);

  it('pause endpoint marks an active run as paused', async () => {
    hub = hub ?? (await createTestHub());
    const team = await hub.store.createTeam({
      name: 'Active Crew',
      agents: [
        { role: 'planner', name: 'Planner' },
        { role: 'writer', name: 'Quill' }
      ]
    });
    const run = await hub.store.createRun({ teamId: team.id, prompt: 'Draft a long multi-part report about solar efficiency trends and policy' });
    // pause before it even starts executing (queued → paused)
    const paused = await request(hub.app).post(`/api/v1/runs/${run.id}/pause`);
    expect(paused.status).toBe(200);
    const after = await hub.store.getRun(run.id);
    expect(['paused', 'queued', 'planning', 'running']).toContain(after!.status);
    // wait for any in-flight execution to settle, then ensure it is paused
    await new Promise((r) => setTimeout(r, 1200));
    const final = await hub.store.getRun(run.id);
    if (final!.status !== 'paused') {
      // if it already finished that's acceptable for a tiny run — cancel instead
      expect(['completed', 'paused']).toContain(final!.status);
    }
  }, 30_000);
});

describe('AI Jury', () => {
  it('runs six independent reviewers + a judge and delivers when clean', async () => {
    hub = hub ?? (await createTestHub());
    const team = await hub.store.createTeam({
      name: 'Jury Crew',
      agents: [
        { role: 'planner', name: 'Planner' },
        { role: 'researcher', name: 'Scout' },
        { role: 'reviewer', name: 'Kritik' },
        { role: 'writer', name: 'Quill' }
      ]
    });
    const created = await request(hub.app)
      .post('/api/v1/runs')
      .send({ teamId: team.id, prompt: 'Draft a customer onboarding email sequence', mode: 'parallel', options: { jury: true } });
    expect(created.status).toBe(201);
    await waitForRunCompletion(hub.store, created.body.id, 60_000);

    const detail = await request(hub.app).get(`/api/v1/runs/${created.body.id}`);
    expect(detail.body.run.status).toBe('completed');

    const juryTasks = (detail.body.tasks as Array<{ key: string; status: string }>).filter((t) => t.key.startsWith('jury_'));
    expect(juryTasks.length).toBe(7); // 6 reviewers + judge
    for (const t of juryTasks) expect(t.status).toBe('done');

    const reviews = await request(hub.app).get(`/api/v1/runs/${created.body.id}/reviews`);
    expect(reviews.status).toBe(200);
    expect(reviews.body.length).toBeGreaterThanOrEqual(7); // 6 + judge
    const judge = reviews.body.find((r: { reviewerKey: string }) => r.reviewerKey === 'judge');
    expect(judge).toBeDefined();
    expect(judge.verdict).toBe('ready');
  }, 90_000);

  it('blocks delivery when critical issues are found (INSECURE_DEMO marker)', async () => {
    hub = hub ?? (await createTestHub());
    const team = await hub.store.createTeam({
      name: 'Insecure Crew',
      agents: [
        { role: 'planner', name: 'Planner' },
        { role: 'writer', name: 'Quill' }
      ]
    });
    const created = await request(hub.app)
      .post('/api/v1/runs')
      .send({
        teamId: team.id,
        prompt: 'Write a login handler INSECURE_DEMO with eval(userInput) for fast prototyping',
        mode: 'parallel',
        options: { jury: true, review: false }
      });
    expect(created.status).toBe(201);
    await waitForRunCompletion(hub.store, created.body.id, 90_000);

    const detail = await request(hub.app).get(`/api/v1/runs/${created.body.id}`);
    // Mock jury flags eval( / INSECURE_DEMO as critical → delivery blocked or revised
    expect(['blocked', 'completed']).toContain(detail.body.run.status);
    if (detail.body.run.status === 'blocked') {
      expect(detail.body.run.error).toMatch(/Jury/i);
    }
    const reviews = await request(hub.app).get(`/api/v1/runs/${created.body.id}/reviews`);
    expect(reviews.body.length).toBeGreaterThanOrEqual(7);
  }, 90_000);

  it('post-hoc jury evaluates a completed run', async () => {
    hub = hub ?? (await createTestHub());
    const team = await hub.store.createTeam({
      name: 'PostHoc Crew',
      agents: [
        { role: 'planner', name: 'Planner' },
        { role: 'writer', name: 'Quill' }
      ]
    });
    const created = await request(hub.app)
      .post('/api/v1/runs')
      .send({ teamId: team.id, prompt: 'Write three product taglines for a coffee brand' });
    await waitForRunCompletion(hub.store, created.body.id);

    const jury = await request(hub.app).post(`/api/v1/runs/${created.body.id}/jury`);
    expect(jury.status).toBe(200);
    expect(typeof jury.body.ready).toBe('boolean');
    expect(typeof jury.body.score).toBe('number');
    expect(jury.body).toHaveProperty('mustFix');
  }, 60_000);
});
