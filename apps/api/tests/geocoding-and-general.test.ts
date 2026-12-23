import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { roadLabels } from '../src/integrations/maps/routing.service.js';
import { createApp } from '../src/app.js';
import { searchLocalIndiaPlaces } from '../src/integrations/maps/geocoding.service.js';

describe('General-purpose India geocoding & arbitrary route support', () => {
  it('finds arbitrary Indian cities in the local fallback index without hardcoding one corridor', () => {
    const pune = searchLocalIndiaPlaces('pune');
    expect(pune.length).toBeGreaterThanOrEqual(1);
    expect(pune[0]!.label).toBe('Pune');

    const jaipur = searchLocalIndiaPlaces('jaipur');
    expect(jaipur.length).toBeGreaterThanOrEqual(1);
    expect(jaipur[0]!.label).toBe('Jaipur');

    const kochi = searchLocalIndiaPlaces('kochi');
    expect(kochi.length).toBeGreaterThanOrEqual(1);
    expect(kochi[0]!.label).toBe('Kochi');
  });

  it('serves GET /api/v1/trips/history cleanly', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/trips/history');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.trips)).toBe(true);
  });

  it('serves GET /api/v1/catalog/vehicles even without PostgreSQL', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/catalog/vehicles');
    expect(res.status).toBe(200);
    expect(res.body.vehicles.length).toBeGreaterThanOrEqual(10);
  });
});

describe('Road names in route selection', () => {
  const road = (steps: Array<{ distance: number; ref?: string; name?: string }>) => ({
    distance: 100, duration: 50, geometry: { coordinates: [] },
    legs: [{ distance: 100, duration: 50, steps }],
  });

  it('uses the dominant road across steps and preserves named expressways and via towns', () => {
    expect(roadLabels([
      road([{ distance: 40, name: 'Local Road' }, { distance: 30, ref: 'NH48' }, { distance: 30, ref: 'NH 48' }]),
      road([{ distance: 100, ref: 'NE4', name: 'Delhi - Vadodara Expressway' }]),
      { ...road([{ distance: 100, ref: 'NH53' }]), via: 'Jalgaon' },
      road([]),
    ])).toEqual(['Via NH 48', 'Via Delhi - Vadodara Expressway', 'Via Jalgaon', 'Route 4']);
  });

  it('distinguishes branches that share a highway', () => {
    const highway = { distance: 80, ref: 'NH48' };
    expect(roadLabels([
      road([highway, { distance: 20, name: 'East Road' }]),
      road([highway, { distance: 20, name: 'West Road' }]),
    ])).toEqual(['Via NH 48 and East Road', 'Via NH 48 and West Road']);
  });
});
