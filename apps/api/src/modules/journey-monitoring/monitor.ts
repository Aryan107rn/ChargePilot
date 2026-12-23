import type { PlannedStopDTO, TripEventInput } from '@chargepilot/shared';
import { haversineKm } from '../../integrations/charging-providers/resilient-fetch.js';

export interface JourneyMonitorState {
  tripId: string;
  lastSeqNo: number;
  seenClientEventIds: Set<string>;
  lastRecordedAtMs: number;
  consecutiveOffRouteFixes: number;
  currentLat: number;
  currentLng: number;
  currentSocPct: number;
  completedStopIds: Set<string>;
  missedStopIds: Set<string>;
  routeCoordinates: Array<[number, number]>; // [lng, lat]
  plannedStops: PlannedStopDTO[];
}

export interface MonitorEvaluation {
  accepted: boolean;
  reason?: 'DUPLICATE_EVENT' | 'OUT_OF_ORDER_TIMESTAMP';
  seqNo: number;
  distanceOffRouteKm: number;
  routeDeviated: boolean;
  missedStop: PlannedStopDTO | null;
  upcomingStop: PlannedStopDTO | null;
  distanceToUpcomingStopKm: number | null;
}

const OFF_ROUTE_THRESHOLD_KM = 0.8;
const OFF_ROUTE_HYSTERESIS_COUNT = 3;

export function minDistanceToPolylineKm(
  lat: number,
  lng: number,
  coords: Array<[number, number]>,
): number {
  if (coords.length === 0) return 0;
  let minKm = Number.POSITIVE_INFINITY;
  for (const [pLng, pLat] of coords) {
    const d = haversineKm(lat, lng, pLat, pLng);
    if (d < minKm) minKm = d;
  }
  return Math.round(minKm * 100) / 100;
}

/**
 * Pure idempotent event processor preventing duplicate/out-of-order GPS events
 * from corrupting live journey state, with deviation hysteresis and missed-stop detection.
 */
export function processJourneyEvent(
  state: JourneyMonitorState,
  event: TripEventInput,
): MonitorEvaluation {
  if (state.seenClientEventIds.has(event.clientEventId)) {
    return {
      accepted: false,
      reason: 'DUPLICATE_EVENT',
      seqNo: state.lastSeqNo,
      distanceOffRouteKm: 0,
      routeDeviated: false,
      missedStop: null,
      upcomingStop: null,
      distanceToUpcomingStopKm: null,
    };
  }

  const eventMs = new Date(event.recordedAt).getTime();
  if (event.eventType === 'GPS_FIX' && eventMs < state.lastRecordedAtMs) {
    return {
      accepted: false,
      reason: 'OUT_OF_ORDER_TIMESTAMP',
      seqNo: state.lastSeqNo,
      distanceOffRouteKm: 0,
      routeDeviated: false,
      missedStop: null,
      upcomingStop: null,
      distanceToUpcomingStopKm: null,
    };
  }

  state.seenClientEventIds.add(event.clientEventId);
  state.lastSeqNo += 1;
  if (eventMs > state.lastRecordedAtMs) state.lastRecordedAtMs = eventMs;

  if (event.socPct !== undefined) state.currentSocPct = event.socPct;
  if (event.lat !== undefined && event.lng !== undefined) {
    state.currentLat = event.lat;
    state.currentLng = event.lng;
  }

  let distOffRoute = 0;
  let routeDeviated = false;
  if (event.lat !== undefined && event.lng !== undefined && state.routeCoordinates.length > 0) {
    distOffRoute = minDistanceToPolylineKm(event.lat, event.lng, state.routeCoordinates);
    if (distOffRoute > OFF_ROUTE_THRESHOLD_KM) {
      state.consecutiveOffRouteFixes += 1;
      routeDeviated = state.consecutiveOffRouteFixes >= OFF_ROUTE_HYSTERESIS_COUNT;
    } else {
      state.consecutiveOffRouteFixes = 0;
    }
  }

  // Find next pending planned stop & detect missed stop
  const pendingStops = state.plannedStops.filter(
    (s) => !state.completedStopIds.has(s.stationId) && !state.missedStopIds.has(s.stationId),
  );
  const upcomingStop = pendingStops[0] ?? null;
  let missedStop: PlannedStopDTO | null = null;
  let distToUpcoming: number | null = null;

  if (upcomingStop && state.routeCoordinates.length > 0) {
    distToUpcoming =
      Math.round(haversineKm(state.currentLat, state.currentLng, upcomingStop.lat, upcomingStop.lng) * 10) / 10;

    // Detect missed stop if driver has passed the stop (closer to destination than stop is by > 12 km)
    const dest = state.routeCoordinates[state.routeCoordinates.length - 1]!;
    const stopDistToDest = haversineKm(upcomingStop.lat, upcomingStop.lng, dest[1], dest[0]);
    const userDistToDest = haversineKm(state.currentLat, state.currentLng, dest[1], dest[0]);
    if (userDistToDest + 12 < stopDistToDest && distToUpcoming > 8) {
      missedStop = upcomingStop;
      state.missedStopIds.add(upcomingStop.stationId);
    }
  }

  return {
    accepted: true,
    seqNo: state.lastSeqNo,
    distanceOffRouteKm: distOffRoute,
    routeDeviated,
    missedStop,
    upcomingStop: missedStop ? pendingStops[1] ?? null : upcomingStop,
    distanceToUpcomingStopKm: distToUpcoming,
  };
}
