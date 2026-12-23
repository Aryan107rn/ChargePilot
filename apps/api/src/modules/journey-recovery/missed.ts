import type { MissedReplan, MissedReplanInput, RouteAlternativeDTO, StationCheck } from '@chargepilot/shared';
import type { MapRoutingProvider } from '../../integrations/maps/routing.service.js';
import { computeCumulativeDistancesKm, projectPointOntoPolyline } from '../charging-optimizer/geometry.js';
import { optimizeChargingStops, type OptimizerInput, type OptimizerStationCandidate } from '../charging-optimizer/optimizer.js';

export async function replanMissedStop(
  input: MissedReplanInput,
  vehicle: Pick<OptimizerInput, 'vehicle' | 'vehicleConnectorCodes'>,
  router: MapRoutingProvider,
  stationsFor: (route: RouteAlternativeDTO) => Promise<OptimizerStationCandidate[]>,
): Promise<MissedReplan> {
  const { originalCoordinates: coords, currentLocation: origin, destination, missedStationId } = input;
  const cumulative = computeCumulativeDistancesKm(coords);
  const project = (p: { lat: number; lng: number }) =>
    projectPointOntoPolyline(p.lat, p.lng, coords, cumulative);
  const position = project(origin);
  const remainingWaypoints = input.remainingWaypoints.filter((p) =>
    project(p).distanceFromOriginKm > position.distanceFromOriginKm + 0.2);
  const checks: StationCheck[] = [];
  const result: MissedReplan = { verdict: 'NO_PLAN', plan: null, checks, remainingWaypoints };
  const [direct] = await router.calculateRoutes({ origin, destination, waypoints: remainingWaypoints, includeAlternatives: false });
  if (!direct || direct.provider !== 'OSRM_OSM') return result;
  const options = {
    ...vehicle, mode: 'FASTEST' as const, initialSocPct: input.currentSocPct,
    enrouteMinSocPct: input.enrouteMinSocPct, destinationMinSocPct: input.destinationMinSocPct,
    maxChargeLimitPct: input.maxChargeLimitPct, cruisingSpeedKmh: input.cruisingSpeedKmh,
    acOn: input.acOn, ambientTempC: input.ambientTempC, trafficFactor: input.trafficFactor,
    headwindKmh: input.headwindKmh, rainIntensity: input.rainIntensity, sohPct: input.sohPct,
    blockedStationIds: input.unavailableStationIds,
  };
  const noStops = optimizeChargingStops({ ...options, route: direct, stations: [] });
  if (noStops.feasible) return { ...result, verdict: 'DIRECT', plan: noStops };

  const eligible = (s: OptimizerStationCandidate) =>
    !s.isSimulated && !input.unavailableStationIds.includes(s.id)
    && ['AVAILABLE', 'UNKNOWN'].includes(s.currentStatus)
    && s.connectorCodes.some((c) => vehicle.vehicleConnectorCodes.includes(c));
  const corridor = missedStationId ? coords : direct.coordinates;
  const corridorKm = missedStationId ? cumulative : computeCumulativeDistancesKm(corridor);
  const locate = (p: { lat: number; lng: number }) => projectPointOntoPolyline(p.lat, p.lng, corridor, corridorKm);
  const startKm = locate(origin).distanceFromOriginKm;
  const original = (await stationsFor({ ...direct, coordinates: corridor })).filter(eligible);
  const missed = original.find((s) => s.id === missedStationId && locate(s).distanceFromOriginKm < startKm);
  const candidates = original.map((station) => {
    const projection = locate(station);
    const delta = projection.distanceFromOriginKm - startKm;
    return { station, delta, distance: Math.abs(delta) + projection.lateralKm * 2 };
  }).filter(({ station }) => station.id !== missedStationId).sort((a, b) => a.distance - b.distance);
  const nextWaypointKm = remainingWaypoints.length ? locate(remainingWaypoints[0]!).distanceFromOriginKm : Infinity;
  const ahead = candidates.filter((c) => c.delta > 0.3 && c.delta + startKm < nextWaypointKm);
  // If nearby chargers cannot support the onward trip, also test the optimizer's
  // preferred stop. Never ask the user to backtrack just because two sites failed.
  const forwardIds = new Set(ahead.map((c) => c.station.id));
  const forwardStations = (await stationsFor(direct)).filter((s) => forwardIds.has(s.id));
  const preferred = optimizeChargingStops({ ...options, route: direct, stations: forwardStations }).stops[0];
  const shortlist = ahead.slice(0, 2);
  const preferredEntry = ahead.find((c) => c.station.id === preferred?.stationId);
  if (preferredEntry && !shortlist.includes(preferredEntry)) shortlist.push(preferredEntry);
  const behind = candidates.find((c) => c.delta < -0.3)?.station;

  // Evaluate actual road legs, including legal road access in the return direction.
  // A reversed polyline can underestimate a divided highway's return distance.
  async function tryStation(station: OptimizerStationCandidate, direction: StationCheck['direction']) {
    const check: StationCheck = { direction, name: station.name, status: 'UNVERIFIED' };
    checks.push(check);
    const [route] = await router.calculateRoutes({
      origin, destination, waypoints: [station, ...remainingWaypoints], includeAlternatives: false,
    });
    const leg = route?.legs?.[0];
    if (!route || route.provider !== 'OSRM_OSM' || !leg || (leg.snapDistanceM ?? Infinity) > 250) return null;
    check.distanceKm = leg.distanceKm;
    check.driveMin = Math.ceil(Math.max(leg.durationMin, 60 * leg.distanceKm / input.cruisingSpeedKmh));
    const firstLeg = optimizeChargingStops({
      ...options, destinationMinSocPct: input.enrouteMinSocPct, stations: [],
      route: { ...route, distanceKm: leg.distanceKm, durationMin: leg.durationMin },
    });
    if (!firstLeg.feasible) {
      check.status = 'BELOW_RESERVE';
      return null;
    }
    check.arrivalPct = firstLeg.conservativeArrivalSocPct;
    const stations = (await stationsFor(route)).filter((s) => eligible(s) && s.id !== missedStationId && s.id !== station.id);
    const plan = optimizeChargingStops({
      ...options, route, stations: [station, ...stations],
      requiredFirstStop: { id: station.id, distanceKm: leg.distanceKm },
    });
    check.status = plan.feasible ? 'REACHABLE' : 'ONWARD_GAP';
    if (!plan.feasible) return null;
    check.stop = plan.stops[0];
    return plan;
  }

  // Bound provider calls, and never infer that every road has been checked.
  for (const { station } of shortlist) {
    const plan = await tryStation(station, 'AHEAD');
    if (plan) return { ...result, verdict: 'CONTINUE_FORWARD', plan };
  }
  for (const station of [missed, behind]) {
    if (!station) continue;
    const plan = await tryStation(station, 'RETURN');
    if (plan) return { ...result, verdict: 'TURN_BACK', plan };
  }
  return result;
}
