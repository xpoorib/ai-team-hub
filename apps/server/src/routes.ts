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
import { ROLES, ALL_ROLES } from './core/roles';
import { webSearch } from './core/search';
import { buildMarkdown } from './services/runs';
import { buildPdf } from './services/export';
import type { WorkspaceService } from './services/workspace';
import type { ApprovalService } from './services/approvals';
import type { AuthService } from './services/auth';
import { extractToken, sessionCookie } from './services/auth';
import type { WsHub } from './ws';
import { JURY_PERSPECTIVES } from './core/jury';
import { capabilitiesFor, taskTypeForRole, selectModel } from './core/router';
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
  workspace?: WorkspaceService;
  approvals?: ApprovalService;
  hub?: WsHub;
  auth?: AuthService;
  webOrigin?: string;
}): Router {
  const { store, providers, runs, usage, settings, workspace, approvals, hub, auth } = deps;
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
    res.json({ presets: PRESETS, roles: ROLES, roleOrder: ALL_ROLES, searchProvider: config.searchProvider, juryPerspectives: JURY_PERSPECTIVES.map((p) => ({ key: p.key, name: p.name })) });
  });

  /* -------------------------------- auth --------------------------------- */

  api.get('/auth/config', async (_req, res) => {
    const count = auth ? await auth.userCount() : 0;
    res.json({ registered: count > 0, allowRegistration: config.allowRegistration });
  });

  api.post('/auth/register', async (req, res) => {
    if (!auth) throw new HttpError(500, 'Auth not configured');
    const body = parse(z.object({ email: z.string().max(200), password: z.string().min(8).max(200), name: z.string().max(80).optional() }), req.body);
    const count = await auth.userCount();
    if (count > 0 && !config.allowRegistration) throw new HttpError(403, 'Registration is disabled');
    if (count > 0) {
      // later registrations require an authenticated admin
      const user = (req as unknown as { user?: { role: string } }).user;
      if (!user || user.role !== 'admin') throw new HttpError(403, 'Only admins can create accounts');
    }
    const result = await auth.register(body.email, body.password, body.name);
    if (!result.ok) throw new HttpError(400, result.error ?? 'Registration failed');
    res.setHeader('set-cookie', sessionCookie(result.token!));
    res.status(201).json({ user: result.user });
  });

  api.post('/auth/login', async (req, res) => {
    if (!auth) throw new HttpError(500, 'Auth not configured');
    const ip = req.ip ?? 'unknown';
    if (!auth.checkLoginRate(ip)) throw new HttpError(429, 'Too many login attempts — try again in a minute');
    const body = parse(z.object({ email: z.string().max(200), password: z.string().max(200) }), req.body);
    const result = await auth.login(body.email, body.password, req.headers['user-agent']);
    if (!result.ok) throw new HttpError(401, result.error ?? 'Login failed');
    res.setHeader('set-cookie', sessionCookie(result.token!));
    res.json({ user: result.user, token: result.token });
  });

  api.post('/auth/logout', async (req, res) => {
    await auth?.logout(extractToken(req as never));
    res.setHeader('set-cookie', 'hub_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    res.json({ ok: true });
  });

  api.get('/auth/me', async (req, res) => {
    const user = await auth?.me(extractToken(req as never));
    res.json({ user: user ?? null });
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

  /** Capability detection + health for a provider (never exposes secrets). */
  api.get('/providers/:id/capabilities', async (req, res) => {
    const p = await providers.get(req.params.id);
    if (!p) throw new HttpError(404, 'Provider not found');
    const expired = p.expiresAt !== undefined && p.expiresAt < Date.now();
    res.json({
      providerId: p.id,
      kind: p.kind,
      category: providerCategory(p),
      expired,
      expiresAt: p.expiresAt,
      health: p.status,
      models: p.models.map((m) => ({ ...capabilitiesFor(m), price: p.priceOverride?.[m] })),
      rateLimitHint: p.status?.message?.includes('429') ? 'rate-limited' : 'ok'
    });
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
        jury: z.boolean().optional(),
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

  api.post('/runs/:id/pause', async (req, res) => {
    res.json(await runs.pause(req.params.id));
  });

  api.post('/runs/:id/resume', async (req, res) => {
    res.json(await runs.resume(req.params.id));
  });

  /** Independent AI Jury on an already-completed run (post-hoc evaluation). */
  api.post('/runs/:id/jury', async (req, res) => {
    const detail = await runs.detail(req.params.id);
    if (!detail) throw new HttpError(404, 'Run not found');
    if (detail.run.kind !== 'team') throw new HttpError(400, 'Jury only applies to team runs');
    const outcome = await runs.runPostHocJury(detail.run);
    res.json(outcome);
  });

  api.get('/runs/:id/reviews', async (req, res) => {
    const run = await store.getRun(req.params.id);
    if (!run) throw new HttpError(404, 'Run not found');
    res.json(await store.listReviews(run.id));
  });

  api.get('/runs/:id/messages', async (req, res) => {
    const run = await store.getRun(req.params.id);
    if (!run) throw new HttpError(404, 'Run not found');
    res.json(await store.listMessages({ runId: run.id }));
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

  /* ------------------------------ approvals ------------------------------ */

  api.get('/approvals', async (req, res) => {
    if (!approvals) return res.json([]);
    res.json(await approvals.list({ status: req.query.status as 'pending' | undefined, runId: req.query.runId as string | undefined }));
  });

  api.post('/approvals/:id/decide', async (req, res) => {
    if (!approvals) throw new HttpError(400, 'Approval service not configured');
    const body = parse(z.object({ decision: z.enum(['approved', 'rejected']) }), req.body);
    const result = await approvals.decide(req.params.id, body.decision);
    if (!result) throw new HttpError(404, 'Approval not found');
    await store.audit({ action: `approval.${body.decision}`, target: req.params.id });
    res.json(result);
  });

  /* ---------------------------- notifications ---------------------------- */

  api.get('/notifications', async (req, res) => {
    res.json(await store.listNotifications({ unreadOnly: req.query.unread === '1', limit: Number(req.query.limit ?? 100) }));
  });

  api.post('/notifications/:id/read', async (req, res) => {
    await store.markNotificationRead(req.params.id);
    res.json({ ok: true });
  });

  api.post('/notifications/read-all', async (_req, res) => {
    await store.markAllNotificationsRead();
    res.json({ ok: true });
  });

  /* -------------------------------- audit -------------------------------- */

  api.get('/audit', async (_req, res) => {
    res.json(await store.listAudit(200));
  });

  /* ------------------------- project workspaces -------------------------- */

  api.get('/projects/:id/files/tree', async (req, res) => {
    if (!workspace) throw new HttpError(400, 'Workspace service not configured');
    const project = await store.getProject(req.params.id);
    if (!project) throw new HttpError(404, 'Project not found');
    res.json(workspace.list(project.id, String(req.query.path ?? '.'), Math.min(Number(req.query.depth ?? 4), 8)));
  });

  api.get('/projects/:id/files/content', async (req, res) => {
    if (!workspace) throw new HttpError(400, 'Workspace service not configured');
    const p = String(req.query.path ?? '');
    try {
      res.json({ path: p, content: workspace.read(req.params.id, p) });
    } catch (e) {
      throw new HttpError(404, (e as Error).message);
    }
  });

  api.put('/projects/:id/files', async (req, res) => {
    if (!workspace) throw new HttpError(400, 'Workspace service not configured');
    const body = parse(z.object({ path: z.string().min(1).max(400), content: z.string().max(2_000_000) }), req.body);
    const project = await store.getProject(req.params.id);
    if (!project) throw new HttpError(404, 'Project not found');
    const result = workspace.write(project.id, body.path, body.content);
    await store.audit({ action: 'workspace.write', target: `${project.id}:${result.path}` });
    res.status(201).json(result);
  });

  api.delete('/projects/:id/files', async (req, res) => {
    if (!workspace) throw new HttpError(400, 'Workspace service not configured');
    const p = String(req.query.path ?? '');
    try {
      workspace.remove(req.params.id, p);
      await store.audit({ action: 'workspace.delete', target: `${req.params.id}:${p}` });
      res.json({ ok: true });
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
  });

  api.post('/projects/:id/exec', async (req, res) => {
    if (!workspace) throw new HttpError(400, 'Workspace service not configured');
    const body = parse(
      z.object({ command: z.string().max(40), args: z.array(z.string().max(200)).max(6).optional() }),
      req.body
    );
    const result = await workspace.exec(req.params.id, body.command, body.args ?? [], { timeoutMs: 60_000 });
    await store.audit({ action: 'workspace.exec', target: `${req.params.id}:${result.command}`, detail: `exit ${result.code}` });
    res.json(result);
  });

  api.get('/projects/:id/export', async (req, res) => {
    if (!workspace) throw new HttpError(400, 'Workspace service not configured');
    const project = await store.getProject(req.params.id);
    if (!project) throw new HttpError(404, 'Project not found');
    const buf = workspace.zip(project.id);
    res.setHeader('content-type', 'application/zip');
    res.setHeader('content-disposition', `attachment; filename="${project.name.replace(/[^\w.-]+/g, '_')}.zip"`);
    res.send(buf);
  });

  api.post('/projects/:id/snapshot', async (req, res) => {
    if (!workspace) throw new HttpError(400, 'Workspace service not configured');
    const body = parse(z.object({ message: z.string().max(200).optional() }), req.body ?? {});
    res.json(await workspace.gitSnapshot(req.params.id, body.message ?? 'AI Team Hub snapshot'));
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

/** Explicit provider category for the UI (api · oauth · browser_session · local · mock). */
function providerCategory(p: { kind: string; local: boolean; oauth?: Record<string, string>; baseUrl?: string }): string {
  if (p.kind === 'mock') return 'mock';
  if (p.kind === 'web-session') return 'browser_session';
  if (p.local || (p.baseUrl && /localhost|127\.0\.0\.1/.test(p.baseUrl))) return 'local';
  if (p.oauth?.access_token || p.oauth?.clientId) return 'oauth';
  return 'api';
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  log.error(`unhandled: ${err instanceof Error ? err.stack : String(err)}`);
  res.status(500).json({ error: err instanceof Error ? err.message : 'Internal error' });
}
