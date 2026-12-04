import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createTestHub, listenOnEphemeralPort } from '../helpers';

describe('WebSocket live events', () => {
  it('streams run, task and chunk events to subscribers', async () => {
    const hub = await createTestHub();
    const { url, close } = await listenOnEphemeralPort(
      (req, res) => (hub.app as any)(req, res),
      (req, socket, head) => hub.hub.handleUpgrade(req as never, socket as never, head)
    );

    const team = await hub.store.createTeam({
      name: 'WS Team',
      agents: [
        { role: 'planner', name: 'P' },
        { role: 'researcher', name: 'R' },
        { role: 'writer', name: 'W' }
      ]
    });
    const run = await hub.store.createRun({ teamId: team.id, prompt: 'ws live event test', mode: 'parallel' });

    // subscribe BEFORE starting the run so no events are missed
    const ws = new WebSocket(`${url.replace('http', 'ws')}/ws`);
    const counts: Record<string, number> = { chunk: 0, task: 0, run: 0, tool: 0 };
    const taskIdChunks = new Set<string>();
    await new Promise<void>((resolve) =>
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'subscribe', runId: run.id }));
        resolve();
      })
    );
    // give the hub a beat to process the subscribe message
    await new Promise((r) => setTimeout(r, 300));
    ws.on('message', (raw) => {
      const e = JSON.parse(String(raw)) as { type: string; taskId?: string };
      if (e.type === 'hello') return;
      if (counts[e.type] !== undefined) counts[e.type]++;
      if (e.type === 'chunk' && e.taskId) taskIdChunks.add(e.taskId);
    });
    await hub.runService.enqueue(run.id);
    await new Promise((r) => setTimeout(r, 4000));
    ws.close();

    expect(counts.task).toBeGreaterThanOrEqual(4);
    expect(counts.chunk).toBeGreaterThan(10);
    expect(taskIdChunks.size).toBeGreaterThanOrEqual(3);
    await close();
    await hub.close();
  }, 20000);

  it('rejects unauthorized connections when HUB_TOKEN is set', async () => {
    process.env.HUB_TOKEN = 'secret-token';
    const h2 = await createTestHub();
    const { url, close, server } = await listenOnEphemeralPort(
      (req, res) => (h2.app as any)(req, res),
      (req, socket, head) => h2.hub.handleUpgrade(req as never, socket as never, head)
    );
    let wsDenied: WebSocket | undefined;
    const denied = await new Promise<string>((resolve) => {
      const ws = new WebSocket(`${url.replace('http', 'ws')}/ws`);
      wsDenied = ws;
      ws.on('unexpected-response', (_req, res) => resolve(String(res.statusCode)));
      ws.on('error', (e) => resolve(`error: ${e.message}`));
      ws.on('open', () => resolve('opened'));
      setTimeout(() => resolve('timeout'), 8000);
    });
    expect(denied).toBe('401');
    wsDenied?.close();

    let wsAllowed: WebSocket | undefined;
    const allowed = await new Promise<string>((resolve) => {
      wsAllowed = new WebSocket(`${url.replace('http', 'ws')}/ws?token=secret-token`);
      wsAllowed.on('open', () => resolve('opened'));
      wsAllowed.on('error', (e) => resolve(`error: ${e.message}`));
      setTimeout(() => resolve('timeout'), 8000);
    });
    expect(allowed).toBe('opened');
    wsAllowed?.close();
    delete process.env.HUB_TOKEN;
    await close();
    await h2.close();
  }, 20000);
});
