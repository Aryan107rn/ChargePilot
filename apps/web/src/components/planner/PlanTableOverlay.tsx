import { Download, Table2, X } from 'lucide-react';
import { formatInr } from '../../lib/trip-cost';
import type { OptimizedPlanDTO, PlannedStopDTO } from '@chargepilot/shared';
import {
  formatClockTime,
  formatDistance,
  formatDuration,
  formatEnergyRate,
  type DistanceUnits,
} from '../../lib/units';

interface PlanTableOverlayProps {
  originLabel: string;
  destinationLabel: string;
  initialSocPct: number;
  departureTimeIso: string;
  plan: OptimizedPlanDTO;
  units: DistanceUnits;
  leftOffsetClass: string;
  onClose: () => void;
  onSelectStop?: (stationId: string) => void;
}

interface TableRow {
  label: string;
  sublabel?: string;
  stop?: PlannedStopDTO;
  arrivalSoc: string;
  departSoc: string;
  chargeText: string;
  distanceKm: number;
  driveMin: number;
  arrivalTime: string;
  departTime: string;
}

export function PlanTableOverlay({
  originLabel,
  destinationLabel,
  initialSocPct,
  departureTimeIso,
  plan,
  units,
  leftOffsetClass,
  onClose,
  onSelectStop,
}: PlanTableOverlayProps) {
  const rows: TableRow[] = [];
  let elapsedMin = 0;
  let prevKm = 0;
  const avgSpeed = plan.totalDriveTimeMin > 0 ? plan.totalDistanceKm / (plan.totalDriveTimeMin / 60) : 70;

  rows.push({
    label: originLabel,
    arrivalSoc: '—',
    departSoc: `${Math.round(initialSocPct)}%`,
    chargeText: '—',
    distanceKm: 0,
    driveMin: 0,
    arrivalTime: '—',
    departTime: formatClockTime(departureTimeIso, 0),
  });

  for (const s of plan.stops) {
    const legKm = Math.max(0, s.distanceFromOriginKm - prevKm);
    const legDriveMin = Math.round((legKm / Math.max(30, avgSpeed)) * 60 + s.detourTimeMin);
    elapsedMin += legDriveMin;
    const arrTime = formatClockTime(departureTimeIso, elapsedMin);
    const totalStopMin = s.chargeDurationMin + s.overheadMin;
    elapsedMin += totalStopMin;
    const depTime = formatClockTime(departureTimeIso, elapsedMin);
    prevKm = s.distanceFromOriginKm;

    rows.push({
      label: s.stationName,
      sublabel: s.operatorName,
      stop: s,
      arrivalSoc: `${Math.round(s.predictedArrivalSocPct)}%`,
      departSoc: `${Math.round(s.targetDepartureSocPct)}%`,
      chargeText: `${formatDuration(s.chargeDurationMin)} (+${s.overheadMin} min)`,
      distanceKm: legKm,
      driveMin: legDriveMin,
      arrivalTime: arrTime,
      departTime: depTime,
    });
  }

  const finalLegKm = Math.max(0, plan.totalDistanceKm - prevKm);
  const finalDriveMin = Math.max(0, Math.round(plan.totalJourneyTimeMin - elapsedMin));
  rows.push({
    label: destinationLabel,
    arrivalSoc: `${Math.round(plan.predictedArrivalSocPct)}%`,
    departSoc: '—',
    chargeText: '—',
    distanceKm: finalLegKm,
    driveMin: finalDriveMin,
    arrivalTime: formatClockTime(departureTimeIso, plan.totalJourneyTimeMin),
    departTime: '—',
  });

  const whPerKm = plan.totalDistanceKm > 0 ? (plan.totalEnergyKwh * 1000) / plan.totalDistanceKm : 0;

  function exportCsv() {
    const header = [
      'Waypoint',
      'Operator',
      'Energy added (kWh)',
      'Rate (INR/kWh)',
      'Rate source',
      'Session fee (INR)',
      'Estimated charge (INR)',
      'Arrival SoC',
      'Depart SoC',
      'Charge Duration',
      'Leg Distance',
      'Leg Drive Time',
      'Arrival',
      'Departure',
    ];
    const csvRows = [
      header.join(','),
      ...rows.map((r) =>
        [
          `"${r.label.replace(/"/g, '""')}"`,
          `"${(r.sublabel ?? '').replace(/"/g, '""')}"`,
          r.stop?.energyToChargeKwh ?? '',
          r.stop?.pricing?.rateInrPerKwh ?? '',
          r.stop?.pricing ? (r.stop.pricing.usedFallbackRate ? 'Assumed' : r.stop.isSimulated ? 'Simulated' : 'Station') : '',
          r.stop?.pricing?.sessionFeeInr ?? '',
          r.stop?.estimatedCostInr ?? '',
          r.arrivalSoc,
          r.departSoc,
          `"${r.chargeText}"`,
          `"${formatDistance(r.distanceKm, units)}"`,
          `"${formatDuration(r.driveMin)}"`,
          `"${r.arrivalTime}"`,
          `"${r.departTime}"`,
        ].join(','),
      ),
    ];
    const totals = Array<string>(header.length).fill('');
    totals[0] = 'Estimated charging total';
    totals[header.indexOf('Estimated charge (INR)')] = plan.totalChargingCostInr.toFixed(2);
    csvRows.push(totals.join(','));
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chargepilot-plan-${originLabel.slice(0, 12)}-${destinationLabel.slice(0, 12)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className={`cp-panel absolute bottom-3 right-3 z-30 flex max-h-[42vh] flex-col overflow-hidden rounded-2xl left-3 ${leftOffsetClass}`}
      style={{ maxWidth: '880px' }}
    >
      <div className="flex items-center justify-between border-b border-[var(--cp-border)] px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--cp-text)]">
          <Table2 className="h-4 w-4 text-[var(--cp-accent)]" />
          <span>
            {originLabel} — {destinationLabel}
          </span>
          <span className="hidden font-mono text-[10px] font-normal text-[var(--cp-text-muted)] sm:inline">
            {plan.totalEnergyKwh.toFixed(1)} kWh · {formatEnergyRate(whPerKm, units)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
            Export
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close plan table"
            className="rounded-lg p-1 text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="overflow-auto">
        <table className="w-full min-w-[820px] text-left text-[11px]">
          <thead className="sticky top-0 bg-[var(--cp-panel-subtle)] text-[10px] uppercase tracking-wider text-[var(--cp-text-subtle)]">
            <tr>
              <th className="px-3 py-2 font-semibold">Waypoint</th>
              <th className="px-2 py-2 font-semibold">Added</th>
              <th className="px-2 py-2 font-semibold">Est. cost</th>
              <th className="px-2 py-2 font-semibold">Arr. SoC</th>
              <th className="px-2 py-2 font-semibold">Dep. SoC</th>
              <th className="px-2 py-2 font-semibold">Charge duration</th>
              <th className="px-2 py-2 font-semibold">Distance</th>
              <th className="px-2 py-2 font-semibold">Drive</th>
              <th className="px-2 py-2 font-semibold">Arrival</th>
              <th className="px-3 py-2 font-semibold">Departure</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--cp-border)]">
            {rows.map((r, i) => (
              <tr
                key={`${r.label}-${i}`}
                onClick={() => r.stop && onSelectStop?.(r.stop.stationId)}
                className={r.stop ? 'cursor-pointer hover:bg-[var(--cp-accent-soft)]/40' : ''}
              >
                <td className="max-w-[210px] truncate px-3 py-2 font-medium text-[var(--cp-text)]">
                  {r.label}
                  {r.sublabel && (
                    <span className="ml-1 text-[10px] text-[var(--cp-text-subtle)]">
                      [{r.sublabel}]
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-2 py-2 tabular-nums">{r.stop ? `${r.stop.energyToChargeKwh.toFixed(2)} kWh` : '—'}</td>
                <td className="px-2 py-2 font-semibold tabular-nums">
                  {r.stop ? formatInr(r.stop.estimatedCostInr) : '—'}
                  {r.stop?.pricing?.usedFallbackRate && <span className="block text-[10px] font-normal">Assumed rate</span>}
                </td>
                <td className="px-2 py-2 font-mono text-[var(--cp-text-muted)]">{r.arrivalSoc}</td>
                <td className="px-2 py-2 font-mono text-[var(--cp-accent)]">{r.departSoc}</td>
                <td className="px-2 py-2 font-mono text-[var(--cp-text-muted)]">{r.chargeText}</td>
                <td className="px-2 py-2 font-mono text-[var(--cp-text-muted)]">
                  {i === 0 ? '—' : formatDistance(r.distanceKm, units)}
                </td>
                <td className="px-2 py-2 font-mono text-[var(--cp-text-muted)]">
                  {i === 0 ? '—' : formatDuration(r.driveMin)}
                </td>
                <td className="px-2 py-2 font-mono text-[var(--cp-text-muted)]">{r.arrivalTime}</td>
                <td className="px-3 py-2 font-mono text-[var(--cp-text-muted)]">{r.departTime}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-[var(--cp-border)] bg-[var(--cp-panel-subtle)] font-mono text-[11px] font-semibold text-[var(--cp-text)]">
            <tr>
              <td className="px-3 py-2">Total ({plan.stops.length} stops)</td>
              <td className="whitespace-nowrap px-2 py-2">{plan.stops.reduce((sum, stop) => sum + stop.energyToChargeKwh, 0).toFixed(2)} kWh</td>
              <td className="px-2 py-2">{formatInr(plan.totalChargingCostInr)}</td>
              <td className="px-2 py-2">{Math.round(plan.predictedArrivalSocPct)}%</td>
              <td className="px-2 py-2">—</td>
              <td className="px-2 py-2 text-[var(--cp-accent)]">
                {formatDuration(plan.totalChargeTimeMin + plan.totalOverheadTimeMin)}
              </td>
              <td className="px-2 py-2">{formatDistance(plan.totalDistanceKm, units)}</td>
              <td className="px-2 py-2">{formatDuration(plan.totalDriveTimeMin)}</td>
              <td className="px-2 py-2" colSpan={2}>
                Total: {formatDuration(plan.totalJourneyTimeMin)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
