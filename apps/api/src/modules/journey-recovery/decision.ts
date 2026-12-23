import {
  INDIA_EMERGENCY_NUMBERS,
  type ConnectorCode,
  type RouteAlternativeDTO,
} from '@chargepilot/shared';
import {
  computeCumulativeDistancesKm,
  projectPointOntoPolyline,
  slicePolylineBetweenKm,
} from '../charging-optimizer/geometry.js';
import type { OptimizerStationCandidate } from '../charging-optimizer/optimizer.js';
import {
  predictVehicleRange,
  type VehiclePhysicsInput,
} from '../range-prediction/calculator.js';

export interface DirectionOption {
  direction: 'GO_BACK' | 'MOVE_FORWARD';
  stationId: string;
  stationName: string;
  operatorName: string;
  city: string;
  lat: number;
  lng: number;
  distanceKm: number;
  detourKm: number;
  durationMin: number;
  maxPowerKw: number | null;
  currentStatus: string;
  isSimulated: boolean;
  predictedArrivalSocPct: number;
  conservativeArrivalSocPct: number;
  safeAboveReserve: boolean;
  reachable: boolean;
  routeCoordinates: Array<[number, number]>;
}

export interface MissedStopDecisionDTO {
  verdict: 'CONTINUE_FORWARD' | 'TURN_BACK' | 'ECO_FORWARD' | 'EMERGENCY';
  headline: string;
  explanation: string;
  currentSocPct: number;
  currentDistanceFromOriginKm: number;
  enrouteMinSocPct: number;
  goBackOption: DirectionOption | null;
  moveForwardOption: DirectionOption | null;
  emergencyNumbers: { national: string; highway: string; oemRsa: string | null };
}

/**
 * Dynamic "Should I go back or move forward to the next charging station?" engine.
 * Evaluates BOTH directions along the exact road polyline with conservative energy math.
 */
