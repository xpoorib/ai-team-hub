import { describe, expect, it, afterAll } from 'vitest';
import request from 'supertest';
import { createTestHub, type TestHub } from '../helpers';

let hub: TestHub;

afterAll(async () => {
  await hub?.close();
});

describe('accounts & sessions', () => {
  it('registers the first user as admin, logs in and issues sessions', async () => {
    hub = hub ?? (await createTestHub());

    const cfg = await request(hub.app).get('/api/v1/auth/config');
    expect(cfg.status).toBe(200);
    expect(cfg.body.registered).toBe(false);

    const reg = await request(hub.app)
      .post('/api/v1/auth/register')
      .send({ email: 'owner@example.com', password: 'supersecret1', name: 'Owner' });
    expect(reg.status).toBe(201);
    expect(reg.body.user.role).toBe('admin');
    const setCookie = reg.headers['set-cookie'];
    expect(setCookie).toBeTruthy();
    expect(String(setCookie)).toContain('hub_session=');
    expect(String(setCookie)).toContain('HttpOnly');

    const cookie = String(Array.isArray(setCookie) ? setCookie[0] : setCookie).split(';')[0];
    const me = await request(hub.app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.body.user.email).toBe('owner@example.com');
  });

  it('rejects bad credentials with 401', async () => {
    hub = hub ?? (await createTestHub());
    const bad = await request(hub.app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@example.com', password: 'wrong-password' });
    expect(bad.status).toBe(401);
  });

  it('requires auth on API routes once a user exists', async () => {
    hub = hub ?? (await createTestHub());
    const teams = await request(hub.app).get('/api/v1/teams');
    expect(teams.status).toBe(401);
    expect(teams.body.error).toMatch(/log in/i);
  });

  it('accepts a valid bearer session token', async () => {
    hub = hub ?? (await createTestHub());
    const login = await request(hub.app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@example.com', password: 'supersecret1' });
    expect(login.status).toBe(200);
    const token = login.body.token as string;
    expect(token).toBeTruthy();

    const teams = await request(hub.app).get('/api/v1/teams').set('Authorization', `Bearer ${token}`);
    expect(teams.status).toBe(200);
    expect(Array.isArray(teams.body)).toBe(true);
  });

  it('logs out (kills the session)', async () => {
    hub = hub ?? (await createTestHub());
    const login = await request(hub.app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@example.com', password: 'supersecret1' });
    const token = login.body.token as string;
    const out = await request(hub.app).post('/api/v1/auth/logout').set('Authorization', `Bearer ${token}`);
    expect(out.status).toBe(200);
    const teams = await request(hub.app).get('/api/v1/teams').set('Authorization', `Bearer ${token}`);
    expect(teams.status).toBe(401);
  });

  it('health and meta stay open without auth', async () => {
    hub = hub ?? (await createTestHub());
    expect((await request(hub.app).get('/api/v1/health')).status).toBe(200);
    expect((await request(hub.app).get('/api/v1/meta')).status).toBe(200);
  });

  it('rate-limits repeated failed logins from one IP', async () => {
    hub = hub ?? (await createTestHub());
    let limited = false;
    for (let i = 0; i < 25; i++) {
      const r = await request(hub.app)
        .post('/api/v1/auth/login')
        .send({ email: 'owner@example.com', password: `nope-${i}` });
      if (r.status === 429) {
        limited = true;
        break;
      }
    }
    expect(limited).toBe(true);
  });
});
