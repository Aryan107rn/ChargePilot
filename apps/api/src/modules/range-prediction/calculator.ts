import type {
  BodyType,
  ConfidenceLevel,
  RangeFactorDTO,
  RangePredictRequest,
  RangePredictionDTO,
} from '@chargepilot/shared';

export interface VehiclePhysicsInput {
  variantId: string;
  bodyType: BodyType;
  grossCapacityKwh: number | null;
  usableCapacityKwh: number | null;
  curbWeightKg: number | null;
  dragCoefficientCd: number | null;
  frontalAreaM2: number | null;
  nominalWhPerKm: number | null;
  maxDcPowerKw: number | null;
  maxAcPowerKw?: number | null;
  certifiedRangeKm: number | null;
  independentRealWorldRangeKm: number | null;
}

const GRAVITY = 9.80665;
const JOULES_PER_KWH = 3_600_000;
const DEFAULT_DRIVE_EFFICIENCY = 0.87;
const DEFAULT_REGEN_EFFICIENCY = 0.62;
const DEFAULT_ROLLING_RESISTANCE = 0.011;
const BASE_ELECTRONICS_KW = 0.35;

/** Conservative fallback aerodynamic & mass estimates by body class (explicitly flagged in assumptions) */
const BODY_CLASS_DEFAULTS: Record<BodyType, { massKg: number; cd: number; areaM2: number; regenCapKw: number }> = {
  HATCHBACK: { massKg: 1180, cd: 0.32, areaM2: 2.15, regenCapKw: 28 },
  SEDAN: { massKg: 1320, cd: 0.28, areaM2: 2.25, regenCapKw: 35 },
  COMPACT_SUV: { massKg: 1450, cd: 0.34, areaM2: 2.48, regenCapKw: 40 },
  SUV: { massKg: 1750, cd: 0.32, areaM2: 2.68, regenCapKw: 55 },
  MPV: { massKg: 1780, cd: 0.34, areaM2: 2.85, regenCapKw: 45 },
};

const DRIVING_STYLE_MULTIPLIERS = {
  ECO: 0.94,
  NORMAL: 1.0,
  SPIRITED: 1.12,
} as const;

const RAIN_ROLLING_MULTIPLIERS = {
  NONE: 1.0,
  LIGHT: 1.06,
  HEAVY: 1.12,
} as const;

function airDensityKgPerM3(tempC: number): number {
  // Ideal gas law approximation at sea-level pressure (101325 Pa)
  return 101_325 / (287.058 * (tempC + 273.15));
}

function thermalUsableDerateFactor(tempC: number): number {
  if (tempC < 5) return 0.9;
  if (tempC < 15) return 0.95;
  if (tempC > 43) return 0.96;
  return 1.0;
}

function acAuxiliaryKw(tempC: number, acOn: boolean): number {
  if (!acOn) return 0;
  if (tempC >= 40) return 2.4; // Vidarbha / Nagpur peak summer cooling load
  if (tempC >= 32) return 1.8;
  if (tempC >= 24) return 1.1;
  if (tempC <= 12) return 2.2; // Cabin heating
  return 0.6;
}

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

/**
 * Stage 1 physics-informed EV range & energy consumption estimator.
 * Never fabricates missing OEM specs silently: tracks assumptions and lowers confidence
 * when usable capacity, curb weight, Cd*A, or SOC freshness are incomplete.
 */
