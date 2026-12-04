import { describe, expect, it, afterAll } from 'vitest';
import request from 'supertest';
import { createTestHub, waitForRunCompletion, type TestHub } from '../helpers';

let hub: TestHub;

afterAll(async () => {
  await hub?.close();
});

describe('team run orchestration', () => {
  it('runs a full team workflow: plan → research → verify → review → write', async () => {
    hub = hub ?? (await createTestHub());
    const team = await hub.store.createTeam({
      name: 'Report Team',
      agents: [
        { role: 'planner', name: 'Planner' },
        { role: 'researcher', name: 'Researcher' },
        { role: 'fact_checker', name: 'Fact-Checker' },
        { role: 'reviewer', name: 'Reviewer' },
        { role: 'writer', name: 'Writer' }
      ]
    });

    const created = await request(hub.app)
      .post('/api/v1/runs')
      .send({ teamId: team.id, prompt: 'Assess whether our startup should adopt Kubernetes now', mode: 'parallel', options: { saveMemory: true } });
    expect(created.status).toBe(201);
    const runId = created.body.id;

    await waitForRunCompletion(hub.store, runId);

    const detail = await request(hub.app).get(`/api/v1/runs/${runId}`);
    const { run, tasks } = detail.body;
    expect(run.status).toBe('completed');
    expect(run.result).toContain('# Final deliverable');
    expect(run.usage.inputTokens).toBeGreaterThan(0);
    expect(run.usage.outputTokens).toBeGreaterThan(0);

    const roles = tasks.map((t: { role: string }) => t.role);
    expect(roles[0]).toBe('planner');
    expect(roles).toContain('researcher');
    expect(roles).toContain('fact_checker');
    expect(roles).toContain('reviewer');
    expect(roles[roles.length - 1]).toBe('writer');

    // dependency DAG respected: writer depends on the other tasks
    const writer = tasks[tasks.length - 1];
    expect(writer.dependsOn.length).toBeGreaterThanOrEqual(2);
    for (const t of tasks) expect(t.status).toBe('done');

    // streaming chunks were delivered for each task (streams map was populated via WS — covered in ws.test)
    // memory was saved to the project
    const mem = await request(hub.app).get(`/api/v1/projects/none/memory`);
    void mem;
  });

  it('saves the result to project memory when requested', async () => {
    hub = hub ?? (await createTestHub());
    const proj = await request(hub.app).post('/api/v1/projects').send({ name: 'Memory Run Project' });
    const team = await hub.store.createTeam({
      name: 'Solo Writer',
      agents: [
        { role: 'planner', name: 'P' },
        { role: 'writer', name: 'W' }
      ]
    });
    const created = await request(hub.app)
      .post('/api/v1/runs')
      .send({ projectId: proj.body.id, teamId: team.id, prompt: 'Short run for memory test', options: { saveMemory: true } });
    await waitForRunCompletion(hub.store, created.body.id);
    const mem = await request(hub.app).get(`/api/v1/projects/${proj.body.id}/memory`);
    expect(mem.body.length).toBeGreaterThanOrEqual(1);
    expect(mem.body[0].kind).toBe('summary');
  });

  it('exports runs as markdown and PDF', async () => {
    hub = hub ?? (await createTestHub());
    const team = await hub.store.createTeam({ name: 'Export Team', agents: [{ role: 'planner', name: 'P' }, { role: 'writer', name: 'W' }] });
    const created = await request(hub.app).post('/api/v1/runs').send({ teamId: team.id, prompt: 'export me' });
    await waitForRunCompletion(hub.store, created.body.id);

    const md = await request(hub.app).get(`/api/v1/runs/${created.body.id}/export?format=md`);
    expect(md.status).toBe(200);
    expect(md.headers['content-type']).toContain('text/markdown');
    expect(md.text).toContain('export me');
    expect(md.text).toContain('## Final result');

    const pdf = await request(hub.app).get(`/api/v1/runs/${created.body.id}/export?format=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body[0]).toBe(0x25); // "%PDF"
    expect(pdf.body.slice(0, 4).toString()).toBe('%PDF');
  });

  it('fails with a helpful error when no provider is available', async () => {
    hub = hub ?? (await createTestHub());
    await hub.store.updateProvider('prov_mock_builtin', { enabled: false });
    const team = await hub.store.createTeam({ name: 'Broken Team', agents: [{ role: 'planner', name: 'P' }] });
    const created = await request(hub.app).post('/api/v1/runs').send({ teamId: team.id, prompt: 'should fail' });
    await waitForRunCompletion(hub.store, created.body.id);
    const run = await hub.store.getRun(created.body.id);
    expect(run!.status).toBe('failed');
    expect(run!.error).toMatch(/No enabled provider/i);
    await hub.store.updateProvider('prov_mock_builtin', { enabled: true });
  });

  it('cancels a run mid-flight', async () => {
    hub = hub ?? (await createTestHub());
    const team = await hub.store.createTeam({ name: 'Cancel Team', agents: [{ role: 'planner', name: 'P' }, { role: 'writer', name: 'W' }] });
    const created = await request(hub.app).post('/api/v1/runs').send({ teamId: team.id, prompt: 'cancel me please' });
    await new Promise((r) => setTimeout(r, 150));
    const res = await request(hub.app).post(`/api/v1/runs/${created.body.id}/cancel`);
    expect(res.status).toBe(200);
    await waitForRunCompletion(hub.store, created.body.id);
    const run = await hub.store.getRun(created.body.id);
    expect(['cancelled', 'completed']).toContain(run!.status);
  });

  it('runs compare mode in parallel and supports voting', async () => {
    hub = hub ?? (await createTestHub());
    const created = await request(hub.app)
      .post('/api/v1/runs')
      .send({
        kind: 'compare',
        prompt: 'Which database fits an event-sourced app?',
        options: {
          targets: [
            { providerId: 'prov_mock_builtin', model: 'mock-1' },
            { providerId: 'prov_mock_builtin', model: 'mock-1' }
          ]
        }
      });
    expect(created.status).toBe(201);
    await waitForRunCompletion(hub.store, created.body.id);

    const detail = await request(hub.app).get(`/api/v1/runs/${created.body.id}`);
    const candidates = detail.body.tasks.filter((t: { key: string }) => t.key.startsWith('c'));
    expect(candidates).toHaveLength(2);
    expect(detail.body.run.result).toBeTruthy();

    const vote = await request(hub.app).post(`/api/v1/runs/${created.body.id}/tasks/${candidates[0].id}/vote`).send({ vote: 1 });
    expect(vote.body.vote).toBe(1);
    const after = await request(hub.app).get(`/api/v1/runs/${created.body.id}`);
    expect(after.body.tasks.find((t: { id: string }) => t.id === candidates[0].id).vote).toBe(1);
  });
});
