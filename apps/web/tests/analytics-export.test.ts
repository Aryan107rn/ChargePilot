import { describe, expect, it } from 'vitest';
import type { JourneyAnalyticsReportDTO } from '@chargepilot/shared';
import { serializeAnalytics } from '../src/lib/analytics-export';

describe('History download', () => {
  it('exports the currently loaded account records with valid CSV escaping', () => {
    const report = { tripId: 'private-trip', originLabel: 'Delhi, India', destinationLabel: 'Hotel "A"', actualDistanceKm: 120 } as JourneyAnalyticsReportDTO;
    const csv = serializeAnalytics([report], 'csv');
    expect(csv).toContain('"Delhi, India"');
    expect(csv).toContain('"Hotel ""A"""');
    expect(JSON.parse(serializeAnalytics([report], 'json')).reports).toEqual([report]);
    expect(serializeAnalytics([], 'csv')).not.toContain('private-trip');
  });
});
