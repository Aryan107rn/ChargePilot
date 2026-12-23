import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('API HTTP contract & security guards', () => {
  const app = createApp();

  it('rejects unauthenticated access to protected user & admin routes', async () => {
    const garage = await request(app).get('/api/v1/garage');
    expect(garage.status).toBe(401);
    expect(garage.body.code).toBe('UNAUTHORIZED');

    const prefs = await request(app).get('/api/v1/users/me/preferences');
    expect(prefs.status).toBe(401);

    const admin = await request(app).get('/api/v1/admin/reports');
    expect(admin.status).toBe(401);
  });

  it('validates login and register payloads before touching database', async () => {
    const badReg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'not-an-email', password: '123', fullName: 'A' });
    expect(badReg.status).toBe(422);
    expect(badReg.body.code).toBe('VALIDATION_ERROR');
    expect(badReg.headers['x-request-id']).toBeTruthy();
  });

  it('validates /range/predict payload strictly', async () => {
    const res = await request(app)
      .post('/api/v1/range/predict')
      .send({ variantId: 'not-a-uuid', socPct: 140 });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('validates /stations/nearby coordinates', async () => {
    const res = await request(app).get('/api/v1/stations/nearby?lat=999&lng=79.08');
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('returns structured 404 for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('ROUTE_NOT_FOUND');
  });
});