export function predictVehicleRange(
  vehicle: VehiclePhysicsInput,
  input: RangePredictRequest,
): RangePredictionDTO {
  const assumptions: string[] = [];
  const bodyDefaults = BODY_CLASS_DEFAULTS[vehicle.bodyType];

  // 1. Effective usable capacity
  let usableCapacityKwh: number;
  let capacityBasis: 'USABLE_VERIFIED' | 'GROSS_DERATED_ESTIMATE';
  if (vehicle.usableCapacityKwh !== null && vehicle.usableCapacityKwh > 0) {
    usableCapacityKwh = vehicle.usableCapacityKwh;
    capacityBasis = 'USABLE_VERIFIED';
  } else if (vehicle.grossCapacityKwh !== null && vehicle.grossCapacityKwh > 0) {
    // Typical OEM bottom/top buffer reserve (~5%) when only gross capacity is published
    usableCapacityKwh = vehicle.grossCapacityKwh * 0.95;
    capacityBasis = 'GROSS_DERATED_ESTIMATE';
    assumptions.push(
      `Usable capacity not published; conservatively derated gross ${vehicle.grossCapacityKwh} kWh by 5% (${roundTo(usableCapacityKwh, 2)} kWh).`,
    );
  } else {
    throw new Error('Cannot predict range: neither usable nor gross battery capacity is available for this variant.');
  }

  // 2. Physical parameters (use verified values when present; otherwise flag body-class fallback)
  let massKg = vehicle.curbWeightKg ?? bodyDefaults.massKg;
  if (vehicle.curbWeightKg === null) {
    assumptions.push(`Curb weight unknown; using ${vehicle.bodyType} class estimate (${bodyDefaults.massKg} kg).`);
  }
  massKg += input.payloadKg;

  let cd = vehicle.dragCoefficientCd ?? bodyDefaults.cd;
  let areaM2 = vehicle.frontalAreaM2 ?? bodyDefaults.areaM2;
  if (vehicle.dragCoefficientCd === null || vehicle.frontalAreaM2 === null) {
    assumptions.push(
      `Aerodynamic Cd/A unknown; using ${vehicle.bodyType} class estimate (Cd ${cd}, A ${areaM2} m²).`,
    );
  }

  // 3. Temperature & SOH capacity adjustment
  const sohFactor = (input.sohPct ?? 100) / 100;
  if (input.sohPct === undefined) {
    assumptions.push('Battery health (SOH) not provided; assuming 100% with wider uncertainty margin.');
  }
  const tempCapFactor = thermalUsableDerateFactor(input.ambientTempC);
  const effectiveCapacityKwh = usableCapacityKwh * sohFactor * tempCapFactor;
  const availableEnergyKwh = Math.max(0, effectiveCapacityKwh * (input.socPct / 100));

  // 4. Flat-road baseline consumption at cruising speed (for factor delta attribution)
  const vMs = input.avgSpeedKmh / 3.6;
  const windMs = input.headwindKmh / 3.6;
  const rho = airDensityKgPerM3(input.ambientTempC);
  const crr = DEFAULT_ROLLING_RESISTANCE * RAIN_ROLLING_MULTIPLIERS[input.rainIntensity];

  const refVMs = 80 / 3.6;
  const fRollBase = DEFAULT_ROLLING_RESISTANCE * massKg * GRAVITY;
  const fAeroRef = 0.5 * airDensityKgPerM3(25) * cd * areaM2 * refVMs * refVMs;
  const refDriveWhPerKm = ((fRollBase + fAeroRef) * 1000) / DEFAULT_DRIVE_EFFICIENCY / 3600;
  const refAuxWhPerKm = (BASE_ELECTRONICS_KW / 80) * 1000;
  const baselineWhPerKm = refDriveWhPerKm + refAuxWhPerKm;

  // Actual flat-road rolling + aero with wind/temp/rain
  const fRoll = crr * massKg * GRAVITY;
  const airSpeed = Math.max(0, vMs + windMs);
  const fAero = 0.5 * rho * cd * areaM2 * airSpeed * airSpeed;
  const driveFlatWhPerKm = ((fRoll + fAero) * 1000) / DEFAULT_DRIVE_EFFICIENCY / 3600;

  // When exact Cd/A aren't published but verified real-world range (e.g. C75) exists,
  // temper overly pessimistic generic body-class drag slightly toward real-world data.
  let dragClassScale = 1.0;
  if (
    (vehicle.dragCoefficientCd === null || vehicle.frontalAreaM2 === null) &&
    vehicle.independentRealWorldRangeKm !== null &&
    vehicle.independentRealWorldRangeKm > 0
  ) {
    const impliedRealWhPerKm = (usableCapacityKwh * 1000) / vehicle.independentRealWorldRangeKm;
    const raw80 = baselineWhPerKm;
    if (raw80 > impliedRealWhPerKm * 1.08) {
      dragClassScale = Math.max(0.76, Math.min(1.0, (impliedRealWhPerKm * 1.06) / raw80));
      assumptions.push(
        `Adjusted missing-aero baseline toward verified real-world range (${vehicle.independentRealWorldRangeKm} km).`,
      );
    }
  }

  // Traffic + driving style on propulsion energy
  const styleMult = DRIVING_STYLE_MULTIPLIERS[input.drivingStyle];
  const driveWithTrafficWhPerKm = driveFlatWhPerKm * dragClassScale * input.trafficFactor * styleMult;

  // Auxiliary load (electronics + HVAC)
  const acKw = acAuxiliaryKw(input.ambientTempC, input.acOn);
  const auxWhPerKm = ((BASE_ELECTRONICS_KW + acKw) / input.avgSpeedKmh) * 1000;

  // Elevation impact (only exact when distanceKm is supplied)
  const evalDistanceKm = input.distanceKm ?? 100;
  let elevationNetWhPerKm = 0;
  let climbWhPerKm = 0;
  let regenWhPerKm = 0;

  if (input.elevationGainM > 0 || input.elevationLossM > 0) {
    // Climb potential energy: m*g*h / eta_drive
    const climbKwh = (massKg * GRAVITY * input.elevationGainM) / DEFAULT_DRIVE_EFFICIENCY / JOULES_PER_KWH;
    // Regen recovery: capped by vehicle/class peak regen power over assumed descent duration
    const rawRegenKwh = (massKg * GRAVITY * input.elevationLossM * DEFAULT_REGEN_EFFICIENCY) / JOULES_PER_KWH;
    const maxRegenHours = evalDistanceKm / Math.max(30, input.avgSpeedKmh);
    const maxRegenKwh = bodyDefaults.regenCapKw * 0.5 * maxRegenHours;
    const cappedRegenKwh = Math.min(rawRegenKwh, maxRegenKwh);

    climbWhPerKm = (climbKwh * 1000) / evalDistanceKm;
    regenWhPerKm = -(cappedRegenKwh * 1000) / evalDistanceKm;
    elevationNetWhPerKm = climbWhPerKm + regenWhPerKm;
  }

  // Raw physics consumption + optional personalized calibration
  const calibrationFactor = input.calibrationFactor ?? 1.0;
  const calibrationApplied = input.calibrationFactor !== undefined && Math.abs(calibrationFactor - 1) > 0.001;

  const rawPredictedWhPerKm = Math.max(
    80,
    driveWithTrafficWhPerKm + auxWhPerKm + elevationNetWhPerKm,
  );
  const predictedWhPerKm = rawPredictedWhPerKm * calibrationFactor;

  // 5. Factor breakdown for explainability
  const factors: RangeFactorDTO[] = [];
  const pushFactor = (code: string, label: string, deltaWh: number, note: string) => {
    if (Math.abs(deltaWh) < 0.5) return;
    factors.push({
      code,
      label,
      impactWhPerKm: roundTo(deltaWh, 1),
      impactPct: roundTo((deltaWh / baselineWhPerKm) * 100, 1),
      note,
    });
  };

  pushFactor(
    'SPEED_AERO',
    `Cruising speed (${input.avgSpeedKmh} km/h)`,
    ((0.5 * rho * cd * areaM2 * vMs * vMs * 1000) / DEFAULT_DRIVE_EFFICIENCY / 3600) -
      (fAeroRef * 1000) / DEFAULT_DRIVE_EFFICIENCY / 3600,
    input.avgSpeedKmh >= 95
      ? 'High expressway speed increases aerodynamic drag quadratically.'
      : 'Aerodynamic load relative to an 80 km/h baseline.',
  );

  if (Math.abs(input.headwindKmh) >= 5) {
    const noWindAero = (0.5 * rho * cd * areaM2 * vMs * vMs * 1000) / DEFAULT_DRIVE_EFFICIENCY / 3600;
    const windAero = (0.5 * rho * cd * areaM2 * airSpeed * airSpeed * 1000) / DEFAULT_DRIVE_EFFICIENCY / 3600;
    pushFactor(
      'WIND',
      input.headwindKmh > 0 ? `Headwind (${input.headwindKmh} km/h)` : `Tailwind (${Math.abs(input.headwindKmh)} km/h)`,
      windAero - noWindAero,
      'Relative airspeed directly changes aerodynamic drag.',
    );
  }

  if (acKw > 0) {
    pushFactor(
      'HVAC',
      `Climate control (${input.ambientTempC}°C ambient)`,
      (acKw / input.avgSpeedKmh) * 1000,
      input.ambientTempC >= 38
        ? 'High cabin-cooling demand in Indian summer heat.'
        : 'Estimated compressor/blower auxiliary draw.',
    );
  }

  if (input.rainIntensity !== 'NONE') {
    pushFactor(
      'RAIN',
      `Rain rolling resistance (${input.rainIntensity})`,
      (((crr - DEFAULT_ROLLING_RESISTANCE) * massKg * GRAVITY * 1000) / DEFAULT_DRIVE_EFFICIENCY) / 3600,
      'Wet road surface increases rolling resistance.',
    );
  }

  if (input.trafficFactor > 1.01) {
    pushFactor(
      'TRAFFIC',
      `Traffic / stop-go (${roundTo((input.trafficFactor - 1) * 100, 0)}% overhead)`,
      driveFlatWhPerKm * (input.trafficFactor - 1),
      'Repeated acceleration cycles increase net energy draw.',
    );
  }

  if (input.drivingStyle !== 'NORMAL') {
    pushFactor(
      'DRIVING_STYLE',
      `Driving style (${input.drivingStyle})`,
      driveFlatWhPerKm * input.trafficFactor * (styleMult - 1),
      input.drivingStyle === 'ECO' ? 'Smooth throttle and gentler braking.' : 'Harder acceleration and overtaking.',
    );
  }

  if (climbWhPerKm > 0.5) {
    pushFactor('ELEVATION_GAIN', `Uphill climb (+${input.elevationGainM} m)`, climbWhPerKm, 'Energy spent climbing elevation.');
  }
  if (regenWhPerKm < -0.5) {
    pushFactor('ELEVATION_REGEN', `Downhill regen (-${input.elevationLossM} m)`, regenWhPerKm, 'Capped regenerative braking recovery.');
  }
  if (calibrationApplied) {
    pushFactor(
      'CALIBRATION',
      `Personalized calibration (${calibrationFactor.toFixed(2)}×)`,
      predictedWhPerKm - rawPredictedWhPerKm,
      'Adjusted from historical completed trips.',
    );
  }

  // 6. Confidence & uncertainty spread
  let uncertaintyPct = 0.08; // Base ±8% inherent environmental variance
  let missingCount = 0;
  if (capacityBasis === 'GROSS_DERATED_ESTIMATE') {
    uncertaintyPct += 0.03;
    missingCount++;
  }
  if (vehicle.curbWeightKg === null) {
    uncertaintyPct += 0.02;
    missingCount++;
  }
  if (vehicle.dragCoefficientCd === null || vehicle.frontalAreaM2 === null) {
    uncertaintyPct += 0.04;
    missingCount++;
  }
  if (input.sohPct === undefined) {
    uncertaintyPct += 0.02;
  }
  if (input.socLastUpdatedMinutesAgo !== undefined && input.socLastUpdatedMinutesAgo > 60) {
    uncertaintyPct += 0.04;
    assumptions.push(
      `Battery reading is ${Math.round(input.socLastUpdatedMinutesAgo)} min old; uncertainty widened.`,
    );
  }
  if (calibrationApplied) {
    uncertaintyPct = Math.max(0.06, uncertaintyPct - 0.03);
  }

  uncertaintyPct = Math.min(0.25, uncertaintyPct);
  const confidenceLevel: ConfidenceLevel =
    missingCount === 0 && uncertaintyPct <= 0.1
      ? 'HIGH'
      : missingCount <= 2 && uncertaintyPct <= 0.18
        ? 'MEDIUM'
        : 'LOW';

  const midRangeKm = (availableEnergyKwh * 1000) / predictedWhPerKm;
  // Conservative (min range) = higher consumption; optimistic (max range) = lower consumption
  const minRangeKm = (availableEnergyKwh * 1000) / (predictedWhPerKm * (1 + uncertaintyPct));
  const maxRangeKm = (availableEnergyKwh * 1000) / (predictedWhPerKm * (1 - uncertaintyPct * 0.7));

  let estimatedEnergyForDistanceKwh: number | null = null;
  let arrivalSocMid: number | null = null;
  let arrivalSocMin: number | null = null;
  let arrivalSocMax: number | null = null;

  if (input.distanceKm !== undefined) {
    estimatedEnergyForDistanceKwh = (input.distanceKm * predictedWhPerKm) / 1000;
    const minEnergy = estimatedEnergyForDistanceKwh * (1 - uncertaintyPct * 0.7);
    const maxEnergy = estimatedEnergyForDistanceKwh * (1 + uncertaintyPct);

    arrivalSocMid = roundTo(
      Math.max(0, input.socPct - (estimatedEnergyForDistanceKwh / effectiveCapacityKwh) * 100),
      1,
    );
    arrivalSocMin = roundTo(Math.max(0, input.socPct - (maxEnergy / effectiveCapacityKwh) * 100), 1);
    arrivalSocMax = roundTo(Math.max(0, input.socPct - (minEnergy / effectiveCapacityKwh) * 100), 1);
    estimatedEnergyForDistanceKwh = roundTo(estimatedEnergyForDistanceKwh, 2);
  }

  return {
    variantId: vehicle.variantId,
    socPct: input.socPct,
    usableCapacityKwh: roundTo(usableCapacityKwh, 2),
    capacityBasis,
    availableEnergyKwh: roundTo(availableEnergyKwh, 2),
    predictedWhPerKm: roundTo(predictedWhPerKm, 1),
    predictedKmPerKwh: roundTo(1000 / predictedWhPerKm, 2),
    estimatedRangeMidKm: roundTo(midRangeKm, 1),
    estimatedRangeMinKm: roundTo(minRangeKm, 1),
    estimatedRangeMaxKm: roundTo(maxRangeKm, 1),
    distanceEvaluatedKm: input.distanceKm ?? null,
    estimatedEnergyForDistanceKwh,
    predictedArrivalSocMidPct: arrivalSocMid,
    predictedArrivalSocMinPct: arrivalSocMin,
    predictedArrivalSocMaxPct: arrivalSocMax,
    confidenceLevel,
    calibrationApplied,
    assumptions,
    disclaimer:
      'ChargePilot range predictions are physics-informed estimates, not guaranteed values. Actual consumption varies with road conditions, speed, weather, and battery state.',
    factors,
  };
}
