import { describe, expect, it, afterAll } from 'vitest';
import http from 'node:http';
import { createTestHub, waitForRunCompletion, type TestHub } from '../helpers';

let hub: TestHub;

afterAll(async () => {
  await hub?.close();
});

describe('retries and provider failover', () => {
  it('fails over to the next provider when the primary returns 5xx, then completes the run', async () => {
    hub = hub ?? (await createTestHub());
    let hits = 0;
    const server = http.createServer((_req, res) => {
      hits++;
      res.writeHead(503);
      res.end('overloaded');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as { port: number };

    // a flaky "provider" that always 503s (higher priority than the mock)
    const flaky = await hub.store.createProvider({
      name: 'Flaky (always 503)',
      kind: 'openai',
      baseUrl: `http://127.0.0.1:${port}`,
      models: ['fake-1'],
      defaultModel: 'fake-1',
      priority: 10,
      enabled: true
    });
    hub.ctx.providers = await hub.store.listProviders();

    const team = await hub.store.createTeam({
      name: 'Failover Team',
      agents: [
        { role: 'planner', name: 'P', providerId: flaky.id },
        { role: 'writer', name: 'W' }
      ]
    });
    const run = await hub.store.createRun({ teamId: team.id, prompt: 'failover test' });
    await hub.runService.enqueue(run.id);
    await waitForRunCompletion(hub.store, run.id);

    const finished = await hub.store.getRun(run.id);
    expect(finished!.status).toBe('completed');
    expect(finished!.result).toBeTruthy();
    expect(hits).toBeGreaterThanOrEqual(1); // flaky provider was attempted

    // the planner task must show it failed over away from the flaky provider
    const tasks = await hub.store.listTasks(run.id);
    const plan = tasks.find((t) => t.key === 'plan')!;
    expect(plan.providerId).toBe('prov_mock_builtin');
    expect(plan.providerName).toContain('Mock');

    server.close();
  });
});
