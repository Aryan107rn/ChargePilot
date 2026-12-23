import { describe, expect, it } from 'vitest';
import { deduplicateStations } from '../src/integrations/india-dataset/deduplicate.js';
import {
  canonicalOperator,
  isValidIndiaCoord,
  mapConnectorStandard,
  parseInrPrice,
  sanitizePowerKw,
  tokenJaccard,
} from '../src/integrations/india-dataset/normalize.js';
import { normalizeBeeRow } from '../src/integrations/india-dataset/sources/bee-stations.adapter.js';
import { normalizeReclaimRow } from '../src/integrations/india-dataset/sources/reclaim-chennai.adapter.js';
import { filterUnifiedStations } from '../src/integrations/india-dataset/store.js';

describe('India EV Dataset Normalization & Deduplication', () => {
  it('validates India coordinates and rejects invalid or out-of-bounds values', () => {
    expect(isValidIndiaCoord(19.076, 72.8777)).toBe(true);
    expect(isValidIndiaCoord(28.6139, 77.209)).toBe(true);
    expect(isValidIndiaCoord(0, 0)).toBe(false);
    expect(isValidIndiaCoord(51.5074, -0.1278)).toBe(false);
    expect(isValidIndiaCoord(Number.NaN, 77)).toBe(false);
  });

  it('sanitizes bogus crowdsourced power ratings (> 500 kW becomes null)', () => {
    expect(sanitizePowerKw(60)).toBe(60);
    expect(sanitizePowerKw('120 kW')).toBe(120);
    expect(sanitizePowerKw(1_000_000)).toBeNull();
    expect(sanitizePowerKw(-5)).toBeNull();
    expect(sanitizePowerKw(null)).toBeNull();
  });

  it('canonicalizes Indian CPO operator names, connectors, and INR tariffs', () => {
    expect(canonicalOperator('Tata Power EV Charging')).toBe('Tata Power EZ Charge');
    expect(canonicalOperator('HPCL eCharge')).toBe('HPCL eCharge');
    expect(canonicalOperator('ChargeZone India')).toBe('ChargeZone');
    expect(mapConnectorStandard('CCS2')).toEqual({ code: 'CCS2', currentType: 'DC' });
    expect(mapConnectorStandard('LEV_AC')).toEqual({ code: 'LEV_AC', currentType: 'AC' });
    expect(parseInrPrice('₹18.5/kWh')).toBe(18.5);
    expect(parseInrPrice('Free parking')).toBeNull();
    expect(tokenJaccard('Hotel Aishwarya Bhavan EV', 'Hotel Aishwarya Bhavan')).toBe(1);
  });

  it('merges true duplicate stations across BEE and reclaimchennai while preserving provenance', () => {
    const bee = normalizeBeeRow({
      id: 'evs_test_1',
      operator: 'Tata Power',
      state: 'Maharashtra',
      district: 'Mumbai',
      city: 'Mumbai',
      address: 'Bandra Kurla Complex, Mumbai',
      latitude: 19.0653,
      longitude: 72.8687,
      location_quality: 'ok',
      chargers: [{ type_raw: 'CCS2', standards: ['CCS2'], charger_kw: 60, count: 1 }],
      total_connectors: 2,
      max_power_kw: 60,
      vehicle_classes: ['four_wheeler'],
    })!;

    const reclaim = normalizeReclaimRow(
      {
        name: 'Tata Power BKC Hub',
        operator: 'Tata Power',
        state: 'Maharashtra',
        city: 'Mumbai',
        address: 'Bandra Kurla Complex, Mumbai 400051',
        lat: 19.0654,
        lng: 72.8688,
        connectors: [{ type: 'CCS2', power_kw: 60, current: 'DC', count: 2 }],
        pricing: '₹21/kWh',
        last_updated: '2026-11-15T00:00:00.000Z',
      },
      0,
    )!;

    const { unified, mergedCount } = deduplicateStations([bee, reclaim]);
    expect(unified).toHaveLength(1);
    expect(mergedCount).toBe(1);
    expect(unified[0]!.sourceCount).toBe(2);
    expect(unified[0]!.dataConfidence).toBe('HIGH');
    expect(unified[0]!.pricePerKwhInr).toBe(21);
    expect(unified[0]!.liveAvailability).toBe('UNKNOWN');
    expect(unified[0]!.sourceRecords).toHaveLength(2);
  });

  it('does NOT blindly merge different operators > 45 m apart with distinct names', () => {
    const a = normalizeReclaimRow(
      {
        name: 'Phoenix Mall East Wing',
        operator: 'Tata Power',
        state: 'Maharashtra',
        city: 'Pune',
        lat: 18.5621,
        lng: 73.9167,
        connectors: [{ type: 'CCS2', power_kw: 60, current: 'DC', count: 2 }],
      },
      1,
    )!;
    const b = normalizeReclaimRow(
      {
        name: 'Viman Nagar Plaza Parking',
        operator: 'Statiq',
        state: 'Maharashtra',
        city: 'Pune',
        lat: 18.5628,
        lng: 73.9172,
        connectors: [{ type: 'CCS2', power_kw: 30, current: 'DC', count: 1 }],
      },
      2,
    )!;

    const { unified, mergedCount } = deduplicateStations([a, b]);
    expect(unified).toHaveLength(2);
    expect(mergedCount).toBe(0);
  });

  it('filters stations accurately by connector, AC/DC, minKw, operator, and 4W compatibility', () => {
    const carDc = normalizeReclaimRow(
      {
        name: 'Highway Fast Hub',
        operator: 'Zeon Charging',
        state: 'Tamil Nadu',
        city: 'Trichy',
        lat: 10.7905,
        lng: 78.7047,
        connectors: [{ type: 'CCS2', power_kw: 120, current: 'DC', count: 2 }],
      },
      3,
    )!;
    const scooterAc = normalizeBeeRow({
      id: 'evs_2w_1',
      operator: 'Ather Grid',
      state: 'Karnataka',
      city: 'Bengaluru',
      latitude: 12.9716,
      longitude: 77.5946,
      location_quality: 'ok',
      chargers: [{ type_raw: 'LEV AC', standards: ['LEV_AC'], charger_kw: 3.3, count: 1 }],
      vehicle_classes: ['two_three_wheeler'],
    })!;

    const filtered = filterUnifiedStations([carDc, scooterAc], {
      connector: 'CCS2',
      currentType: 'DC',
      minKw: 60,
      excludeTwoWheelers: true,
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]!.name).toBe('Highway Fast Hub');
  });
});
