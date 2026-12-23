import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  deduplicateExternalStations,
  searchLiveIndiaStations,
} from '../src/integrations/charging-providers/india-stations.service.js';
import { mapOcmPoi } from '../src/integrations/charging-providers/open-charge-map.adapter.js';
import { mapOverpassElement } from '../src/integrations/charging-providers/osm-overpass.adapter.js';
import type { ChargingStationProvider } from '../src/integrations/charging-providers/types.js';

describe('India charging station providers (OSM Overpass + OCM)', () => {
  it('parses OSM Overpass tags accurately and never fabricates live status', () => {
    const mapped = mapOverpassElement({
      type: 'node',
      id: 987654,
      lat: 21.1458,
      lon: 79.0882,
      tags: {
        name: 'Tata Power EV Hub',
        operator: 'Tata Power',
        opening_hours: '24/7',
        'socket:type2_combo': '2',
        'socket:type2_combo:output': '60 kW',
        'socket:type2': '1',
        'socket:type2:output': '7.4 kW',
        'addr:city': 'Nagpur',
        'addr:state': 'Maharashtra',
      },
    });

    expect(mapped).not.toBeNull();
    expect(mapped!.currentStatus).toBe('UNKNOWN');
    expect(mapped!.hasLiveStatus).toBe(false);
    expect(mapped!.is24x7).toBe(true);
    expect(mapped!.vehicleScope).toBe('CAR_OR_UNKNOWN');
    expect(mapped!.connectors).toHaveLength(2);
    expect(mapped!.connectors[0]).toMatchObject({
      connectorCode: 'CCS2',
      currentType: 'DC',
      maxPowerKw: 60,
      count: 2,
    });
  });

  it('flags known 2-wheeler-only hubs so 4W EV drivers are not misled', () => {
    const ather = mapOverpassElement({
      type: 'node',
      id: 1,
      lat: 12.97,
      lon: 77.59,
      tags: { name: 'Ather Grid Indiranagar', brand: 'Ather' },
    });
    const motoOnly = mapOverpassElement({
      type: 'node',
      id: 2,
      lat: 18.52,
      lon: 73.85,
      tags: { name: 'Scooter Point', motorcar: 'no', motorcycle: 'yes' },
    });
    expect(ather?.vehicleScope).toBe('TWO_WHEELER_ONLY');
    expect(motoOnly?.vehicleScope).toBe('TWO_WHEELER_ONLY');
  });

  it('maps Open Charge Map POIs and parses INR tariffs cleanly', () => {
    const mapped = mapOcmPoi({
      ID: 4242,
      OperatorInfo: { Title: 'Statiq' },
      AddressInfo: {
        Title: 'Statiq Highway Plaza',
        Town: 'Nashik',
        StateOrProvince: 'Maharashtra',
        Latitude: 19.9975,
        Longitude: 73.7898,
      },
      UsageCost: '₹19.50/kWh + GST',
      StatusType: { IsOperational: true },
      Connections: [
        {
          ConnectionType: { Title: 'CCS (Type 2)' },
          CurrentType: { Title: 'DC' },
          PowerKW: 60,
          Quantity: 2,
        },
      ],
    });

    expect(mapped).not.toBeNull();
    expect(mapped!.pricePerKwhInr).toBe(19.5);
    expect(mapped!.currentStatus).toBe('UNKNOWN'); // crowdsourced, not live EVSE feed
    expect(mapped!.connectors[0]?.connectorCode).toBe('CCS2');
  });

  it('deduplicates co-located stations within 80 m and keeps the richer record', () => {
    const sparse = mapOverpassElement({
      type: 'node',
      id: 10,
      lat: 19.076,
      lon: 72.8777,
      tags: { name: 'Generic EV Point' },
    })!;
    const rich = mapOcmPoi({
      ID: 20,
      OperatorInfo: { Title: 'ChargeZone' },
      AddressInfo: { Title: 'ChargeZone Hub', Latitude: 19.0762, Longitude: 72.8778 },
      UsageCost: '₹21/kWh',
      Connections: [{ ConnectionType: { Title: 'CCS (Type 2)' }, PowerKW: 120, Quantity: 2 }],
    })!;

    const deduped = deduplicateExternalStations([sparse, rich]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]!.externalId).toBe('ocm:20');
  });

  it('filters out 2W-only stations by default in searchLiveIndiaStations', async () => {
    const mockProvider: ChargingStationProvider = {
      code: 'OSM_OVERPASS',
      name: 'Mock OSM',
      attribution: 'mock',
      isConfigured: () => true,
      fetchByArea: async () => ({
        providerCode: 'OSM_OVERPASS',
        sourceName: 'Mock OSM',
        attribution: 'mock',
        fetchedAt: new Date().toISOString(),
        fromCache: false,
        stations: [
          mapOverpassElement({
            type: 'node',
            id: 1,
            lat: 18.52,
            lon: 73.85,
            tags: { name: 'Ather Grid Pune' },
          })!,
          mapOverpassElement({
            type: 'node',
            id: 2,
            lat: 18.53,
            lon: 73.86,
            tags: { name: 'Public DC Hub', 'socket:type2_combo': '2', 'socket:type2_combo:output': '60' },
          })!,
        ],
      }),
    };

    const carsOnly = await searchLiveIndiaStations(
      { lat: 18.52, lng: 73.85, radiusKm: 20, includeTwoWheelers: false },
      [mockProvider],
    );
    expect(carsOnly.stations).toHaveLength(1);
    expect(carsOnly.stations[0]!.name).toBe('Public DC Hub');

    const with2W = await searchLiveIndiaStations(
      { lat: 18.52, lng: 73.85, radiusKm: 20, includeTwoWheelers: true },
      [mockProvider],
    );
    expect(with2W.stations).toHaveLength(2);
  });

  it('validates India lat/lng bounds on GET /api/v1/stations/live-india', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/stations/live-india?lat=51.5&lng=-0.12'); // London
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});
