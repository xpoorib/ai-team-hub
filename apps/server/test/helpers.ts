import http from 'node:http';
import { openDb } from '../src/db';
import { Store } from '../src/db/store';
import { ProviderService } from '../src/services/providers';
import { RunService } from '../src/services/runs';
import { UsageService } from '../src/services/usage';
import { SettingsService } from '../src/services/settings';
import { Orchestrator } from '../src/core/engine';
import { ToolRegistry } from '../src/core/tools';
import { WorkspaceService } from '../src/services/workspace';
import { ApprovalService } from '../src/services/approvals';
import { AuthService } from '../src/services/auth';
import { buildApp } from '../src/app';
import { WsHub } from '../src/ws';
import { MemoryQueue } from '../src/queue';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import type { EngineContext } from '../src/core/executor';

export interface TestHub {
  app: ReturnType<typeof buildApp>;
  store: Store;
  ctx: EngineContext;
  hub: WsHub;
  runService: RunService;
  orchestrator: Orchestrator;
  workspace: WorkspaceService;
  approvals: ApprovalService;
  close: () => Promise<void>;
}

export async function createTestHub(): Promise<TestHub> {
  const db = await openDb('file::memory:');
  const store = new Store(db);
  const settingsService = new SettingsService(store);
  const settings = await settingsService.get();

  const mockProvider = await store.createProvider({
    id: 'prov_mock_builtin',
    name: 'Mock AI (built-in demo)',
    kind: 'mock',
    models: ['mock-1'],
    defaultModel: 'mock-1',
    priority: 900,
    enabled: true,
    local: true
  });

  const hub = new WsHub(store, (t) => {
    const expected = process.env.HUB_TOKEN;
    return expected ? t === expected : true;
  });
  const wsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-ws-'));
  const workspace = new WorkspaceService(wsDir);
  const approvals = new ApprovalService(store, (n) => hub.emitNotification(n));
  const toolsWithWs = new ToolRegistry({
    store,
    searchProvider: 'none',
    searchKeys: {},
    workspace,
    events: hub,
    requestApproval: (req) => approvals.request(req)
  });
  const ctx: EngineContext = {
    store,
    events: hub,
    tools: toolsWithWs,
    settings,
    providers: [mockProvider],
    localOnly: false,
    redactPiiEnabled: false,
    searchProvider: 'none',
    searchKeys: {}
  };
  const orchestrator = new Orchestrator(ctx);
  const queue = new MemoryQueue(2);
  const runService = new RunService(store, orchestrator, queue);
  runService.startWorkers();
  const app = buildApp({
    store,
    providers: new ProviderService(store),
    runs: runService,
    usage: new UsageService(store),
    settings: settingsService,
    tools: toolsWithWs,
    workspace,
    approvals,
    hub,
    auth: new AuthService(store)
  });

  return {
    app,
    store,
    ctx,
    hub,
    runService,
    orchestrator,
    workspace,
    approvals,
    close: async () => {
      await queue.close();
      await db.close();
      fs.rmSync(wsDir, { recursive: true, force: true });
    }
  };
}

export async function waitForRunCompletion(store: Store, runId: string, timeoutMs = 30000): Promise<void> {
  const started = Date.now();
  for (;;) {
    const run = await store.getRun(runId);
    if (run && ['completed', 'failed', 'cancelled', 'blocked'].includes(run.status)) return;
    if (Date.now() - started > timeoutMs) throw new Error(`run ${runId} did not complete in ${timeoutMs}ms (status: ${run?.status})`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

export function listenOnEphemeralPort(app: http.RequestListener, upgradeHandler?: (req: http.IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => boolean): Promise<{ server: http.Server; url: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.on('upgrade', (req, socket, head) => {
      if (upgradeHandler?.(req, socket, head)) return;
      socket.destroy();
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      resolve({
        server,
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((res) => server.close(() => res()))
      });
    });
  });
}
