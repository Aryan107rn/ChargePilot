import {
  INDIA_EMERGENCY_NUMBERS,
  type ConnectorCode,
  type RecoveryOptionDTO,
  type RecoveryReason,
  type RecoveryResponseDTO,
  type RouteAlternativeDTO,
} from '@chargepilot/shared';
import {
  predictVehicleRange,
  type VehiclePhysicsInput,
} from '../range-prediction/calculator.js';
import {
  optimizeChargingStops,
  type OptimizerStationCandidate,
} from '../charging-optimizer/optimizer.js';

export interface RecoveryEngineInput {
  vehicle: VehiclePhysicsInput;
  vehicleConnectorCodes: ConnectorCode[];
  oemRsaPhone: string | null;
  route: RouteAlternativeDTO;
  stations: OptimizerStationCandidate[];
  currentSocPct: number;
  socLastUpdatedMinutesAgo: number;
  enrouteMinSocPct: number;
  destinationMinSocPct: number;
  cruisingSpeedKmh: number;
  acOn: boolean;
  ambientTempC: number;
  reason: RecoveryReason;
  unavailableStationIds: string[];
}

/**
 * Signature Journey Recovery Engine.
 * Never directs a driver toward an unreachable station.
 * Cascades: (1) Standard reserve recovery -> (2) Eco-speed rescue (65-75 km/h, AC off) ->
 * (3) EMERGENCY warning with India emergency (112), NHAI (1033) & OEM RSA.
 */
export function runJourneyRecovery(input: RecoveryEngineInput): RecoveryResponseDTO {
  const staleSocWarning = input.socLastUpdatedMinutesAgo > 45;
  const effectiveEnrouteReserve = staleSocWarning
    ? Math.min(30, input.enrouteMinSocPct + 4)
    : input.enrouteMinSocPct;

  const budgetPred = predictVehicleRange(input.vehicle, {
    variantId: input.vehicle.variantId,
    socPct: input.currentSocPct,
    avgSpeedKmh: input.cruisingSpeedKmh,
    acOn: input.acOn,
    ambientTempC: input.ambientTempC,
    elevationGainM: 0,
    elevationLossM: 0,
    trafficFactor: 1.05,
    headwindKmh: 0,
    payloadKg: 150,
    rainIntensity: 'NONE',
    drivingStyle: 'NORMAL',
    socLastUpdatedMinutesAgo: input.socLastUpdatedMinutesAgo,
  });

  const baseOptInput = {
    vehicle: input.vehicle,
    vehicleConnectorCodes: input.vehicleConnectorCodes,
    route: input.route,
    stations: input.stations,
    initialSocPct: input.currentSocPct,
    destinationMinSocPct: input.destinationMinSocPct,
    cruisingSpeedKmh: input.cruisingSpeedKmh,
    acOn: input.acOn,
    ambientTempC: input.ambientTempC,
    trafficFactor: 1.05,
    headwindKmh: 0,
    rainIntensity: 'NONE' as const,
    blockedStationIds: input.unavailableStationIds,
  };

  const options: RecoveryOptionDTO[] = [];

  // Tier 1: Standard reserve-safe recovery options
  const fastest = optimizeChargingStops({
    ...baseOptInput,
    enrouteMinSocPct: effectiveEnrouteReserve,
    mode: 'FASTEST',
  });
  if (fastest.feasible) {
    options.push({
      optionId: 'rec-fastest',
      rankLabel: 'Fastest Recovery',
      strategy: 'FASTEST',
      recommendedSpeedKmh: input.cruisingSpeedKmh,
      acRecommended: input.acOn,
      reachableAboveReserve: true,
      plan: fastest,
      summary: `Reaches destination in ~${Math.round(fastest.totalJourneyTimeMin)} min with ${fastest.stops.length} stop(s), keeping ≥${effectiveEnrouteReserve}% reserve.`,
    });
  }

  const balanced = optimizeChargingStops({
    ...baseOptInput,
    enrouteMinSocPct: effectiveEnrouteReserve,
    mode: 'BALANCED',
  });
  if (balanced.feasible) {
    options.push({
      optionId: 'rec-balanced',
      rankLabel: 'Balanced & Safer Margin',
      strategy: 'BALANCED',
      recommendedSpeedKmh: input.cruisingSpeedKmh,
      acRecommended: input.acOn,
      reachableAboveReserve: true,
      plan: balanced,
      summary: `Balanced time & cost (~₹${balanced.totalChargingCostInr}) with ${balanced.stops.length} stop(s).`,
    });
  }

  if (options.length > 0) {
    return {
      reason: input.reason,
      status: 'RECOVERY_AVAILABLE',
      reachableBudgetKm: budgetPred.estimatedRangeMidKm,
      conservativeReachableKm: budgetPred.estimatedRangeMinKm,
      staleSocWarning,
      options,
      emergencyInfo: {
        nationalEmergency: INDIA_EMERGENCY_NUMBERS.nationalEmergency,
        highwayHelpline: INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline,
        oemRsaPhone: input.oemRsaPhone,
        message: 'If conditions worsen, reduce cruising speed and contact roadside assistance.',
      },
    };
  }

  // Tier 2: Eco-speed rescue (drop speed to 65 km/h, AC off, lower reserve floor to 5% emergency buffer)
  for (const ecoSpeed of [70, 60]) {
    const ecoPlan = optimizeChargingStops({
      ...baseOptInput,
      cruisingSpeedKmh: ecoSpeed,
      acOn: false,
      enrouteMinSocPct: 5,
      destinationMinSocPct: Math.min(input.destinationMinSocPct, 8),
      mode: 'FASTEST',
    });
    if (ecoPlan.feasible) {
      options.push({
        optionId: `rec-eco-${ecoSpeed}`,
        rankLabel: `Eco-Speed Rescue (${ecoSpeed} km/h, AC Off)`,
        strategy: 'ECO_RESCUE',
        recommendedSpeedKmh: ecoSpeed,
        acRecommended: false,
        reachableAboveReserve: false,
        plan: ecoPlan,
        summary: `Emergency eco mode: reducing speed to ${ecoSpeed} km/h with AC off reaches the next charger above a 5% hard buffer.`,
      });
      break;
    }
  }

  if (options.length > 0) {
    return {
      reason: input.reason,
      status: 'ECO_RESCUE_REQUIRED',
      reachableBudgetKm: budgetPred.estimatedRangeMidKm,
      conservativeReachableKm: budgetPred.estimatedRangeMinKm,
      staleSocWarning,
      options,
      emergencyInfo: {
        nationalEmergency: INDIA_EMERGENCY_NUMBERS.nationalEmergency,
        highwayHelpline: INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline,
        oemRsaPhone: input.oemRsaPhone,
        message:
          'WARNING: Normal highway speed cannot reach a compatible charger safely. Switch to eco speed immediately or call highway helpline 1033.',
      },
    };
  }

  // Tier 3: Critical Emergency — no verified reachable station
  return {
    reason: input.reason,
    status: 'EMERGENCY_NO_STATION',
    reachableBudgetKm: budgetPred.estimatedRangeMidKm,
    conservativeReachableKm: budgetPred.estimatedRangeMinKm,
    staleSocWarning,
    options: [],
    emergencyInfo: {
      nationalEmergency: INDIA_EMERGENCY_NUMBERS.nationalEmergency,
      highwayHelpline: INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline,
      oemRsaPhone: input.oemRsaPhone,
      message:
        'CRITICAL: No verified compatible charging station is reachable from your current position and battery level. Pull over safely off the carriageway and contact Roadside Assistance, NHAI 1033, or emergency 112.',
    },
  };
}
