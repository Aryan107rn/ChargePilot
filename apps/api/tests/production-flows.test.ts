import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { getConfig } from '../src/config/env.js';
import { signAccessToken } from '../src/shared/crypto.js';

vi.mock('../src/modules/vehicles/repository.js', async (original) => ({
  ...await original<Record<string, unknown>>(),
  listUserVehicles: vi.fn().mockResolvedValue([]),
}));

const record = { originLabel: 'Delhi', destinationLabel: 'Jaipur', actualDistanceKm: 280,
  predictedEnergyKwh: 45, actualEnergyKwh: 47, totalChargeTimeMin: 30, actualCostInr: 480 };
async function auth() {
  return 'Bearer ' + await signAccessToken({ sub: randomUUID(), email: 'flow-test@example.invalid', role: 'USER' }, getConfig().JWT_ACCESS_SECRET, 900);
}

describe('Production user flows', () => {
  it('keeps guest history private across requests, reloads and separate app instances', async () => {
    const a = request.agent(createApp());
    const created = await a.post('/api/v1/analytics/trips').send(record);
    expect(created.status).toBe(201);
    const id = created.body.report.tripId;
    const cookie = created.headers['set-cookie'][0].split(';')[0];
    const reloaded = await request(createApp()).get('/api/v1/analytics/summary').set('Cookie', cookie);
    expect(reloaded.body.reports.map((r: { tripId: string }) => r.tripId)).toContain(id);
    const other = request.agent(createApp());
    expect((await other.get('/api/v1/analytics/summary')).body.tripCount).toBe(0);
    expect((await other.delete('/api/v1/analytics/trips/' + id)).status).toBe(404);
    expect((await a.get('/api/v1/analytics/export?format=csv')).text).toContain('Jaipur');
    expect((await a.delete('/api/v1/analytics/trips/' + id)).status).toBe(204);
    expect((await a.get('/api/v1/analytics/summary')).body.tripCount).toBe(0);
  });

  it('asks the client to refresh an invalid session instead of showing guest history', async () => {
    const response = await request(createApp()).get('/api/v1/analytics/summary').set('Authorization', 'Bearer expired');
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('TOKEN_INVALID');
  });

  it('records trip completion once when the same event is retried after a cold start', async () => {
    const id = 'trip-' + randomUUID();
    const token = await auth();
    const event = { clientEventId: randomUUID(), eventType: 'TRIP_ENDED', recordedAt: new Date().toISOString(),
      socPct: 28, lat: 26.9, lng: 75.78, payload: record };
    expect((await request(createApp()).post('/api/v1/trips/' + id + '/events').set('Authorization', token).send(event)).status).toBe(202);
    const history = await request(createApp()).get('/api/v1/trips/history').set('Authorization', token);
    expect(history.body.trips).toHaveLength(1);
    expect(history.body.trips[0].tripId).toBe(id);
    expect((await request(createApp()).post('/api/v1/trips/' + id + '/events').set('Authorization', token).send(event)).status).toBe(200);
    expect((await request(createApp()).get('/api/v1/trips/history').set('Authorization', token)).body.trips).toHaveLength(1);
  });

  it('saves a catalog variant, updates its battery, reuses it for range prediction and enforces garage ownership', async () => {
    const app = createApp();
    const token = await auth();
    const other = await auth();
    const variantId = 'india-2026:ev-in-009';
    expect((await request(app).post('/api/v1/garage/catalog').send({ variantId })).status).toBe(401);
    const created = await request(app).post('/api/v1/garage/catalog').set('Authorization', token).send({ variantId });
    expect(created.status).toBe(201);
    const id = created.body.vehicle.id;
    const duplicate = await request(app).post('/api/v1/garage/catalog').set('Authorization', token).send({ variantId });
    expect(duplicate.body.vehicle.id).toBe(id);
    expect((await request(app).get('/api/v1/garage').set('Authorization', other)).body.vehicles).toHaveLength(0);
    const saved = await request(app).get('/api/v1/garage').set('Authorization', token);
    expect(saved.body.vehicles[0].variant.grossCapacityKwh).toBe(45);
    expect((await request(app).post('/api/v1/garage/' + id + '/battery-readings').set('Authorization', token).send({ socPct: 72 })).status).toBe(201);
    expect((await request(app).get('/api/v1/garage').set('Authorization', token)).body.vehicles[0].currentSocPct).toBe(72);
    expect((await request(app).post('/api/v1/range/predict').send({ variantId, socPct: 72 })).status).toBe(200);
    expect((await request(app).delete('/api/v1/garage/' + id).set('Authorization', token)).status).toBe(204);
  });
});
