import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import type { Store, AgentRole } from './db/store';
import type { ProviderService } from './services/providers';
import type { RunService } from './services/runs';
import type { UsageService } from './services/usage';
import type { SettingsService } from './services/settings';
import { PRESETS } from './core/presets';
import { ROLES } from './core/roles';
import { webSearch } from './core/search';
import { buildMarkdown } from './services/runs';
import { buildPdf } from './services/export';
import { config } from './config';
import { newId } from './util/id';
import { createLogger } from './util/log';
import { ToolRegistry } from './core/tools';

const log = createLogger('api');

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const res = schema.safeParse(data);
  if (!res.success) {
    throw new HttpError(400, `Invalid request: ${res.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  }
  return res.data;
}

const AGENT_ROLES = Object.keys(ROLES) as AgentRole[];

export function buildRouter(deps: {
  store: Store;
  providers: ProviderService;
  runs: RunService;
  usage: UsageService;
  settings: SettingsService;
  tools: ToolRegistry;
  webOrigin?: string;
}): Router {
  const { store, providers, runs, usage, settings } = deps;
  const api = Router();

  const uploadDir = path.join(config.dataDir, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      filename: (_req, file, cb) => cb(null, `${newId('f')}-${file.originalname.replace(/[^\w.-]+/g, '_').slice(0, 80)}`)
    }),
    limits: { fileSize: 20 * 1024 * 1024 }
  });

  const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'csv', 'json', 'ts', 'tsx', 'js', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'html', 'css', 'scss', 'yml', 'yaml', 'xml', 'sql', 'sh', 'toml', 'ini', 'log']);

  /* ------------------------------- meta ---------------------------------- */

  api.get('/health', (_req, res) => {
    res.json({ ok: true, version: '0.1.0', time: new Date().toISOString() });
  });

  api.get('/meta', (_req, res) => {
    res.json({ presets: PRESETS, roles: ROLES, searchProvider: config.searchProvider });
  });

  /* ------------------------------ providers ------------------------------ */

  const providerBody = z.object({
    name: z.string().min(1).max(80),
    kind: z.enum(['openai', 'anthropic', 'gemini', 'mock', 'custom', 'web-session']),
    baseUrl: z.string().url().optional().or(z.literal('')),
    apiKey: z.string().max(400).optional(),
    headers: z.record(z.string()).optional(),
    models: z.array(z.string().max(120)).max(100).optional(),
    defaultModel: z.string().max(120).optional(),
    priority: z.number().int().min(0).max(1000).optional(),
    enabled: z.boolean().optional(),
    local: z.boolean().optional(),
    priceOverride: z.record(z.object({ input: z.number(), output: z.number() })).optional()
  });

  api.get('/providers', async (_req, res) => {
    res.json(await providers.list());
  });

  api.post('/providers', async (req, res) => {
    const body = parse(providerBody, req.body);
    const p = await providers.create({ ...body, baseUrl: body.baseUrl || undefined });
    res.status(201).json((await providers.list()).find((x) => x.id === p.id));
  });

  api.patch('/providers/:id', async (req, res) => {
    const body = parse(providerBody.partial(), req.body);
    await providers.update(req.params.id, { ...body, baseUrl: body.baseUrl || undefined });
    res.json({ ok: true });
  });

  api.delete('/providers/:id', async (req, res) => {
    await providers.delete(req.params.id);
    res.json({ ok: true });
  });

  api.post('/providers/:id/test', async (req, res) => {
    res.json(await providers.test(req.params.id));
  });

  /* OAuth (Google / Gemini as reference implementation) */
  api.get('/providers/:id/oauth/start', async (req, res) => {
    const p = await providers.get(req.params.id);
    if (!p) throw new HttpError(404, 'Provider not found');
    const redirectUri = `${req.query.redirectUri ?? `${req.protocol}://${req.get('host')}/api/v1/providers/oauth/callback`}`;
    const start = providers.buildOAuthStart(p, redirectUri);
    if (!start) throw new HttpError(400, 'OAuth is not configured for this provider (add clientId/clientSecret via PATCH)');
    res.json({ url: start.url, state: start.state });
  });

  api.get('/providers/oauth/callback', async (req, res) => {
    const { code, state } = req.query as { code?: string; state?: string };
    if (!code || !state) throw new HttpError(400, 'Missing code/state');
    const result = await providers.handleOAuthCallback(code, state, `${req.protocol}://${req.get('host')}/api/v1/providers/oauth/callback`);
    res.send(`<script>window.close()</script><p style="font-family:sans-serif">${result.ok ? 'OAuth connected — you can close this window.' : 'OAuth failed: ' + result.message}</p>`);
  });

  /* -------------------------------- teams -------------------------------- */

  const agentBody = z.object({
    role: z.enum(AGENT_ROLES as [AgentRole, ...AgentRole[]]),
    name: z.string().min(1).max(80),
    providerId: z.string().optional(),
    model: z.string().max(120).optional(),
    systemPrompt: z.string().max(4000).optional(),
    temperature: z.number().min(0).max(2).optional(),
    tools: z.array(z.string().max(32)).max(8).optional()
  });
  const teamBody = z.object({
    name: z.string().min(1).max(80),
    description: z.string().max(500).optional(),
    mode: z.enum(['sequential', 'parallel']).optional(),
    agents: z.array(agentBody).max(10).optional()
  });

  api.get('/teams', async (_req, res) => {
    res.json(await store.listTeams());
  });

  api.get('/teams/:id', async (req, res) => {
    const team = await store.getTeam(req.params.id);
    if (!team) throw new HttpError(404, 'Team not found');
    res.json(team);
  });

  api.post('/teams', async (req, res) => {
    const body = parse(teamBody, req.body);
    res.status(201).json(await store.createTeam(body));
  });

  api.patch('/teams/:id', async (req, res) => {
    const body = parse(teamBody.partial(), req.body);
    await store.updateTeam(req.params.id, body);
    res.json(await store.getTeam(req.params.id));
  });

  api.delete('/teams/:id', async (req, res) => {
    await store.deleteTeam(req.params.id);
    res.json({ ok: true });
  });

  /* ------------------------------ templates ------------------------------ */

  const templateBody = z.object({
    name: z.string().min(1).max(80),
    description: z.string().max(300).optional(),
    body: z.string().min(1).max(8000),
    tags: z.array(z.string().max(24)).max(10).optional()
  });

  api.get('/templates', async (_req, res) => {
    res.json(await store.listTemplates());
  });

  api.post('/templates', async (req, res) => {
    const body = parse(templateBody, req.body);
    res.status(201).json(await store.createTemplate(body));
  });

  api.patch('/templates/:id', async (req, res) => {
    const body = parse(templateBody.partial(), req.body);
    await store.updateTemplate(req.params.id, body);
    res.json({ ok: true });
  });

  api.delete('/templates/:id', async (req, res) => {
    await store.deleteTemplate(req.params.id);
    res.json({ ok: true });
  });

  /* ------------------------------- projects ------------------------------ */

  const projectBody = z.object({
    name: z.string().min(1).max(80),
    description: z.string().max(500).optional(),
    settings: z.object({ redactPii: z.boolean().optional(), localOnly: z.boolean().optional() }).optional()
  });

  api.get('/projects', async (_req, res) => {
    res.json(await store.listProjects());
  });

  api.post('/projects', async (req, res) => {
    const body = parse(projectBody, req.body);
    res.status(201).json(await store.createProject(body));
  });

  api.patch('/projects/:id', async (req, res) => {
    const body = parse(projectBody.partial(), req.body);
    await store.updateProject(req.params.id, body);
    res.json({ ok: true });
  });

  api.delete('/projects/:id', async (req, res) => {
    await store.deleteProject(req.params.id);
    res.json({ ok: true });
  });

  const memoryBody = z.object({
    kind: z.string().max(24).optional(),
    title: z.string().max(120).optional(),
    content: z.string().min(1).max(8000),
    tags: z.array(z.string().max(24)).max(10).optional()
  });

  api.get('/projects/:id/memory', async (req, res) => {
    res.json(await store.listMemory(req.params.id));
  });

  api.get('/projects/:id/memory/search', async (req, res) => {
    const q = String(req.query.q ?? '');
    res.json(await deps.tools.searchMemory(req.params.id, q, 10));
  });

  api.post('/projects/:id/memory', async (req, res) => {
    const body = parse(memoryBody, req.body);
    res.status(201).json(await store.addMemory({ projectId: req.params.id, ...body }));
  });

  api.delete('/projects/:id/memory/:mid', async (req, res) => {
    await store.deleteMemory(req.params.mid);
    res.json({ ok: true });
  });

  /* --------------------------------- runs -------------------------------- */

  const runBody = z.object({
    projectId: z.string().optional(),
    teamId: z.string().optional(),
    kind: z.enum(['team', 'compare']).optional(),
    title: z.string().max(140).optional(),
    prompt: z.string().min(1).max(20000),
    mode: z.enum(['sequential', 'parallel']).optional(),
    options: z
      .object({
        webSearch: z.boolean().optional(),
        review: z.boolean().optional(),
        saveMemory: z.boolean().optional(),
        maxParallel: z.number().int().min(1).max(8).optional(),
        fileIds: z.array(z.string()).max(10).optional(),
        targets: z.array(z.object({ providerId: z.string(), model: z.string().max(120) })).max(6).optional(),
        mergeWith: z.object({ providerId: z.string(), model: z.string().max(120) }).optional()
      })
      .optional()
  });

  api.get('/runs', async (req, res) => {
    res.json(await store.listRuns({ projectId: req.query.projectId as string | undefined, limit: Number(req.query.limit ?? 100) }));
  });

  api.post('/runs', async (req, res) => {
    const body = parse(runBody, req.body);
    if (body.kind !== 'compare' && !body.teamId) throw new HttpError(400, 'teamId is required for team runs');
    if (body.kind === 'compare' && !(body.options?.targets?.length)) throw new HttpError(400, 'compare runs need options.targets');
    const run = await runs.create(body);
    res.status(201).json(run);
  });

  api.get('/runs/:id', async (req, res) => {
    const detail = await runs.detail(req.params.id);
    if (!detail) throw new HttpError(404, 'Run not found');
    res.json(detail);
  });

  api.post('/runs/:id/cancel', async (req, res) => {
    res.json(await runs.cancel(req.params.id));
  });

  api.get('/runs/:id/export', async (req, res) => {
    const format = String(req.query.format ?? 'md');
    const detail = await runs.detail(req.params.id);
    if (!detail) throw new HttpError(404, 'Run not found');
    const team = detail.run.teamId ? await store.getTeam(detail.run.teamId) : undefined;
    if (format === 'pdf') {
      res.setHeader('content-type', 'application/pdf');
      res.setHeader('content-disposition', `attachment; filename="${detail.run.id}.pdf"`);
      await buildPdf(detail.run, detail.tasks, team?.name, res);
      return;
    }
    const md = buildMarkdown(detail.run, detail.tasks, team?.name);
    res.setHeader('content-type', 'text/markdown; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${detail.run.id}.md"`);
    res.send(md);
  });

  api.post('/runs/:id/tasks/:taskId/vote', async (req, res) => {
    const body = parse(z.object({ vote: z.number().int().min(-1).max(1) }), req.body);
    const task = await store.getTask(req.params.taskId);
    if (!task || task.runId !== req.params.id) throw new HttpError(404, 'Task not found');
    const next = (task.vote ?? 0) + body.vote;
    await store.updateTask(task.id, { vote: next });
    res.json({ ok: true, vote: next });
  });

  /* -------------------------------- files -------------------------------- */

  api.post('/files', upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No file uploaded (field name must be "file")');
    const projectId = typeof req.body.projectId === 'string' && req.body.projectId ? req.body.projectId : undefined;
    const ext = path.extname(req.file.originalname).slice(1).toLowerCase();
    const isText = (req.file.mimetype?.startsWith('text/') ?? false) || TEXT_EXT.has(ext);
    let text: string | undefined;
    if (isText) {
      const raw = fs.readFileSync(req.file.path, 'utf8');
      text = raw.slice(0, 120_000);
    }
    const rec = await store.createFile({
      projectId,
      name: req.file.originalname,
      mime: req.file.mimetype,
      size: req.file.size,
      path: req.file.path,
      text
    });
    res.status(201).json(rec);
  });

  api.get('/files', async (req, res) => {
    res.json(await store.listFiles(req.query.projectId as string | undefined));
  });

  api.get('/files/:id/download', async (req, res) => {
    const f = await store.getFile(req.params.id);
    if (!f) throw new HttpError(404, 'File not found');
    res.download(f.path, f.name);
  });

  api.delete('/files/:id', async (req, res) => {
    const f = await store.getFile(req.params.id);
    if (f) {
      try {
        fs.unlinkSync(f.path);
      } catch {
        /* already gone */
      }
      await store.deleteFile(f.id);
    }
    res.json({ ok: true });
  });

  /* -------------------------------- usage -------------------------------- */

  api.get('/usage/summary', async (req, res) => {
    res.json(await usage.summary(req.query.projectId as string | undefined));
  });

  /* ------------------------------- settings ------------------------------ */

  api.get('/settings', async (_req, res) => {
    res.json(await settings.get());
  });

  const settingsBody = z.object({
    searchProvider: z.enum(['none', 'duckduckgo', 'tavily', 'brave']).optional(),
    tavilyKey: z.string().max(200).optional(),
    braveKey: z.string().max(200).optional(),
    privacy: z.object({ redactPii: z.boolean().optional(), localOnly: z.boolean().optional() }).optional(),
    currency: z.enum(['USD', 'EUR']).optional()
  });

  api.patch('/settings', async (req, res) => {
    const body = parse(settingsBody, req.body);
    res.json(await settings.update(body));
  });

  /* ----------------------------- tools & search --------------------------- */

  api.post('/search', async (req, res) => {
    const body = parse(z.object({ query: z.string().min(1).max(400) }), req.body);
    const s = await settings.get();
    res.json(await webSearch(s.searchProvider, { tavily: s.tavilyKey, brave: s.braveKey }, body.query, 5));
  });

  api.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  return api;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  log.error(`unhandled: ${err instanceof Error ? err.stack : String(err)}`);
  res.status(500).json({ error: err instanceof Error ? err.message : 'Internal error' });
}
