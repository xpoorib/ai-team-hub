import express, { type Express } from 'express';
import { buildRouter, errorHandler } from './routes';
import type { Store } from './db/store';
import type { ProviderService } from './services/providers';
import type { RunService } from './services/runs';
import type { UsageService } from './services/usage';
import type { SettingsService } from './services/settings';
import type { ToolRegistry } from './core/tools';
import { config } from './config';

export interface AppDeps {
  store: Store;
  providers: ProviderService;
  runs: RunService;
  usage: UsageService;
  settings: SettingsService;
  tools: ToolRegistry;
}

export function buildApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  // Express 4 does not forward errors from async handlers to the error
  // middleware — patch the router Layer so `throw`/rejections become next(err).
  enableAsyncErrors();

  // Optional shared-token auth for /api (HUB_TOKEN env)
  app.use('/api', (req, res, next) => {
    const token = process.env.HUB_TOKEN || config.hubToken;
    if (!token) return next();
    const header = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    if (header === token || queryToken === token) return next();
    res.status(401).json({ error: 'Unauthorized: set Authorization: Bearer <HUB_TOKEN>' });
  });

  app.use(
    '/api/v1',
    buildRouter({
      store: deps.store,
      providers: deps.providers,
      runs: deps.runs,
      usage: deps.usage,
      settings: deps.settings,
      tools: deps.tools
    })
  );

  app.use(errorHandler);
  return app;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function enableAsyncErrors(): void {
  const Layer = require('express/lib/router/layer') as any;
  const original = Layer.prototype.handle_request;
  if (original.__asyncPatched) return;
  Layer.prototype.handle_request = function (this: any, req: any, res: any, next: any) {
    const fn = this.handle;
    if (typeof fn === 'function' && fn.length !== 4) {
      try {
        const ret = fn.call(this, req, res, next);
        if (ret && typeof ret.catch === 'function') ret.catch(next);
        return;
      } catch (e) {
        next(e);
        return;
      }
    }
    return original.call(this, req, res, next);
  };
  Layer.prototype.handle_request.__asyncPatched = true;
}