export function evaluateMissedStopDecision(params: {
  vehicle: VehiclePhysicsInput;
  vehicleConnectorCodes: ConnectorCode[];
  oemRsaPhone: string | null;
  route: RouteAlternativeDTO;
  stations: OptimizerStationCandidate[];
  currentLat: number;
  currentLng: number;
  currentSocPct: number;
  enrouteMinSocPct: number;
  cruisingSpeedKmh: number;
  acOn: boolean;
  ambientTempC: number;
  blockedStationIds?: string[];
}): MissedStopDecisionDTO {
  const blocked = new Set(params.blockedStationIds ?? []);
  const vehSet = new Set(params.vehicleConnectorCodes);
  const coords = params.route.coordinates;
  const cumKm = computeCumulativeDistancesKm(coords);
  const rawTotalKm = Math.max(0.1, cumKm[cumKm.length - 1] ?? params.route.distanceKm);
  const distScale = params.route.distanceKm / rawTotalKm;

  const userProj = projectPointOntoPolyline(params.currentLat, params.currentLng, coords, cumKm);
  const userAlongKm = userProj.distanceFromOriginKm * distScale;

  const evaluateLeg = (
    st: OptimizerStationCandidate,
    direction: 'GO_BACK' | 'MOVE_FORWARD',
    stAlongKm: number,
    lateralKm: number,
    speedKmh: number,
    acOn: boolean,
  ): DirectionOption => {
    const alongDeltaKm = Math.abs(stAlongKm - userAlongKm);
    const detourKm = Math.round(lateralKm * 2.1 * 10) / 10;
    const totalLegKm = Math.round((alongDeltaKm + detourKm) * 10) / 10;

    const pred = predictVehicleRange(params.vehicle, {
      variantId: params.vehicle.variantId,
      socPct: params.currentSocPct,
      distanceKm: Math.max(0.5, totalLegKm),
      avgSpeedKmh: speedKmh,
      acOn,
      ambientTempC: params.ambientTempC,
      elevationGainM: 0,
      elevationLossM: 0,
      trafficFactor: 1.05,
      headwindKmh: 0,
      payloadKg: 150,
      rainIntensity: 'NONE',
      drivingStyle: 'NORMAL',
    });

    const arrivalMid = pred.predictedArrivalSocMidPct ?? 0;
    const arrivalCons = pred.predictedArrivalSocMinPct ?? 0;
    const rawFromKm = userAlongKm / distScale;
    const rawToKm = stAlongKm / distScale;
    const subCoords = slicePolylineBetweenKm(coords, rawFromKm, rawToKm);
    const routeCoordinates: Array<[number, number]> = [
      [params.currentLng, params.currentLat],
      ...subCoords,
      [st.lng, st.lat],
    ];

    return {
      direction,
      stationId: st.id,
      stationName: st.name,
      operatorName: st.operatorName,
      city: st.city,
      lat: st.lat,
      lng: st.lng,
      distanceKm: totalLegKm,
      detourKm,
      durationMin: Math.max(1, Math.round((totalLegKm / Math.max(30, speedKmh)) * 60)),
      maxPowerKw: st.maxPowerKw,
      currentStatus: st.currentStatus,
      isSimulated: st.isSimulated,
      predictedArrivalSocPct: arrivalMid,
      conservativeArrivalSocPct: arrivalCons,
      safeAboveReserve: arrivalCons >= params.enrouteMinSocPct,
      reachable: arrivalMid >= 3,
      routeCoordinates,
    };
  };

  let bestBehind: { st: OptimizerStationCandidate; alongKm: number; lateralKm: number } | null = null;
  let bestAhead: { st: OptimizerStationCandidate; alongKm: number; lateralKm: number } | null = null;

  for (const st of params.stations) {
    if (blocked.has(st.id)) continue;
    if (st.currentStatus === 'UNAVAILABLE' || st.currentStatus === 'FAULTED' || st.currentStatus === 'MAINTENANCE') {
      continue;
    }
    if (!st.connectorCodes.some((c) => vehSet.has(c))) continue;

    const p = projectPointOntoPolyline(st.lat, st.lng, coords, cumKm);
    if (p.lateralKm > 30) continue;
    const alongKm = p.distanceFromOriginKm * distScale;

    if (alongKm < userAlongKm - 0.5) {
      if (!bestBehind || alongKm > bestBehind.alongKm) {
        bestBehind = { st, alongKm, lateralKm: p.lateralKm };
      }
    } else if (alongKm > userAlongKm + 0.5) {
      if (!bestAhead || alongKm < bestAhead.alongKm) {
        bestAhead = { st, alongKm, lateralKm: p.lateralKm };
      }
    }
  }

  const goBackOption = bestBehind
    ? evaluateLeg(bestBehind.st, 'GO_BACK', bestBehind.alongKm, bestBehind.lateralKm, params.cruisingSpeedKmh, params.acOn)
    : null;
  const moveForwardOption = bestAhead
    ? evaluateLeg(bestAhead.st, 'MOVE_FORWARD', bestAhead.alongKm, bestAhead.lateralKm, params.cruisingSpeedKmh, params.acOn)
    : null;

  // Decision logic (safety-first, never send driver to unreachable charger!)
  if (moveForwardOption?.safeAboveReserve) {
    return {
      verdict: 'CONTINUE_FORWARD',
      headline: `Keep going forward → ${moveForwardOption.stationName}`,
      explanation: `${moveForwardOption.distanceKm} km ahead (~${moveForwardOption.predictedArrivalSocPct}% battery on arrival, safely above your ${params.enrouteMinSocPct}% reserve).${goBackOption ? ` Turn-back option is ${goBackOption.distanceKm} km behind.` : ''}`,
      currentSocPct: params.currentSocPct,
      currentDistanceFromOriginKm: Math.round(userAlongKm * 10) / 10,
      enrouteMinSocPct: params.enrouteMinSocPct,
      goBackOption,
      moveForwardOption,
      emergencyNumbers: {
        national: INDIA_EMERGENCY_NUMBERS.nationalEmergency,
        highway: INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline,
        oemRsa: params.oemRsaPhone,
      },
    };
  }

  if (goBackOption?.safeAboveReserve) {
    return {
      verdict: 'TURN_BACK',
      headline: `Turn back now → ${goBackOption.stationName}`,
      explanation: `${moveForwardOption ? `Moving forward to ${moveForwardOption.stationName} (${moveForwardOption.distanceKm} km) drops to ~${moveForwardOption.conservativeArrivalSocPct}% conservative (below ${params.enrouteMinSocPct}% reserve).` : 'No safe charger ahead.'} Turning back ${goBackOption.distanceKm} km arrives with ~${goBackOption.predictedArrivalSocPct}%.`,
      currentSocPct: params.currentSocPct,
      currentDistanceFromOriginKm: Math.round(userAlongKm * 10) / 10,
      enrouteMinSocPct: params.enrouteMinSocPct,
      goBackOption,
      moveForwardOption,
      emergencyNumbers: {
        national: INDIA_EMERGENCY_NUMBERS.nationalEmergency,
        highway: INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline,
        oemRsa: params.oemRsaPhone,
      },
    };
  }

  // Check if Eco-speed (65 km/h, AC off) rescues forward option
  if (bestAhead) {
    const ecoFwd = evaluateLeg(bestAhead.st, 'MOVE_FORWARD', bestAhead.alongKm, bestAhead.lateralKm, 65, false);
    if (ecoFwd.reachable) {
      return {
        verdict: 'ECO_FORWARD',
        headline: `Slow to 65 km/h & turn AC off → ${ecoFwd.stationName}`,
        explanation: `Tight battery margin! Reducing speed to 65 km/h with AC off reaches ${ecoFwd.stationName} (${ecoFwd.distanceKm} km ahead) at ~${ecoFwd.predictedArrivalSocPct}%.`,
        currentSocPct: params.currentSocPct,
        currentDistanceFromOriginKm: Math.round(userAlongKm * 10) / 10,
        enrouteMinSocPct: params.enrouteMinSocPct,
        goBackOption,
        moveForwardOption: ecoFwd,
        emergencyNumbers: {
          national: INDIA_EMERGENCY_NUMBERS.nationalEmergency,
          highway: INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline,
          oemRsa: params.oemRsaPhone,
        },
      };
    }
  }

  // Prefer turning back if barely reachable while forward is not
  if (goBackOption?.reachable && !moveForwardOption?.reachable) {
    return {
      verdict: 'TURN_BACK',
      headline: `Turn back immediately → ${goBackOption.stationName}`,
      explanation: `Low battery warning: forward station is unreachable. Turn back ${goBackOption.distanceKm} km slowly with AC off (~${goBackOption.predictedArrivalSocPct}% est. arrival).`,
      currentSocPct: params.currentSocPct,
      currentDistanceFromOriginKm: Math.round(userAlongKm * 10) / 10,
      enrouteMinSocPct: params.enrouteMinSocPct,
      goBackOption,
      moveForwardOption,
      emergencyNumbers: {
        national: INDIA_EMERGENCY_NUMBERS.nationalEmergency,
        highway: INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline,
        oemRsa: params.oemRsaPhone,
      },
    };
  }

  return {
    verdict: 'EMERGENCY',
    headline: 'Stop safely — no guaranteed charger in range',
    explanation:
      'Neither turning back nor continuing forward appears safely reachable at your current battery level. Pull over safely off the highway and call roadside assistance.',
    currentSocPct: params.currentSocPct,
    currentDistanceFromOriginKm: Math.round(userAlongKm * 10) / 10,
    enrouteMinSocPct: params.enrouteMinSocPct,
    goBackOption,
    moveForwardOption,
    emergencyNumbers: {
      national: INDIA_EMERGENCY_NUMBERS.nationalEmergency,
      highway: INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline,
      oemRsa: params.oemRsaPhone,
    },
  };
}
