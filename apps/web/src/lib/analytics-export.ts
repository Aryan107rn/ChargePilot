import type { JourneyAnalyticsReportDTO } from '@chargepilot/shared';

const columns = ['tripId', 'originLabel', 'destinationLabel', 'actualDistanceKm', 'predictedEnergyKwh',
  'actualEnergyKwh', 'avgWhPerKm', 'predictedVsActualErrorPct', 'chargingSessionCount', 'totalChargeTimeMin',
  'predictedCostInr', 'actualCostInr', 'efficiencyScore', 'completedAt', 'measurementsEstimated'] as const;

export function serializeAnalytics(reports: JourneyAnalyticsReportDTO[], format: 'csv' | 'json'): string {
  if (format === 'json') return JSON.stringify({ reports }, null, 2);
  const cell = (value: unknown) => {
    const text = String(value ?? '');
    const safe = /^[=+@\-\t\r]/.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  return [columns.join(','), ...reports.map((r) => columns.map((key) => cell(r[key])).join(','))].join('\r\n');
}

export function downloadAnalytics(reports: JourneyAnalyticsReportDTO[], format: 'csv' | 'json') {
  const url = URL.createObjectURL(new Blob([serializeAnalytics(reports, format)], {
    type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json',
  }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'chargepilot-history.' + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
