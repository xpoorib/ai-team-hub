import http from 'node:http';
import express from 'express';
import httpProxy from 'http-proxy';
import { openDb } from './db';
import { Store } from './db/store';
import { ProviderService } from './services/providers';
import { RunService } from './services/runs';
import { UsageService } from './services/usage';
import { SettingsService } from './services/settings';
import { Orchestrator } from './core/engine';
import { ToolRegistry } from './core/tools';
import { buildApp } from './app';
import { WsHub } from './ws';
import { createQueue } from './queue';
import { config, isProd } from './config';
import { createLogger } from './util/log';

const log = createLogger('hub');

async function main(): Promise<void> {
  const db = await openDb();
  const store = new Store(db);
  const settingsService = new SettingsService(store);
  const settings = await settingsService.get();
  const providers = new ProviderService(store);
  const tools = new ToolRegistry({ store, searchProvider: settings.searchProvider, searchKeys: { tavily: settings.tavilyKey, brave: settings.braveKey } });

  // Ensure the built-in Mock provider exists so the hub demos without keys.
  const existing = await store.listProviders();
  if (!existing.some((p) => p.kind === 'mock')) {
    await store.createProvider({
      id: 'prov_mock_builtin',
      name: 'Mock AI (built-in demo)',
      kind: 'mock',
      models: ['mock-1'],
      defaultModel: 'mock-1',
      priority: 900,
      enabled: true,
      local: true
    });
    log.info('created built-in Mock provider');
  }

  const hub = new WsHub(store, config.hubToken ? (t) => t === config.hubToken : undefined);
  const orchestrator = new Orchestrator({
    store,
    events: hub,
    tools,
    settings,
    providers: await store.listProviders(),
    localOnly: settings.privacy.localOnly,
    redactPiiEnabled: settings.privacy.redactPii,
    searchProvider: settings.searchProvider,
    searchKeys: { tavily: settings.tavilyKey, brave: settings.braveKey }
  });
  const queue = createQueue(config.redisUrl);
  const runService = new RunService(store, orchestrator, queue);
  runService.startWorkers();

  const app = buildApp({ store, providers, runs: runService, usage: new UsageService(store), settings: settingsService, tools });

  // The gateway proxies everything that is not /api to the Next.js web app.
  const proxy = httpProxy.createProxyServer({ target: config.nextOrigin, ws: false });
  proxy.on('error', (err, req, res) => {
    log.warn(`proxy error for ${req?.url}: ${err.message}`);
    if (res && 'writeHead' in res) {
      try {
        (res as express.Response).writeHead(502, { 'content-type': 'text/plain' });
        (res as express.Response).end('Web UI is not reachable. Did you start the web app? (npm run dev:web)');
      } catch {
        /* socket already closed */
      }
    }
  });

  app.use((req, res, next) => {
    if (config.nextOrigin && !req.path.startsWith('/api')) {
      proxy.web(req, res);
    } else {
      next();
    }
  });

  const server = http.createServer(app as express.Express);
  server.on('upgrade', (req, socket, head) => {
    if (hub.handleUpgrade(req as never, socket as never, head)) return;
    if (config.nextOrigin) proxy.ws(req, socket, head);
    else socket.destroy();
  });

  server.listen(config.port, '0.0.0.0', () => {
    log.info(`AI Team Hub listening on http://0.0.0.0:${config.port}`);
    log.info(`  API:      /api/v1`);
    log.info(`  Web UI:   ${config.nextOrigin ?? 'not configured (set NEXT_ORIGIN)'}`);
    log.info(`  Storage:  ${db.driver} (${config.databaseUrl.replace(/:[^:@]*@/, ':***@')})`);
    log.info(`  Queue:    ${config.redisUrl ? 'redis' : 'in-memory'}`);
  });
}

main().catch((e) => {
  log.error(`fatal: ${e.stack ?? e.message}`);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  log.error(`unhandled rejection: ${reason instanceof Error ? reason.stack : String(reason)}`);
});

