import type {
  ConnectorCode,
  OptimizationMode,
  OptimizedPlanDTO,
  PlannedStopDTO,
  RouteAlternativeDTO,
  SocTrajectoryPointDTO,
} from '@chargepilot/shared';
import { haversineKm } from '../../integrations/charging-providers/resilient-fetch.js';
import {
  predictVehicleRange,
  type VehiclePhysicsInput,
} from '../range-prediction/calculator.js';
import {
  computeCumulativeDistancesKm,
  projectPointOntoPolyline,
} from './geometry.js';

export interface CorridorStationOnMap {
  id: string;
  name: string;
  operatorName: string;
  city: string;
  lat: number;
  lng: number;
  distanceFromOriginKm: number;
  lateralKm: number;
  maxPowerKw: number | null;
  connectorCodes: ConnectorCode[];
  pricePerKwhInr: number | null;
  currentStatus: string;
  isSimulated: boolean;
  isRecommendedStop: boolean;
}

export interface OptimizerStationCandidate {
  id: string;
  name: string;
  operatorName: string;
  city: string;
  lat: number;
  lng: number;
  connectorCodes: ConnectorCode[];
  maxPowerKw: number | null;
  pricePerKwhInr: number | null;
  sessionFeeInr?: number;
  currentStatus: 'AVAILABLE' | 'OCCUPIED' | 'UNAVAILABLE' | 'MAINTENANCE' | 'FAULTED' | 'UNKNOWN';
  reliabilityScore: number | null;
  isSimulated: boolean;
  tollExitRequired?: boolean;
}

export interface OptimizerInput {
  vehicle: VehiclePhysicsInput;
  vehicleConnectorCodes: ConnectorCode[];
  route: RouteAlternativeDTO;
  stations: OptimizerStationCandidate[];
  initialSocPct: number;
  enrouteMinSocPct: number;
  destinationMinSocPct: number;
  mode: OptimizationMode;
  stopPreference?: 'OPTIMAL' | 'FEWER' | 'FEWEST';
  maxChargeLimitPct?: number;
  minPowerKw?: number;
  preferredNetworks?: string[];
  avoidedNetworks?: string[];
  forcedStationIds?: string[];
  // For recovery, the router has already driven the first leg to this charger.
  requiredFirstStop?: { id: string; distanceKm: number };
  cruisingSpeedKmh: number;
  acOn: boolean;
  ambientTempC: number;
  trafficFactor: number;
  headwindKmh: number;
  rainIntensity: 'NONE' | 'LIGHT' | 'HEAVY';
  sohPct?: number;
  calibrationFactor?: number;
  blockedStationIds?: string[];
  weatherSummary?: OptimizedPlanDTO['weatherSummary'];
}

interface ProjectedStation {
  station: OptimizerStationCandidate;
  distanceFromOriginKm: number;
  detourDistanceKm: number;
  detourTimeMin: number;
  matchedConnector: ConnectorCode;
  effectivePowerKw: number;
  reliabilityPenalty: number;
}

const SOC_STEP = 2; // 2% discretized DP buckets (0..100 -> 51 buckets)
const DEFAULT_TARIFF_INR_PER_KWH = 20.0; // Conservative fallback when station tariff is unknown
const DEFAULT_STOP_OVERHEAD_MIN = 7;
const MAX_CORRIDOR_LATERAL_KM = 25;

// Round each charging session to paise before adding it to the trip bill.
function sessionCostPaise(energyKwh: number, rate: number, fee: number): number {
  return Math.round((Math.round(energyKwh * 100) * Math.round(rate * 100)) / 100)
    + Math.round(fee * 100);
}

/**
 * Piecewise DC taper curve integration (fallback when measured OEM curve points are unavailable).
 * Models realistic slowdown above 50% and steep taper above 80% SOC.
 */
