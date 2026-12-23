import type {
  JourneyAnalyticsReportDTO,
  ReliabilityConfidenceLevel,
  StationReliabilityDTO,
} from '@chargepilot/shared';

/**
 * Stage 2 Personalized Efficiency Calibration (EWMA).
 * Requires >= 3 verified trips and clamps factor to [0.75, 1.35] so outliers cannot corrupt predictions.
 */
export function updateCalibrationFactor(params: {
  currentFactor: number;
  sampleCount: number;
  predictedEnergyKwh: number;
  actualEnergyKwh: number;
  alpha?: number;
}): { factor: number; sampleCount: number; applied: boolean } {
  if (params.predictedEnergyKwh <= 1 || params.actualEnergyKwh <= 1) {
    return { factor: params.currentFactor, sampleCount: params.sampleCount, applied: false };
  }
  const rawRatio = params.actualEnergyKwh / params.predictedEnergyKwh;
  // Ignore physically impossible outlier trips
  if (rawRatio < 0.5 || rawRatio > 1.9) {
    return { factor: params.currentFactor, sampleCount: params.sampleCount, applied: false };
  }

  const clampedRatio = Math.max(0.75, Math.min(1.35, rawRatio));
  const nextCount = params.sampleCount + 1;
  const alpha = params.alpha ?? 0.3;
  const rawNext =
    params.sampleCount === 0
      ? clampedRatio
      : (1 - alpha) * params.currentFactor + alpha * clampedRatio;
  const nextFactor = Math.round(Math.max(0.75, Math.min(1.35, rawNext)) * 1000) / 1000;

  return {
    factor: nextFactor,
    sampleCount: nextCount,
    applied: nextCount >= 3,
  };
}

export interface ReliabilityObservationInput {
  successfulSessions: number;
  workingReports: number;
  outageReports: number;
  connectorFaultReports: number;
  uptimeObservationsPct: number | null;
  lastObservedHoursAgo: number | null;
}

const MIN_RELIABILITY_OBSERVATIONS = 5;

/**
 * Honest Charging Station Reliability Scoring.
 * Never invents scores without sufficient observations (returns score: null, INSUFFICIENT_DATA).
 */
export function computeStationReliability(
  input: ReliabilityObservationInput,
): StationReliabilityDTO {
  const observationCount =
    input.successfulSessions +
    input.workingReports +
    input.outageReports +
    input.connectorFaultReports;

  if (observationCount < MIN_RELIABILITY_OBSERVATIONS) {
    return {
      score: null,
      confidenceLevel: 'INSUFFICIENT_DATA',
      observationCount,
      outageReportCount: input.outageReports + input.connectorFaultReports,
      avgUptime30dPct: input.uptimeObservationsPct,
      dataFreshnessHours: input.lastObservedHoursAgo,
      computedAt: new Date().toISOString(),
    };
  }

  const positive = input.successfulSessions * 1.4 + input.workingReports;
  const negative = input.outageReports * 2.2 + input.connectorFaultReports * 1.4;
  const ratio = positive / Math.max(1, positive + negative);
  let score = ratio * 85;

  if (input.uptimeObservationsPct !== null) {
    score = score * 0.7 + input.uptimeObservationsPct * 0.3;
  }

  // Freshness decay penalty
  if (input.lastObservedHoursAgo !== null) {
    if (input.lastObservedHoursAgo <= 48) score += 12;
    else if (input.lastObservedHoursAgo <= 168) score += 6;
    else if (input.lastObservedHoursAgo > 720) score -= 12;
  }

  const boundedScore = Math.round(Math.max(0, Math.min(100, score)));
  const confidenceLevel: ReliabilityConfidenceLevel =
    observationCount >= 20 ? 'HIGH' : observationCount >= 10 ? 'MEDIUM' : 'LOW';

  return {
    score: boundedScore,
    confidenceLevel,
    observationCount,
    outageReportCount: input.outageReports + input.connectorFaultReports,
    avgUptime30dPct: input.uptimeObservationsPct,
    dataFreshnessHours: input.lastObservedHoursAgo,
    computedAt: new Date().toISOString(),
  };
}

export function formatAnalyticsCsv(reports: JourneyAnalyticsReportDTO[]): string {
  const headers = [
    'tripId',
    'originLabel',
    'destinationLabel',
    'actualDistanceKm',
    'predictedEnergyKwh',
    'actualEnergyKwh',
    'avgWhPerKm',
    'predictedVsActualErrorPct',
    'chargingSessionCount',
    'totalChargeTimeMin',
    'predictedCostInr',
    'actualCostInr',
    'efficiencyScore',
    'updatedCalibrationFactor',
    'completedAt',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = reports.map((r) => headers.map((h) => esc(r[h as keyof JourneyAnalyticsReportDTO])).join(','));
  return [headers.join(','), ...rows].join('\n');
}
