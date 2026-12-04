import { describe, expect, it, afterAll } from 'vitest';
import request from 'supertest';
import { createTestHub, type TestHub } from '../helpers';

let hub: TestHub;

afterAll(async () => {
  await hub?.close();
});

describe('REST API', () => {
  it('reports health', async () => {
    hub = hub ?? (await createTestHub());
    const res = await request(hub.app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('creates, lists and updates providers without ever leaking the key', async () => {
    hub = hub ?? (await createTestHub());
    const created = await request(hub.app)
      .post('/api/v1/providers')
      .send({ name: 'OpenAI main', kind: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-super-secret-value', models: ['gpt-4o'], defaultModel: 'gpt-4o' });
    expect(created.status).toBe(201);
    expect(created.body.id).toBeTruthy();

    const list = await request(hub.app).get('/api/v1/providers');
    const p = list.body.find((x: { id: string }) => x.id === created.body.id);
    expect(p.hasKey).toBe(true);
    expect(p.keyPreview).not.toContain('super-secret');
    expect(JSON.stringify(list.body)).not.toContain('sk-super-secret-value');
    expect(JSON.stringify(list.body)).not.toContain('api_key_enc');

    await request(hub.app).patch(`/api/v1/providers/${created.body.id}`).send({ enabled: false, priority: 5 });
    const after = await request(hub.app).get('/api/v1/providers');
    expect(after.body.find((x: { id: string }) => x.id === created.body.id).enabled).toBe(false);

    const del = await request(hub.app).delete(`/api/v1/providers/${created.body.id}`);
    expect(del.status).toBe(200);
  });

  it('manages teams with agents', async () => {
    hub = hub ?? (await createTestHub());
    const created = await request(hub.app)
      .post('/api/v1/teams')
      .send({
        name: 'Test Team',
        mode: 'parallel',
        agents: [
          { role: 'planner', name: 'P' },
          { role: 'researcher', name: 'R', tools: ['web_search'] },
          { role: 'writer', name: 'W' }
        ]
      });
    expect(created.status).toBe(201);
    expect(created.body.agents).toHaveLength(3);
    const id = created.body.id;

    const updated = await request(hub.app)
      .patch(`/api/v1/teams/${id}`)
      .send({ mode: 'sequential', agents: [{ role: 'planner', name: 'Solo' }] });
    expect(updated.body.mode).toBe('sequential');
    expect(updated.body.agents).toHaveLength(1);
  });

  it('validates bad input', async () => {
    hub = hub ?? (await createTestHub());
    const bad = await request(hub.app).post('/api/v1/providers').send({ name: 'X', kind: 'not-a-kind' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/Invalid request/);
  });

  it('stores project memory and searches it', async () => {
    hub = hub ?? (await createTestHub());
    const proj = await request(hub.app).post('/api/v1/projects').send({ name: 'Mem Project' });
    const pid = proj.body.id;

    await request(hub.app).post(`/api/v1/projects/${pid}/memory`).send({ title: 'Decision', content: 'We decided to use Kubernetes for the analytics dashboard deployment.' });
    const search = await request(hub.app).get(`/api/v1/projects/${pid}/memory/search?q=kubernetes deployment`);
    expect(search.body.length).toBeGreaterThanOrEqual(1);
    expect(search.body[0].content).toContain('Kubernetes');

    const list = await request(hub.app).get(`/api/v1/projects/${pid}/memory`);
    expect(list.body).toHaveLength(1);
  });

  it('accepts file uploads and extracts text', async () => {
    hub = hub ?? (await createTestHub());
    const proj = await request(hub.app).post('/api/v1/projects').send({ name: 'File Project' });
    const res = await request(hub.app)
      .post('/api/v1/files')
      .field('projectId', proj.body.id)
      .attach('file', Buffer.from('# Notes\nThe quarterly target is 42 widgets.'), 'notes.md');
    expect(res.status).toBe(201);
    expect(res.body.text).toContain('42 widgets');
    expect(res.body.name).toBe('notes.md');
  });

  it('updates settings', async () => {
    hub = hub ?? (await createTestHub());
    const res = await request(hub.app).patch('/api/v1/settings').send({ searchProvider: 'duckduckgo', privacy: { redactPii: true } });
    expect(res.body.searchProvider).toBe('duckduckgo');
    expect(res.body.privacy.redactPii).toBe(true);
    expect(res.body.privacy.localOnly).toBe(false);
    await request(hub.app).patch('/api/v1/settings').send({ searchProvider: 'none', privacy: { redactPii: false } });
  });

  it('requires the bearer token when HUB_TOKEN is set', async () => {
    process.env.HUB_TOKEN = 'test-token-123';
    // create a fresh hub so buildApp applies the token
    const h2 = await createTestHub();
    try {
      const denied = await request(h2.app).get('/api/v1/health');
      expect(denied.status).toBe(401);
      const allowed = await request(h2.app).get('/api/v1/health').set('Authorization', 'Bearer test-token-123');
      expect(allowed.status).toBe(200);
    } finally {
      delete process.env.HUB_TOKEN;
      await h2.close();
    }
  });
});