export function estimateChargeDurationMin(
  usableKwh: number,
  fromSocPct: number,
  toSocPct: number,
  effectiveMaxKw: number,
  isDc: boolean,
): { durationMin: number; energyKwh: number; curveIsEstimated: boolean } {
  if (toSocPct <= fromSocPct) {
    return { durationMin: 0, energyKwh: 0, curveIsEstimated: true };
  }
  const energyKwh = usableKwh * ((toSocPct - fromSocPct) / 100);
  if (!isDc) {
    // AC charging stays nearly flat until ~95%
    const avgKw = Math.max(0.1, effectiveMaxKw * 0.92);
    return {
      durationMin: Math.round((energyKwh / avgKw) * 60),
      energyKwh: Math.round(energyKwh * 100) / 100,
      curveIsEstimated: true,
    };
  }

  let totalHours = 0;
  const step = 2;
  for (let s = fromSocPct; s < toSocPct; s += step) {
    const next = Math.min(toSocPct, s + step);
    const mid = (s + next) / 2;
    let taperFactor = 1.0;
    if (mid > 90) taperFactor = 0.28;
    else if (mid > 80) taperFactor = 0.45;
    else if (mid > 65) taperFactor = 0.72;
    else if (mid > 50) taperFactor = 0.88;

    const powerKw = Math.max(0.1, effectiveMaxKw * taperFactor);
    const chunkKwh = usableKwh * ((next - s) / 100);
    totalHours += chunkKwh / powerKw;
  }

  return {
    durationMin: Math.max(1, Math.round(totalHours * 60)),
    energyKwh: Math.round(energyKwh * 100) / 100,
    curveIsEstimated: true,
  };
}

/** Projects a station onto the nearest polyline segment to get accurate linear km & lateral detour */
function projectOntoRoute(
  lat: number,
  lng: number,
  route: RouteAlternativeDTO,
  cumKm?: number[],
): { distanceFromOriginKm: number; lateralKm: number } {
  const proj = projectPointOntoPolyline(lat, lng, route.coordinates, cumKm);
  return {
    distanceFromOriginKm: proj.distanceFromOriginKm,
    lateralKm: proj.lateralKm,
  };
}

/** Samples elevation gain/loss across a linear route distance span */
function sliceElevation(
  route: RouteAlternativeDTO,
  fromKm: number,
  toKm: number,
): { gainM: number; lossM: number } {
  const profile = route.elevationProfile;
  if (profile.length < 2) return { gainM: 0, lossM: 0 };

  let gainM = 0;
  let lossM = 0;
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!;
    const b = profile[i]!;
    if (b.distanceKm <= fromKm || a.distanceKm >= toKm) continue;
    const overlapStart = Math.max(a.distanceKm, fromKm);
    const overlapEnd = Math.min(b.distanceKm, toKm);
    const span = Math.max(0.01, b.distanceKm - a.distanceKm);
    const frac = (overlapEnd - overlapStart) / span;
    const delta = (b.elevationM - a.elevationM) * frac;
    if (delta > 3) gainM += delta;
    else if (delta < -3) lossM += Math.abs(delta);
  }
  return { gainM: Math.round(gainM), lossM: Math.round(lossM) };
}

function objectiveWeight(
  mode: OptimizationMode,
  timeMin: number,
  costInr: number,
  reliabilityPenalty: number,
  isStop: boolean,
  stopPreference: 'OPTIMAL' | 'FEWER' | 'FEWEST' = 'OPTIMAL',
): number {
  const basePenalty = stopPreference === 'FEWEST' ? 42 : stopPreference === 'FEWER' ? 18 : 4;
  const stopPenalty = isStop ? basePenalty : 0;
  if (mode === 'FASTEST') {
    return timeMin + reliabilityPenalty * 1.4 + stopPenalty * (stopPreference === 'OPTIMAL' ? 0.5 : 1.0);
  }
  if (mode === 'CHEAPEST') {
    return costInr + timeMin * 0.15 + reliabilityPenalty * 2.0 + stopPenalty * (stopPreference === 'OPTIMAL' ? 0.5 : 1.0);
  }
  // BALANCED: ~₹6/min value of time
  return timeMin + costInr / 6 + reliabilityPenalty * 2.0 + stopPenalty;
}

/**
 * SOC-Discretized Dynamic Programming / Shortest-Path Charging Stop Optimizer.
 * Evaluates full multi-stop sequences (never naive nearest-charger greedy) while
 * enforcing conservative arrival reserves and selecting independent backup stops.
 */
