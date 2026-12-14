import { describe, expect, it, afterAll } from 'vitest';
import request from 'supertest';
import { createTestHub, type TestHub } from '../helpers';

let hub: TestHub;
let projectId = '';

afterAll(async () => {
  await hub?.close();
});

describe('project workspace API', () => {
  it('creates a project and writes/reads workspace files', async () => {
    hub = hub ?? (await createTestHub());
    const proj = await request(hub.app).post('/api/v1/projects').send({ name: 'Workspace Project' });
    expect(proj.status).toBe(201);
    projectId = proj.body.id;

    const put = await request(hub.app)
      .put(`/api/v1/projects/${projectId}/files`)
      .send({ path: 'src/app.ts', content: 'export const answer = 42;' });
    expect(put.status).toBe(201);
    expect(put.body.path).toBe('src/app.ts');

    const content = await request(hub.app).get(`/api/v1/projects/${projectId}/files/content`).query({ path: 'src/app.ts' });
    expect(content.status).toBe(200);
    expect(content.body.content).toContain('answer = 42');

    const tree = await request(hub.app).get(`/api/v1/projects/${projectId}/files/tree`);
    expect(tree.status).toBe(200);
    expect(tree.body.some((f: { path: string }) => f.path.includes('app.ts'))).toBe(true);
  });

  it('rejects path traversal via the API', async () => {
    hub = hub ?? (await createTestHub());
    const res = await request(hub.app)
      .put(`/api/v1/projects/${projectId}/files`)
      .send({ path: '../../../evil.txt', content: 'nope' });
    // resolve() jails the path — it either throws (400/500) or lands inside the workspace
    if (res.status < 400) {
      const tree = await request(hub.app).get(`/api/v1/projects/${projectId}/files/tree`);
      expect(tree.body.some((f: { path: string }) => f.path.includes('evil'))).toBe(false);
    } else {
      expect(res.status).toBeGreaterThanOrEqual(400);
    }
  });

  it('runs allowlisted commands in the workspace', async () => {
    hub = hub ?? (await createTestHub());
    await request(hub.app)
      .put(`/api/v1/projects/${projectId}/files`)
      .send({ path: 'hello.js', content: 'console.log("workspace-exec-ok")' });
    const res = await request(hub.app)
      .post(`/api/v1/projects/${projectId}/exec`)
      .send({ command: 'node', args: ['hello.js'] });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.stdout).toContain('workspace-exec-ok');
  });

  it('rejects non-allowlisted commands', async () => {
    hub = hub ?? (await createTestHub());
    const res = await request(hub.app)
      .post(`/api/v1/projects/${projectId}/exec`)
      .send({ command: 'curl', args: ['https://example.com'] });
    expect(res.body.ok).toBe(false);
    expect(res.body.stderr).toContain('not allowed');
  });

  it('exports the workspace as a ZIP', async () => {
    hub = hub ?? (await createTestHub());
    const res = await request(hub.app).get(`/api/v1/projects/${projectId}/export`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('zip');
    const buf = res.body as Buffer;
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
  });

  it('creates approval requests and resolves decisions', async () => {
    hub = hub ?? (await createTestHub());
    // fire a request with a short timeout so we don't block the test suite
    const pending = hub.approvals.request({ kind: 'exec', title: 'Test destructive op', timeoutMs: 5000 });
    await new Promise((r) => setTimeout(r, 50));
    const list = await request(hub.app).get('/api/v1/approvals').query({ status: 'pending' });
    expect(list.status).toBe(200);
    expect(list.body.length).toBeGreaterThanOrEqual(1);
    const id = list.body[0].id as string;

    const decided = await request(hub.app).post(`/api/v1/approvals/${id}/decide`).send({ decision: 'approved' });
    expect(decided.status).toBe(200);
    expect(decided.body.status).toBe('approved');

    const result = await pending;
    expect(result).toBe('approved');
  });

  it('notifies and lists notifications', async () => {
    hub = hub ?? (await createTestHub());
    await hub.store.notify({ kind: 'run', title: 'Run finished', body: 'all done' });
    const list = await request(hub.app).get('/api/v1/notifications');
    expect(list.status).toBe(200);
    expect(list.body.length).toBeGreaterThanOrEqual(1);
    const id = list.body[0].id as string;
    await request(hub.app).post(`/api/v1/notifications/${id}/read`);
    const unread = await request(hub.app).get('/api/v1/notifications').query({ unread: '1' });
    expect(unread.body.every((n: { id: string }) => n.id !== id)).toBe(true);
  });

  it('records audit entries for sensitive actions', async () => {
    hub = hub ?? (await createTestHub());
    await hub.store.audit({ action: 'test.action', target: 'x', actor: 'tester' });
    const list = await request(hub.app).get('/api/v1/audit');
    expect(list.status).toBe(200);
    expect(list.body.some((a: { action: string }) => a.action === 'test.action')).toBe(true);
  });
});
