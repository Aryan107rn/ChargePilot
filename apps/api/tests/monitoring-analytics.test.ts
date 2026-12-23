import { describe, expect, it } from 'vitest';
import {
  computeStationReliability,
  formatAnalyticsCsv,
  updateCalibrationFactor,
} from '../src/modules/analytics/engines.js';
import {
  processJourneyEvent,
  type JourneyMonitorState,
} from '../src/modules/journey-monitoring/monitor.js';
import { NotificationDeduplicator } from '../src/modules/notifications/engine.js';

describe('Journey monitoring, notifications, calibration & reliability', () => {
  it('rejects duplicate clientEventId and out-of-order GPS timestamps', () => {
    const state: JourneyMonitorState = {
      tripId: 't1',
      lastSeqNo: 0,
      seenClientEventIds: new Set(),
      lastRecordedAtMs: 0,
      consecutiveOffRouteFixes: 0,
      currentLat: 21.1458,
      currentLng: 79.0882,
      currentSocPct: 90,
      completedStopIds: new Set(),
      missedStopIds: new Set(),
      routeCoordinates: [
        [79.0882, 21.1458],
        [75.3433, 19.9182],
        [72.8777, 19.076],
      ],
      plannedStops: [],
    };

    const first = processJourneyEvent(state, {
      clientEventId: '11111111-1111-4111-8111-111111111111',
      eventType: 'GPS_FIX',
      lat: 21.1458,
      lng: 79.0882,
      socPct: 88,
      recordedAt: '2026-12-21T10:00:00.000Z',
    });
    expect(first.accepted).toBe(true);
    expect(first.seqNo).toBe(1);

    const dup = processJourneyEvent(state, {
      clientEventId: '11111111-1111-4111-8111-111111111111',
      eventType: 'GPS_FIX',
      lat: 21.1458,
      lng: 79.0882,
      recordedAt: '2026-12-21T10:01:00.000Z',
    });
    expect(dup.accepted).toBe(false);
    expect(dup.reason).toBe('DUPLICATE_EVENT');

    const older = processJourneyEvent(state, {
      clientEventId: '22222222-2222-4222-8222-222222222222',
      eventType: 'GPS_FIX',
      lat: 21.1458,
      lng: 79.0882,
      recordedAt: '2026-12-21T09:50:00.000Z',
    });
    expect(older.accepted).toBe(false);
    expect(older.reason).toBe('OUT_OF_ORDER_TIMESTAMP');
  });

  it('Scenario 5: applies 3-fix hysteresis before raising route deviation alert', () => {
    const state: JourneyMonitorState = {
      tripId: 't2',
      lastSeqNo: 0,
      seenClientEventIds: new Set(),
      lastRecordedAtMs: 0,
      consecutiveOffRouteFixes: 0,
      currentLat: 21.1458,
      currentLng: 79.0882,
      currentSocPct: 80,
      completedStopIds: new Set(),
      missedStopIds: new Set(),
      routeCoordinates: [
        [79.0882, 21.1458],
        [72.8777, 19.076],
      ],
      plannedStops: [],
    };

    const r1 = processJourneyEvent(state, {
      clientEventId: '33333333-3333-4333-8333-333333333331',
      eventType: 'GPS_FIX',
      lat: 21.5,
      lng: 79.5,
      recordedAt: '2026-12-21T10:01:00.000Z',
    });
    const r2 = processJourneyEvent(state, {
      clientEventId: '33333333-3333-4333-8333-333333333332',
      eventType: 'GPS_FIX',
      lat: 21.52,
      lng: 79.52,
      recordedAt: '2026-12-21T10:02:00.000Z',
    });
    const r3 = processJourneyEvent(state, {
      clientEventId: '33333333-3333-4333-8333-333333333333',
      eventType: 'GPS_FIX',
      lat: 21.54,
      lng: 79.54,
      recordedAt: '2026-12-21T10:03:00.000Z',
    });
    expect(r1.routeDeviated).toBe(false);
    expect(r2.routeDeviated).toBe(false);
    expect(r3.routeDeviated).toBe(true);
  });

  it('deduplicates repeated notifications within cooldown window', () => {
    const dedup = new NotificationDeduplicator();
    const n1 = dedup.emit(
      {
        tripId: 't1',
        kind: 'LOW_BATTERY',
        severity: 'WARNING',
        title: 'Low battery',
        body: 'Below 20%',
        dedupKey: 'low:t1',
      },
      1_000_000,
      60_000,
    );
    const n2 = dedup.emit(
      {
        tripId: 't1',
        kind: 'LOW_BATTERY',
        severity: 'WARNING',
        title: 'Low battery',
        body: 'Below 19%',
        dedupKey: 'low:t1',
      },
      1_020_000,
      60_000,
    );
    const n3 = dedup.emit(
      {
        tripId: 't1',
        kind: 'LOW_BATTERY',
        severity: 'WARNING',
        title: 'Low battery',
        body: 'Below 15%',
        dedupKey: 'low:t1',
      },
      1_090_000,
      60_000,
    );
    expect(n1).not.toBeNull();
    expect(n2).toBeNull();
    expect(n3).not.toBeNull();
  });

  it('never fabricates station reliability score with insufficient observations', () => {
    const low = computeStationReliability({
      successfulSessions: 2,
      workingReports: 1,
      outageReports: 0,
      connectorFaultReports: 0,
      uptimeObservationsPct: null,
      lastObservedHoursAgo: 12,
    });
    expect(low.score).toBeNull();
    expect(low.confidenceLevel).toBe('INSUFFICIENT_DATA');

    const sufficient = computeStationReliability({
      successfulSessions: 14,
      workingReports: 8,
      outageReports: 1,
      connectorFaultReports: 0,
      uptimeObservationsPct: 96,
      lastObservedHoursAgo: 10,
    });
    expect(sufficient.score).toBeGreaterThanOrEqual(80);
    expect(sufficient.confidenceLevel).toBe('HIGH');
  });

  it('clamps EWMA personalized calibration and requires 3 samples before applying', () => {
    const s1 = updateCalibrationFactor({
      currentFactor: 1.0,
      sampleCount: 0,
      predictedEnergyKwh: 100,
      actualEnergyKwh: 112,
    });
    expect(s1.applied).toBe(false);

    const outlier = updateCalibrationFactor({
      currentFactor: 1.05,
      sampleCount: 3,
      predictedEnergyKwh: 100,
      actualEnergyKwh: 500, // impossible outlier
    });
    expect(outlier.applied).toBe(false);
    expect(outlier.factor).toBe(1.05);

    const s3 = updateCalibrationFactor({
      currentFactor: 1.1,
      sampleCount: 2,
      predictedEnergyKwh: 100,
      actualEnergyKwh: 150, // clamped to 1.35
    });
    expect(s3.applied).toBe(true);
    expect(s3.factor).toBeLessThanOrEqual(1.35);
  });

  it('formats analytics CSV cleanly', () => {
    const csv = formatAnalyticsCsv([
      {
        tripId: 't1',
        originLabel: 'Nagpur',
        destinationLabel: 'Mumbai',
        actualDistanceKm: 790,
        predictedEnergyKwh: 120,
        actualEnergyKwh: 125,
        avgWhPerKm: 158,
        predictedVsActualErrorPct: 4.2,
        chargingSessionCount: 2,
        totalChargeTimeMin: 68,
        predictedCostInr: 1900,
        actualCostInr: 2050,
        efficiencyScore: 94,
        updatedCalibrationFactor: 1.04,
        completedAt: '2026-12-21T12:00:00Z',
      },
    ]);
    expect(csv).toContain('tripId,originLabel');
    expect(csv).toContain('Nagpur,Mumbai,790');
  });
});