export function optimizeChargingStops(input: OptimizerInput): OptimizedPlanDTO {
  const blocked = new Set(input.blockedStationIds ?? []);
  const forcedSet = new Set(input.forcedStationIds ?? []);
  const required = input.requiredFirstStop;
  if (required) forcedSet.add(required.id);
  const preferredNets = (input.preferredNetworks ?? []).map((n) => n.toLowerCase().trim()).filter(Boolean);
  const avoidedNets = (input.avoidedNetworks ?? []).map((n) => n.toLowerCase().trim()).filter(Boolean);
  const minPowerKw = input.minPowerKw ?? 0;
  const maxChargeLimitPct = Math.min(100, Math.max(50, input.maxChargeLimitPct ?? 100));
  const stopPreference = input.stopPreference ?? 'OPTIMAL';
  const warnings: string[] = [...input.route.warnings];

  const weatherSummary = input.weatherSummary ?? {
    source: 'Manual / Default input',
    ambientTempC: input.ambientTempC,
    rainIntensity: input.rainIntensity,
    headwindKmh: input.headwindKmh,
    isFallback: true,
  };

  // Compute full-route reference prediction to determine usable capacity & baseline consumption
  const fullPred = predictVehicleRange(input.vehicle, {
    variantId: input.vehicle.variantId,
    socPct: input.initialSocPct,
    distanceKm: Math.max(1, input.route.distanceKm),
    avgSpeedKmh: input.cruisingSpeedKmh,
    acOn: input.acOn,
    ambientTempC: input.ambientTempC,
    elevationGainM: input.route.elevationGainM,
    elevationLossM: input.route.elevationLossM,
    trafficFactor: input.trafficFactor,
    headwindKmh: input.headwindKmh,
    payloadKg: 150,
    rainIntensity: input.rainIntensity,
    sohPct: input.sohPct,
    calibrationFactor: input.calibrationFactor,
    drivingStyle: 'NORMAL',
  });

  const usableKwh = fullPred.usableCapacityKwh;
  const effectiveCapacityKwh = usableKwh * ((input.sohPct ?? 100) / 100);
  const uncertaintySpread =
    fullPred.confidenceLevel === 'HIGH'
      ? 1.08
      : fullPred.confidenceLevel === 'MEDIUM'
        ? 1.12
        : 1.16;

  // 1. Filter & project corridor candidate stations using accurate point-to-segment distance
  const cumKm = computeCumulativeDistancesKm(input.route.coordinates);
  const rawTotalKm = cumKm[cumKm.length - 1] ?? input.route.distanceKm;
  const distScale = rawTotalKm > 0.1 ? input.route.distanceKm / rawTotalKm : 1;

  const candidates: ProjectedStation[] = [];
  for (const st of input.stations) {
    if (blocked.has(st.id)) continue;
    if (
      st.currentStatus === 'UNAVAILABLE' ||
      st.currentStatus === 'MAINTENANCE' ||
      st.currentStatus === 'FAULTED'
    ) {
      continue;
    }

    const matchedConnector = input.vehicleConnectorCodes.find((c) => st.connectorCodes.includes(c));
    if (!matchedConnector) continue;

    const opLower = st.operatorName.toLowerCase();
    const isForced = forcedSet.has(st.id);
    if (!isForced && avoidedNets.length > 0 && avoidedNets.some((a) => opLower.includes(a))) {
      continue;
    }
    if (!isForced && minPowerKw > 0 && st.maxPowerKw !== null && st.maxPowerKw < minPowerKw) {
      continue;
    }

    const proj = required?.id === st.id
      ? { distanceFromOriginKm: required.distanceKm / distScale, lateralKm: 0 }
      : projectOntoRoute(st.lat, st.lng, input.route, cumKm);
    const alongKm = required?.id === st.id ? required.distanceKm : Math.round(proj.distanceFromOriginKm * distScale * 10) / 10;
    if (required && st.id !== required.id && alongKm <= required.distanceKm) continue;
    if (!isForced && proj.lateralKm > MAX_CORRIDOR_LATERAL_KM) continue;
    if (!isForced && (alongKm < 5 || alongKm > input.route.distanceKm - 4)) {
      continue;
    }

    const isDc = matchedConnector === 'CCS2' || matchedConnector === 'CHADEMO' || matchedConnector === 'GBT_DC';
    const vehMaxKw = isDc
      ? input.vehicle.maxDcPowerKw ?? 30
      : input.vehicle.maxAcPowerKw ?? 3.3;
    const stationMaxKw = st.maxPowerKw ?? (isDc ? 30 : 7.2);
    const effectivePowerKw = Math.min(vehMaxKw, stationMaxKw);
    if (effectivePowerKw <= 0) continue;

    const detourDistanceKm = Math.round(proj.lateralKm * 2.1 * 10) / 10;
    const detourTimeMin = Math.round((detourDistanceKm / 40) * 60) + (st.tollExitRequired ? 4 : 0);

    let reliabilityPenalty = 0;
    if (st.currentStatus === 'UNKNOWN') reliabilityPenalty += 3;
    if (st.reliabilityScore !== null && st.reliabilityScore < 70) reliabilityPenalty += 6;
    if (st.isSimulated) reliabilityPenalty += 1;
    if (preferredNets.length > 0 && preferredNets.some((p) => opLower.includes(p))) {
      reliabilityPenalty -= 5;
    }
    if (isForced) {
      reliabilityPenalty -= 120;
    }

    candidates.push({
      station: st,
      distanceFromOriginKm: alongKm,
      detourDistanceKm,
      detourTimeMin,
      matchedConnector,
      effectivePowerKw,
      reliabilityPenalty,
    });
  }

  candidates.sort((a, b) => a.distanceFromOriginKm - b.distanceFromOriginKm);

  // Spatially thin candidates across the ENTIRE route (never slice(0,32) which only keeps
  // dense starting-city chargers and starves the rest of the highway!).
  // Pick the best (highest power / lowest detour / lowest reliability penalty) charger per ~18 km bucket.
  const bucketSizeKm = Math.max(12, input.route.distanceKm / 34);
  const bucketBest = new Map<number, ProjectedStation>();
  const forcedKeep: ProjectedStation[] = [];
  for (const c of candidates) {
    if (forcedSet.has(c.station.id)) {
      forcedKeep.push(c);
      continue;
    }
    const b = Math.floor(c.distanceFromOriginKm / bucketSizeKm);
    const prev = bucketBest.get(b);
    if (!prev) {
      bucketBest.set(b, c);
      continue;
    }
    const scoreOf = (x: ProjectedStation) => x.effectivePowerKw - x.detourDistanceKm * 1.2 - x.reliabilityPenalty * 2;
    if (scoreOf(c) > scoreOf(prev)) {
      bucketBest.set(b, c);
    }
  }
  const thinnedCandidates = [...Array.from(bucketBest.values()), ...forcedKeep].sort(
    (a, b) => a.distanceFromOriginKm - b.distanceFromOriginKm,
  );

  const nodes: Array<{
    kind: 'ORIGIN' | 'STATION' | 'DEST';
    distanceKm: number;
    cand?: ProjectedStation;
  }> = [
    { kind: 'ORIGIN', distanceKm: 0 },
    ...thinnedCandidates.map((cand) => ({
      kind: 'STATION' as const,
      distanceKm: cand.distanceFromOriginKm,
      cand,
    })),
    { kind: 'DEST', distanceKm: input.route.distanceKm },
  ];

  // Helper to predict leg energy
  // Preserve road-specific travel times when the driver's cruise speed is faster.
  const minutesPerKm = Math.max(60 / input.cruisingSpeedKmh, input.route.durationMin / Math.max(0.5, input.route.distanceKm));
  const legMetrics = (fromIdx: number, toIdx: number) => {
    const a = nodes[fromIdx]!;
    const b = nodes[toIdx]!;
    const extraDetourKm = b.cand ? b.cand.detourDistanceKm : 0;
    const legKm = Math.max(0.5, b.distanceKm - a.distanceKm + extraDetourKm);
    const { gainM, lossM } = sliceElevation(input.route, a.distanceKm, b.distanceKm);
    const p = predictVehicleRange(input.vehicle, {
      variantId: input.vehicle.variantId,
      socPct: 100,
      distanceKm: legKm,
      avgSpeedKmh: input.cruisingSpeedKmh,
      acOn: input.acOn,
      ambientTempC: input.ambientTempC,
      elevationGainM: gainM,
      elevationLossM: lossM,
      trafficFactor: input.trafficFactor,
      headwindKmh: input.headwindKmh,
      payloadKg: 150,
      rainIntensity: input.rainIntensity,
      sohPct: input.sohPct,
      calibrationFactor: input.calibrationFactor,
      drivingStyle: 'NORMAL',
    });
    const energyKwh = p.estimatedEnergyForDistanceKwh ?? (legKm * p.predictedWhPerKm) / 1000;
    const socDropMid = (energyKwh / effectiveCapacityKwh) * 100;
    const socDropConservative = socDropMid * uncertaintySpread;
    const driveTimeMin = (b.distanceKm - a.distanceKm) * minutesPerKm + (b.cand?.detourTimeMin ?? 0);
    return { legKm, energyKwh, socDropMid, socDropConservative, driveTimeMin };
  };

  // Precompute feasible edges
  interface Edge {
    to: number;
    socDropMid: number;
    socDropCons: number;
    energyKwh: number;
    driveTimeMin: number;
  }
  const edges: Edge[][] = nodes.map(() => []);
  for (let i = 0; i < nodes.length - 1; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (required && i === 0 && nodes[j]?.cand?.station.id !== required.id) continue;
      const m = legMetrics(i, j);
      // Prune edges impossible even from 100% SOC
      const minReserve = j === nodes.length - 1 ? input.destinationMinSocPct : input.enrouteMinSocPct;
      if (100 - m.socDropConservative < minReserve) continue;
      edges[i]!.push({
        to: j,
        socDropMid: m.socDropMid,
        socDropCons: m.socDropConservative,
        energyKwh: m.energyKwh,
        driveTimeMin: m.driveTimeMin,
      });
    }
  }

  // DP state: key = `${nodeIdx}:${socBucket}`
  interface DpState {
    score: number;
    timeMin: number;
    chargeTimeMin: number;
    overheadMin: number;
    energyKwh: number;
    prevKey: string | null;
    action: 'DRIVE' | 'CHARGE';
    nodeIdx: number;
    socPct: number;
    arrivalSocMid: number;
    arrivalSocCons: number;
  }

  const bucketOf = (soc: number) => Math.max(0, Math.min(100, Math.floor(soc / SOC_STEP) * SOC_STEP));
  const best = new Map<string, DpState>();
  const startBucket = bucketOf(input.initialSocPct);
  const startKey = `0:${startBucket}`;
  best.set(startKey, {
    score: 0,
    timeMin: 0,
    chargeTimeMin: 0,
    overheadMin: 0,
    energyKwh: 0,
    prevKey: null,
    action: 'DRIVE',
    nodeIdx: 0,
    socPct: startBucket,
    arrivalSocMid: input.initialSocPct,
    arrivalSocCons: input.initialSocPct,
  });

  // Topological relaxation forward across nodes 0..N-1
  const destIdx = nodes.length - 1;
  for (let i = 0; i < destIdx; i++) {
    // 1. Collect all reachable states at node i
    const atNode: DpState[] = [];
    for (const st of best.values()) {
      if (st.nodeIdx === i) atNode.push(st);
    }

    // 2. If station node, relax CHARGE edges in-place to higher SOC targets
    const node = nodes[i]!;
    if (node.kind === 'STATION' && node.cand) {
      const cand = node.cand;
      const isDc = cand.matchedConnector !== 'TYPE2_AC' && cand.matchedConnector !== 'IEC_60309_15A';
      const pricePerKwh = cand.station.pricePerKwhInr ?? DEFAULT_TARIFF_INR_PER_KWH;
      const sessionFee = cand.station.sessionFeeInr ?? 0;

      for (const cur of atNode) {
        if (cur.action === 'CHARGE') continue; // avoid chaining charge->charge
        const rawTargets = [50, 60, 70, 80, 90, 96, 100];
        if (!rawTargets.includes(maxChargeLimitPct)) rawTargets.push(maxChargeLimitPct);
        const targets = rawTargets
          .filter((t) => t > cur.socPct + 6 && t <= maxChargeLimitPct)
          .sort((a, b) => a - b);
        for (const targetSoc of targets) {
          const { durationMin, energyKwh } = estimateChargeDurationMin(
            usableKwh,
            cur.socPct,
            targetSoc,
            cand.effectivePowerKw,
            isDc,
          );
          const costInr = sessionCostPaise(energyKwh, pricePerKwh, sessionFee) / 100;
          const totalAddTime = durationMin + DEFAULT_STOP_OVERHEAD_MIN;
          const addScore = objectiveWeight(
            input.mode,
            totalAddTime,
            costInr,
            cand.reliabilityPenalty,
            true,
            stopPreference,
          );
          const nextKey = `${i}:${targetSoc}`;
          const prev = best.get(nextKey);
          const newScore = cur.score + addScore;
          if (!prev || newScore < prev.score) {
            best.set(nextKey, {
              score: newScore,
              timeMin: cur.timeMin + totalAddTime,
              chargeTimeMin: cur.chargeTimeMin + durationMin,
              overheadMin: cur.overheadMin + DEFAULT_STOP_OVERHEAD_MIN,
              energyKwh: cur.energyKwh,
              prevKey: `${i}:${cur.socPct}`,
              action: 'CHARGE',
              nodeIdx: i,
              socPct: targetSoc,
              arrivalSocMid: cur.arrivalSocMid,
              arrivalSocCons: cur.arrivalSocCons,
            });
          }
        }
      }
    }

    // 3. Relax DRIVE edges from all states at node i (including newly charged states!)
    const driveFromStates: DpState[] = [];
    for (const st of best.values()) {
      if (st.nodeIdx === i) driveFromStates.push(st);
    }

    for (const cur of driveFromStates) {
      if (required && node.cand?.station.id === required.id && cur.action !== 'CHARGE') continue;
      for (const edge of edges[i]!) {
        const nextArrivalCons = cur.socPct - edge.socDropCons;
        const minReserve = edge.to === destIdx ? input.destinationMinSocPct : input.enrouteMinSocPct;
        if (nextArrivalCons < minReserve) continue;

        const nextBucket = bucketOf(nextArrivalCons);
        const addScore = objectiveWeight(input.mode, edge.driveTimeMin, 0, 0, false);
        const nextKey = `${edge.to}:${nextBucket}`;
        const prev = best.get(nextKey);
        const newScore = cur.score + addScore;
        if (!prev || newScore < prev.score) {
          best.set(nextKey, {
            score: newScore,
            timeMin: cur.timeMin + edge.driveTimeMin,
            chargeTimeMin: cur.chargeTimeMin,
            overheadMin: cur.overheadMin,
            energyKwh: cur.energyKwh + edge.energyKwh,
            prevKey: `${i}:${cur.socPct}`,
            action: 'DRIVE',
            nodeIdx: edge.to,
            socPct: nextBucket,
            arrivalSocMid: Math.max(0, Math.round((cur.socPct - edge.socDropMid) * 10) / 10),
            arrivalSocCons: Math.max(0, Math.round(nextArrivalCons * 10) / 10),
          });
        }
      }
    }
  }

  // Pick best terminal state at DEST
  let bestEnd: DpState | null = null;
  for (const st of best.values()) {
    if (st.nodeIdx !== destIdx) continue;
    if (!bestEnd || st.score < bestEnd.score) bestEnd = st;
  }

  if (!bestEnd) {
    return {
      mode: input.mode,
      feasible: false,
      infeasibilityReason:
        candidates.length === 0
          ? 'No compatible charging stations found along this corridor.'
          : 'No sequence of compatible stations satisfies your minimum battery reserve requirements. Try raising starting SOC, reducing cruising speed, lowering reserve, or adding more corridor stations.',
      route: input.route,
      stops: [],
      totalDistanceKm: input.route.distanceKm,
      totalDriveTimeMin: input.route.durationMin,
      totalChargeTimeMin: 0,
      totalOverheadTimeMin: 0,
      totalJourneyTimeMin: input.route.durationMin,
      totalEnergyKwh: Math.round((fullPred.estimatedEnergyForDistanceKwh ?? 0) * 100) / 100,
      totalChargingCostInr: 0,
      estimatedTollInr: input.route.tollEstimateInr,
      predictedArrivalSocPct: fullPred.predictedArrivalSocMidPct ?? 0,
      conservativeArrivalSocPct: fullPred.predictedArrivalSocMinPct ?? 0,
      socTrajectory: [
        {
          distanceKm: 0,
          label: 'Start',
          socPct: input.initialSocPct,
          conservativeSocPct: input.initialSocPct,
          event: 'START',
        },
        {
          distanceKm: input.route.distanceKm,
          label: 'Destination',
          socPct: fullPred.predictedArrivalSocMidPct ?? 0,
          conservativeSocPct: fullPred.predictedArrivalSocMinPct ?? 0,
          event: 'DESTINATION',
        },
      ],
      weatherSummary,
      warnings: [...warnings, 'No feasible charging plan satisfies reserve constraints.'],
      dataHonestyNote:
        'Station availability is UNKNOWN unless backed by a live CPO/OCPI feed. Charging durations use estimated taper curves when OEM curves are absent.',
    };
  }

  // Reconstruct chain of states
  const chain: DpState[] = [];
  let cursor: DpState | undefined = bestEnd;
  while (cursor) {
    chain.push(cursor);
    cursor = cursor.prevKey ? best.get(cursor.prevKey) : undefined;
  }
  chain.reverse();

  const stops: PlannedStopDTO[] = [];
  const trajectory: SocTrajectoryPointDTO[] = [
    {
      distanceKm: 0,
      label: 'Start',
      socPct: input.initialSocPct,
      conservativeSocPct: input.initialSocPct,
      event: 'START',
    },
  ];

  let stopOrder = 1;
  let totalChargingPaise = 0;
  for (let k = 0; k < chain.length; k++) {
    const s = chain[k]!;
    if (s.action !== 'CHARGE') continue;
    const node = nodes[s.nodeIdx]!;
    const cand = node.cand!;
    const prevState = chain[k - 1]!;
    const isDc = cand.matchedConnector !== 'TYPE2_AC' && cand.matchedConnector !== 'IEC_60309_15A';
    const pricePerKwh = cand.station.pricePerKwhInr ?? DEFAULT_TARIFF_INR_PER_KWH;
    const { durationMin, energyKwh, curveIsEstimated } = estimateChargeDurationMin(
      usableKwh,
      prevState.socPct,
      s.socPct,
      cand.effectivePowerKw,
      isDc,
    );
    const sessionFeeInr = cand.station.sessionFeeInr ?? 0;
    const costPaise = sessionCostPaise(energyKwh, pricePerKwh, sessionFeeInr);
    totalChargingPaise += costPaise;

    // Independent backup station reachable before passing this primary stop
    const backup = candidates.find(
      (b) =>
        b.station.id !== cand.station.id &&
        b.distanceFromOriginKm >= cand.distanceFromOriginKm - 45 &&
        b.distanceFromOriginKm <= cand.distanceFromOriginKm + 25 &&
        prevState.arrivalSocCons >= input.enrouteMinSocPct,
    );

    const reasons: string[] = [
      `Arrives at ~${prevState.arrivalSocMid}% (conservative ${prevState.arrivalSocCons}% vs ${input.enrouteMinSocPct}% reserve).`,
      `Charge to ${s.socPct}% at ~${cand.effectivePowerKw} kW (${cand.matchedConnector}) in ~${durationMin} min.`,
    ];
    if (cand.station.pricePerKwhInr === null) {
      reasons.push(`Tariff unknown; estimated using ₹${DEFAULT_TARIFF_INR_PER_KWH}/kWh fallback.`);
    }
    if (cand.station.currentStatus === 'UNKNOWN') {
      reasons.push('Live status UNKNOWN — verify on operator app before exiting highway.');
    }
    if (backup) {
      reasons.push(`Backup stop available: ${backup.station.name} (${backup.distanceFromOriginKm} km).`);
    }

    stops.push({
      stopOrder: stopOrder++,
      stationId: cand.station.id,
      stationName: cand.station.name,
      operatorName: cand.station.operatorName,
      city: cand.station.city,
      lat: cand.station.lat,
      lng: cand.station.lng,
      distanceFromOriginKm: cand.distanceFromOriginKm,
      detourDistanceKm: cand.detourDistanceKm,
      detourTimeMin: cand.detourTimeMin,
      predictedArrivalSocPct: prevState.arrivalSocMid,
      conservativeArrivalSocPct: prevState.arrivalSocCons,
      targetDepartureSocPct: s.socPct,
      energyToChargeKwh: energyKwh,
      effectivePowerKw: cand.effectivePowerKw,
      chargeDurationMin: durationMin,
      overheadMin: DEFAULT_STOP_OVERHEAD_MIN,
      estimatedCostInr: costPaise / 100,
      pricing: {
        rateInrPerKwh: pricePerKwh,
        sessionFeeInr,
        usedFallbackRate: cand.station.pricePerKwhInr == null,
      },
      connectorCode: cand.matchedConnector,
      stationStatus: cand.station.currentStatus,
      isSimulated: cand.station.isSimulated,
      curveIsEstimated,
      lastSafeTurnoffKm: Math.max(0, Math.round((cand.distanceFromOriginKm - 10) * 10) / 10),
      backupStation: backup
        ? {
            stationId: backup.station.id,
            stationName: backup.station.name,
            city: backup.station.city,
            lat: backup.station.lat,
            lng: backup.station.lng,
            distanceFromOriginKm: backup.distanceFromOriginKm,
            predictedArrivalSocPct: Math.max(0, Math.round((prevState.arrivalSocMid - 2) * 10) / 10),
          }
        : null,
      reasons,
    });

    trajectory.push({
      distanceKm: cand.distanceFromOriginKm,
      label: cand.station.city,
      socPct: prevState.arrivalSocMid,
      conservativeSocPct: prevState.arrivalSocCons,
      event: 'ARRIVE_CHARGE',
    });
    trajectory.push({
      distanceKm: cand.distanceFromOriginKm,
      label: `${cand.station.city} (dep)`,
      socPct: s.socPct,
      conservativeSocPct: s.socPct,
      event: 'DEPART_CHARGE',
    });
  }

  trajectory.push({
    distanceKm: input.route.distanceKm,
    label: 'Destination',
    socPct: bestEnd.arrivalSocMid,
    conservativeSocPct: bestEnd.arrivalSocCons,
    event: 'DESTINATION',
  });

  if (stops.some((s) => s.stationStatus === 'UNKNOWN')) {
    warnings.push('One or more recommended stops have UNKNOWN live availability.');
  }
  if (stops.some((s) => s.isSimulated)) {
    warnings.push('Plan uses SIMULATED fixture stations for demo/testing.');
  }

  const totalDriveTimeMin = Math.round(bestEnd.timeMin - bestEnd.chargeTimeMin - bestEnd.overheadMin);
  return {
    mode: input.mode,
    feasible: true,
    infeasibilityReason: null,
    route: input.route,
    stops,
    totalDistanceKm: input.route.distanceKm,
    totalDriveTimeMin,
    totalChargeTimeMin: Math.round(bestEnd.chargeTimeMin),
    totalOverheadTimeMin: Math.round(bestEnd.overheadMin),
    totalJourneyTimeMin: Math.round(bestEnd.timeMin),
    totalEnergyKwh: Math.round(bestEnd.energyKwh * 100) / 100,
    totalChargingCostInr: totalChargingPaise / 100,
    estimatedTollInr: input.route.tollEstimateInr,
    predictedArrivalSocPct: bestEnd.arrivalSocMid,
    conservativeArrivalSocPct: bestEnd.arrivalSocCons,
    socTrajectory: trajectory,
    weatherSummary,
    warnings,
    dataHonestyNote:
      'Estimates only — never guaranteed. Charging curves without OEM measurements use a conservative piecewise taper heuristic.',
  };
}
