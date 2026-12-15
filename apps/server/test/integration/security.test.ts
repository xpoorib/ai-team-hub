import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestHub, type TestHub } from '../helpers';

/**
 * End-to-end security guarantees:
 *  - provider credentials are encrypted at rest and never leave the server
 *  - passwords / session tokens are stored only as hashes
 *  - API responses never leak secrets (keys, headers, oauth material)
 */
describe('security: secrets', () => {
  let hub: TestHub;

  beforeEach(async () => {
    hub = await createTestHub();
  });
  afterEach(async () => {
    await hub.close();
  });

  it('encrypts provider API keys at rest (raw DB row has no plaintext)', async () => {
    const p = await hub.store.createProvider({
      name: 'Secretive',
      kind: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKeyEnc: undefined, // ProviderService handles encryption; set below via service
      models: ['m1']
    });
    // store through the service path the API uses
    const { ProviderService } = await import('../../src/services/providers');
    const svc = new ProviderService(hub.store);
    const created = await svc.create({
      name: 'WithKey',
      kind: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-super-secret-abcdef123456',
      headers: { 'X-Custom-Auth': 'header-secret-value-xyz' },
      models: ['gpt-x']
    });

    const row = (await hub.store.get<{ api_key_enc: string; headers: string }>(
      'SELECT api_key_enc, headers FROM providers WHERE id = ?',
      [created.id]
    ))!;
    expect(row).toBeTruthy();
    const dump = JSON.stringify(row);
    expect(dump).not.toContain('sk-super-secret-abcdef123456');
    expect(dump).not.toContain('header-secret-value-xyz');
    expect(String(row.api_key_enc)).toMatch(/^v1:/); // AES-GCM envelope
    const storedHeaders = JSON.parse(row.headers) as Record<string, string>;
    expect(String(storedHeaders.__enc)).toMatch(/^v1:/); // sealed bundle
    expect(p).toBeTruthy();
  });

  it('never returns raw credentials from GET /providers', async () => {
    const { ProviderService } = await import('../../src/services/providers');
    const svc = new ProviderService(hub.store);
    const created = await svc.create({
      name: 'LeakCheck',
      kind: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-super-secret-abcdef123456',
      headers: { 'X-Custom-Auth': 'header-secret-value-xyz' },
      models: ['gpt-x']
    });

    const res = await request(hub.app).get('/api/v1/providers');
    expect(res.status).toBe(200);
    const body = JSON.stringify(res.body);
    expect(body).not.toContain('sk-super-secret-abcdef123456');
    expect(body).not.toContain('header-secret-value-xyz');
    expect(body).not.toContain('apiKeyEnc');
    expect(body).not.toContain('__enc');

    const me = res.body.find((x: { id: string }) => x.id === created.id);
    expect(me.hasKey).toBe(true);
    expect(me.headerNames).toEqual(['X-Custom-Auth']);
    // preview is masked, never the full key
    expect(me.keyPreview).not.toBe('sk-super-secret-abcdef123456');
    expect(String(me.keyPreview)).toContain('…');
  });

  it('caps /providers/:id/capabilities output to non-sensitive fields', async () => {
    const { ProviderService } = await import('../../src/services/providers');
    const svc = new ProviderService(hub.store);
    const created = await svc.create({
      name: 'CapCheck',
      kind: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-super-secret-abcdef123456',
      models: ['gpt-x']
    });
    const res = await request(hub.app).get(`/api/v1/providers/${created.id}/capabilities`);
    expect(res.status).toBe(200);
    const body = JSON.stringify(res.body);
    expect(body).not.toContain('sk-super-secret-abcdef123456');
    expect(body).not.toContain('apiKeyEnc');
    expect(body).not.toContain('__enc');
    expect(res.body).toHaveProperty('providerId');
    expect(res.body).toHaveProperty('models');
    expect(res.body).toHaveProperty('category');
  });

  it('stores passwords only as salted hashes', async () => {
    const { AuthService } = await import('../../src/services/auth');
    const auth = new AuthService(hub.store);
    const r = await auth.register('alice@example.com', 'correct-horse-battery', 'Alice');
    expect(r.ok).toBe(true);

    const row = await hub.store.get<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE email = ?',
      ['alice@example.com']
    );
    expect(row?.password_hash).toBeTruthy();
    expect(row?.password_hash).not.toContain('correct-horse-battery');
    const [saltHex, hashHex] = String(row?.password_hash).split(':');
    expect(saltHex).toMatch(/^[0-9a-f]+$/);
    expect(hashHex).toMatch(/^[0-9a-f]+$/);
    expect(saltHex.length).toBeGreaterThanOrEqual(32);
  });

  it('stores session tokens only as SHA-256 hashes', async () => {
    const { AuthService } = await import('../../src/services/auth');
    const auth = new AuthService(hub.store);
    const r = await auth.register('bob@example.com', 'another-strong-pass', 'Bob');
    expect(r.ok).toBe(true);
    expect(r.token).toBeTruthy();

    const rows = await hub.store.all<{ token_hash: string }>('SELECT token_hash FROM sessions');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.token_hash).not.toBe(r.token);
      expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/); // sha256 hex
    }
    // …but the raw token still resolves to the user
    const resolved = await auth.resolve(r.token);
    expect(resolved?.email).toBe('bob@example.com');
  });

  it('requires auth on provider mutations once a user exists', async () => {
    const { AuthService } = await import('../../src/services/auth');
    await new AuthService(hub.store).register('carol@example.com', 'strong-password-1');

    const anon = await request(hub.app).post('/api/v1/providers').send({
      name: 'Nope',
      kind: 'openai',
      models: ['m']
    });
    expect(anon.status).toBe(401);

    const badToken = await request(hub.app)
      .get('/api/v1/providers')
      .set('Authorization', 'Bearer forged-token-value');
    expect(badToken.status).toBe(401);
  });

  it('rejects oversized/invalid provider bodies (input validation)', async () => {
    const { AuthService } = await import('../../src/services/auth');
    const auth = new AuthService(hub.store);
    const r = await auth.register('dave@example.com', 'strong-password-1');
    expect(r.ok).toBe(true);
    const cookie = `hub_session=${r.token}`;

    const noName = await request(hub.app)
      .post('/api/v1/providers')
      .set('Cookie', cookie)
      .send({ kind: 'openai', models: [] });
    expect(noName.status).toBe(400);

    const badKind = await request(hub.app)
      .post('/api/v1/providers')
      .set('Cookie', cookie)
      .send({ name: 'x', kind: 'telepathy', models: [] });
    expect(badKind.status).toBe(400);

    const badUrl = await request(hub.app)
      .post('/api/v1/providers')
      .set('Cookie', cookie)
      .send({ name: 'x', kind: 'openai', baseUrl: 'not-a-url', models: [] });
    expect(badUrl.status).toBe(400);
  });
});
