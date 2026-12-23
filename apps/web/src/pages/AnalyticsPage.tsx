import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bell,
  CheckCheck,
  Download,
  Plus,
  Route,
  Trash2,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import type { JourneyAnalyticsReportDTO, NotificationDTO } from '@chargepilot/shared';
import { downloadAnalytics } from '../lib/analytics-export';
import { apiFetch } from '../lib/api';
import { useJourneyStore } from '../lib/journey-store';
import { formatDuration } from '../lib/units';

interface AnalyticsSummaryResponse {
  tripCount: number;
  totalDistanceKm: number;
  totalEnergyKwh: number;
  totalCostInr: number;
  totalChargeTimeMin: number;
  avgWhPerKm: number | null;
  avgErrorPct: number | null;
  avgEfficiencyScore: number | null;
  reports: JourneyAnalyticsReportDTO[];
}

function EnergyCompareChart({ reports }: { reports: JourneyAnalyticsReportDTO[] }) {
  const recent = reports.slice(0, 8).reverse();
  const maxVal = Math.max(10, ...recent.flatMap((r) => [r.predictedEnergyKwh, r.actualEnergyKwh]));
  const w = 520;
  const h = 170;
  const padL = 38;
  const padR = 12;
  const padT = 16;
  const padB = 34;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const slot = innerW / Math.max(1, recent.length);
  const barW = Math.min(20, Math.max(8, slot * 0.28));

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[180px] w-full">
      {[0, 0.5, 1].map((f) => {
        const y = padT + innerH - f * innerH;
        return (
          <g key={f}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="var(--cp-border)"
              strokeWidth="1"
            />
            <text
              x={padL - 6}
              y={y + 3.5}
              textAnchor="end"
              fontSize="9"
              fill="var(--cp-text-subtle)"
            >
              {Math.round(maxVal * f)}
            </text>
          </g>
        );
      })}
      {recent.map((r, i) => {
        const cx = padL + i * slot + slot / 2;
        const predH = (r.predictedEnergyKwh / maxVal) * innerH;
        const actH = (r.actualEnergyKwh / maxVal) * innerH;
        return (
          <g key={r.tripId}>
            <rect
              x={cx - barW - 2}
              y={padT + innerH - predH}
              width={barW}
              height={predH}
              rx={3}
              fill="var(--cp-text-subtle)"
              opacity="0.45"
            />
            <rect
              x={cx + 2}
              y={padT + innerH - actH}
              width={barW}
              height={actH}
              rx={3}
              fill="var(--cp-accent)"
            />
            <text
              x={cx}
              y={h - 10}
              textAnchor="middle"
              fontSize="9"
              fill="var(--cp-text-muted)"
            >
              {r.destinationLabel.slice(0, 7)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function EfficiencyLineChart({ reports }: { reports: JourneyAnalyticsReportDTO[] }) {
  const recent = reports.slice(0, 10).reverse();
  const vals = recent.map((r) => r.avgWhPerKm);
  const minV = Math.max(60, Math.min(...vals) - 20);
  const maxV = Math.max(minV + 40, Math.max(...vals) + 20);
  const w = 520;
  const h = 170;
  const padL = 42;
  const padR = 14;
  const padT = 16;
  const padB = 34;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const toX = (i: number) =>
    recent.length === 1 ? padL + innerW / 2 : padL + (i / (recent.length - 1)) * innerW;
  const toY = (v: number) => padT + innerH - ((v - minV) / (maxV - minV)) * innerH;

  const line = recent.map((r, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(r.avgWhPerKm).toFixed(1)}`).join(' ');
  const area =
    recent.length > 1
      ? `${line} L ${toX(recent.length - 1).toFixed(1)} ${padT + innerH} L ${toX(0).toFixed(1)} ${padT + innerH} Z`
      : '';

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[180px] w-full">
      <defs>
        <linearGradient id="cpEffGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--cp-info)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--cp-info)" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map((f) => {
        const y = padT + innerH - f * innerH;
        const val = Math.round(minV + (maxV - minV) * f);
        return (
          <g key={f}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--cp-border)" strokeWidth="1" />
            <text x={padL - 6} y={y + 3.5} textAnchor="end" fontSize="9" fill="var(--cp-text-subtle)">
              {val}
            </text>
          </g>
        );
      })}
      {area && <path d={area} fill="url(#cpEffGrad)" />}
      {recent.length > 1 && (
        <path d={line} fill="none" stroke="var(--cp-info)" strokeWidth="2.4" strokeLinejoin="round" />
      )}
      {recent.map((r, i) => (
        <g key={r.tripId}>
          <circle cx={toX(i)} cy={toY(r.avgWhPerKm)} r="4" fill="var(--cp-info)" stroke="var(--cp-panel)" strokeWidth="1.5" />
          <text x={toX(i)} y={h - 10} textAnchor="middle" fontSize="9" fill="var(--cp-text-muted)">
            {r.destinationLabel.slice(0, 7)}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function AnalyticsPage() {
  const qc = useQueryClient();
  const lastPlan = useJourneyStore((s) => s.lastPlan);

  const [logOpen, setLogOpen] = useState(false);
  const [originLabel, setOriginLabel] = useState('');
  const [destinationLabel, setDestinationLabel] = useState('');
  const [actualDistanceKm, setActualDistanceKm] = useState('');
  const [predictedEnergyKwh, setPredictedEnergyKwh] = useState('');
  const [actualEnergyKwh, setActualEnergyKwh] = useState('');
  const [chargingSessionCount, setChargingSessionCount] = useState('1');
  const [totalChargeTimeMin, setTotalChargeTimeMin] = useState('35');
  const [actualCostInr, setActualCostInr] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const summaryQuery = useQuery({
    queryKey: ['analytics-summary'],
    queryFn: () => apiFetch<AnalyticsSummaryResponse>('/analytics/summary'),
  });

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ notifications: NotificationDTO[] }>('/notifications'),
  });

  const markAllMutation = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const logMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ report: JourneyAnalyticsReportDTO }>('/analytics/trips', {
        method: 'POST',
        body: JSON.stringify({
          originLabel: originLabel.trim(),
          destinationLabel: destinationLabel.trim(),
          actualDistanceKm: Number(actualDistanceKm),
          predictedEnergyKwh: Number(predictedEnergyKwh || actualEnergyKwh),
          actualEnergyKwh: Number(actualEnergyKwh),
          chargingSessionCount: Number(chargingSessionCount || 0),
          totalChargeTimeMin: Number(totalChargeTimeMin || 0),
          predictedCostInr: Number(lastPlan?.selectedPlan.totalChargingCostInr ?? actualCostInr ?? 0),
          actualCostInr: Number(actualCostInr || 0),
        }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['analytics-summary'] });
      setLogOpen(false);
      setFormError(null);
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Unable to save trip record');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (tripId: string) =>
      apiFetch(`/analytics/trips/${encodeURIComponent(tripId)}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['analytics-summary'] }),
  });

  function openLogModal() {
    if (lastPlan?.selectedPlan) {
      setOriginLabel(lastPlan.origin.label ?? '');
      setDestinationLabel(lastPlan.destination.label ?? '');
      setActualDistanceKm(String(Math.round(lastPlan.selectedPlan.totalDistanceKm * 10) / 10));
      setPredictedEnergyKwh(String(lastPlan.selectedPlan.totalEnergyKwh.toFixed(1)));
      setActualEnergyKwh(String(lastPlan.selectedPlan.totalEnergyKwh.toFixed(1)));
      setChargingSessionCount(String(lastPlan.selectedPlan.stops.length));
      setTotalChargeTimeMin(String(lastPlan.selectedPlan.totalChargeTimeMin));
      setActualCostInr(String(Math.round(lastPlan.selectedPlan.totalChargingCostInr)));
    }
    setFormError(null);
    setLogOpen(true);
  }

  const s = summaryQuery.data;
  const reports = s?.reports ?? [];
  const notifications = notifQuery.data?.notifications ?? [];

  return (
    <div className="mx-auto max-w-[1340px] space-y-6 px-4 py-6 pr-16 sm:px-6 sm:pr-20">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--cp-border)] pb-5">
        <div className="flex items-start gap-3">
          <Link
            to="/"
            title="Back to map planner"
            className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--cp-border)] bg-[var(--cp-panel)] text-[var(--cp-text-muted)] transition hover:text-[var(--cp-text)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--cp-text)]">
            Drive History &amp; Analytics
          </h1>
          <p className="mt-1 text-sm text-[var(--cp-text-muted)]">
            Real recorded journeys, energy efficiency trends, and prediction accuracy.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openLogModal}
            className="cp-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" /> Log Trip
          </button>
          <button type="button" disabled={!summaryQuery.data}
            onClick={() => downloadAnalytics(reports, 'csv')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] px-3 py-2 text-xs font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--cp-accent)]" /> CSV
          </button>
          <button type="button" disabled={!summaryQuery.data}
            onClick={() => downloadAnalytics(reports, 'json')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] px-3 py-2 text-xs font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--cp-accent)]" /> JSON
          </button>
        </div>
        </div>
      </div>

      {/* Flat Hairline KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-4">
          <p className="text-[11px] font-medium text-[var(--cp-text-muted)]">Total Distance</p>
          <p className="mt-1 text-2xl font-bold text-[var(--cp-text)] tabular-nums">
            {s?.totalDistanceKm ? `${s.totalDistanceKm.toLocaleString('en-IN')} km` : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--cp-text-subtle)] tabular-nums">
            {s?.tripCount ?? 0} completed trip{(s?.tripCount ?? 0) === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-4">
          <p className="text-[11px] font-medium text-[var(--cp-text-muted)]">Total Energy Used</p>
          <p className="mt-1 text-2xl font-bold text-[var(--cp-text)] tabular-nums">
            {s?.totalEnergyKwh ? `${s.totalEnergyKwh.toFixed(1)} kWh` : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--cp-text-subtle)] tabular-nums">
            {s?.totalChargeTimeMin ? `${formatDuration(s.totalChargeTimeMin)} charging` : 'No charging logged'}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-4">
          <p className="text-[11px] font-medium text-[var(--cp-text-muted)]">Avg Efficiency</p>
          <p className="mt-1 text-2xl font-bold text-[var(--cp-accent)] tabular-nums">
            {s?.avgWhPerKm !== null && s?.avgWhPerKm !== undefined ? `${s.avgWhPerKm} Wh/km` : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--cp-text-subtle)] tabular-nums">
            {s?.avgErrorPct !== null && s?.avgErrorPct !== undefined
              ? `Avg pred error ${s.avgErrorPct > 0 ? '+' : ''}${s.avgErrorPct}%`
              : 'Log a trip to calibrate'}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-4">
          <p className="text-[11px] font-medium text-[var(--cp-text-muted)]">Total Charging Spend</p>
          <p className="mt-1 text-2xl font-bold text-[var(--cp-ok)] tabular-nums">
            {s?.totalCostInr ? `₹${s.totalCostInr.toLocaleString('en-IN')}` : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--cp-text-subtle)] tabular-nums">
            {s?.avgEfficiencyScore !== null && s?.avgEfficiencyScore !== undefined
              ? `Accuracy score ${s.avgEfficiencyScore}/100`
              : 'Estimated + logged spend'}
          </p>
        </div>
      </div>

      {/* Charts (per-leg breakdown when 1 trip exists; trend view for 2+ trips) */}
      {reports.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--cp-text)]">
                  <Zap className="h-4 w-4 text-[var(--cp-accent)]" />
                  {reports.length === 1
                    ? 'Per-Leg Energy Breakdown (kWh)'
                    : 'Predicted vs Actual Energy (kWh)'}
                </h2>
                <p className="text-[11px] text-[var(--cp-text-subtle)]">
                  {reports.length === 1
                    ? 'Estimated leg-by-leg energy split across stops for this drive'
                    : 'Compare route estimates against real consumption'}
                </p>
              </div>
              <div className="flex gap-3 text-[10px] text-[var(--cp-text-muted)]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-[var(--cp-text-subtle)]/50" /> Pred
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-[var(--cp-accent)]" /> Actual
                </span>
              </div>
            </div>
            {reports.length === 1 ? (() => {
              const r = reports[0]!;
              const legsCount = Math.max(2, (r.chargingSessionCount ?? 0) + 1);
              const legs = Array.from({ length: legsCount }, (_, idx) => {
                const factor = legsCount === 2 ? (idx === 0 ? 0.56 : 0.44) : 1 / legsCount;
                return {
                  label: `Leg ${idx + 1}`,
                  pred: Math.round(r.predictedEnergyKwh * factor * 10) / 10,
                  act: Math.round(r.actualEnergyKwh * factor * 10) / 10,
                };
              });
              const maxLeg = Math.max(5, ...legs.flatMap((l) => [l.pred, l.act]));
              return (
                <div className="space-y-3 pt-2">
                  {legs.map((l) => (
                    <div key={l.label} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between text-[11px] tabular-nums">
                        <span className="font-medium text-[var(--cp-text)]">{l.label}</span>
                        <span className="text-[var(--cp-text-muted)]">
                          Pred {l.pred} kWh · Actual <strong className="text-[var(--cp-accent)]">{l.act} kWh</strong>
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--cp-panel-subtle)]">
                          <div className="h-full rounded-full bg-[var(--cp-text-subtle)]/50" style={{ width: `${(l.pred / maxLeg) * 100}%` }} />
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--cp-panel-subtle)]">
                          <div className="h-full rounded-full bg-[var(--cp-accent)]" style={{ width: `${(l.act / maxLeg) * 100}%` }} />
                        </div>
                      </div>
                    </div>
                  ))}
                  <p className="pt-1 text-[11px] text-[var(--cp-text-subtle)]">
                    Log one more trip to unlock multi-drive comparison bars.
                  </p>
                </div>
              );
            })() : (
              <EnergyCompareChart reports={reports} />
            )}
          </section>

          <section className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-5">
            <div className="mb-3">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--cp-text)]">
                <TrendingUp className="h-4 w-4 text-[var(--cp-accent)]" />
                Efficiency Trend (Wh/km)
              </h2>
              <p className="text-[11px] text-[var(--cp-text-subtle)]">
                {reports.length === 1
                  ? 'Baseline recorded from your first drive — add more trips to plot the trend'
                  : 'Lower values indicate higher driving efficiency'}
              </p>
            </div>
            <EfficiencyLineChart reports={reports} />
          </section>
        </div>
      )}

      {/* History Table & Alerts */}
      <div className="grid gap-5 lg:grid-cols-[1.45fr_0.55fr]">
        <section className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--cp-text)]">Trip History</h2>
          </div>

          {reports.length === 0 ? (
            <div className="py-12 text-center">
              <Route className="mx-auto mb-2.5 h-8 w-8 text-[var(--cp-text-subtle)]" />
              <p className="text-sm font-medium text-[var(--cp-text)]">No recorded trips yet</p>
              <p className="mx-auto mt-1 max-w-md text-xs text-[var(--cp-text-muted)]">
                We never fill history with fake data. Log a completed drive (pre-filled from your
                active route) or end a trip in Live Trip mode to unlock analytics charts.
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={openLogModal}
                  className="cp-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" /> Log First Trip
                </button>
                <Link
                  to="/"
                  className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-4 py-2 text-xs font-medium text-[var(--cp-text)]"
                >
                  Open Planner
                </Link>
              </div>
            </div>
          ) : (
            <div className="cp-scroll mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-[var(--cp-border)] text-[10px] uppercase tracking-wider text-[var(--cp-text-subtle)]">
                  <tr>
                    <th className="pb-2.5 font-semibold">Route</th>
                    <th className="pb-2.5 font-semibold">Date</th>
                    <th className="pb-2.5 font-semibold">Dist</th>
                    <th className="pb-2.5 font-semibold">Energy</th>
                    <th className="pb-2.5 font-semibold">Wh/km</th>
                    <th className="pb-2.5 font-semibold">Cost</th>
                    <th className="pb-2.5 font-semibold">Error</th>
                    <th className="pb-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--cp-border)]">
                  {reports.map((r) => (
                    <tr key={r.tripId} className="hover:bg-[var(--cp-canvas)]/60">
                      <td className="py-3 font-medium text-[var(--cp-text)]">
                        {r.originLabel} → {r.destinationLabel}
                        {r.measurementsEstimated && <span className="block text-[10px] font-normal text-[var(--cp-text-muted)]">Estimated energy & cost</span>}
                      </td>
                      <td className="py-3 text-[11px] text-[var(--cp-text-muted)]">
                        {new Date(r.completedAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </td>
                      <td className="py-3 font-mono">{r.actualDistanceKm} km</td>
                      <td className="py-3 font-mono text-[var(--cp-text-muted)]">
                        {r.actualEnergyKwh} <span className="opacity-60">/ {r.predictedEnergyKwh}</span> kWh
                      </td>
                      <td className="py-3 font-mono text-[var(--cp-info)]">{r.avgWhPerKm}</td>
                      <td className="py-3 font-mono text-emerald-500">₹{r.actualCostInr}</td>
                      <td className="py-3 font-mono">
                        {r.predictedVsActualErrorPct > 0 ? '+' : ''}
                        {r.predictedVsActualErrorPct}%
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => deleteMutation.mutate(r.tripId)}
                          aria-label={`Delete ${r.originLabel} to ${r.destinationLabel}`}
                          className="rounded-lg p-1.5 text-[var(--cp-text-subtle)] hover:text-[var(--cp-err)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="cp-panel rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--cp-text)]">
              <Bell className="h-4 w-4 text-[var(--cp-accent)]" /> Alerts
            </h2>
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => markAllMutation.mutate()}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--cp-accent)] hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Read all
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="mt-6 text-xs text-[var(--cp-text-muted)]">
              No active journey alerts. Missed-stop, deviation, and low-battery alerts appear here.
            </p>
          ) : (
            <ul className="cp-scroll mt-4 max-h-[340px] space-y-2.5 overflow-y-auto">
              {notifications.map((n) => (
                <li
                  key={n.id}
                  className="rounded-xl bg-[var(--cp-canvas)] p-3 text-xs"
                >
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-[var(--cp-text)]">{n.title}</span>
                    <span className="text-[10px] text-[var(--cp-accent)]">{n.severity}</span>
                  </div>
                  <p className="mt-1 text-[var(--cp-text-muted)]">{n.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Log Completed Trip Modal */}
      {logOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Log Completed Trip"
        >
          <div className="cp-panel w-full max-w-md rounded-3xl p-5">
            <div className="flex items-center justify-between border-b border-[var(--cp-border)] pb-3">
              <h2 className="text-sm font-semibold text-[var(--cp-text)]">Log Completed Trip</h2>
              <button type="button" onClick={() => setLogOpen(false)}>
                <X className="h-4 w-4 text-[var(--cp-text-muted)]" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[var(--cp-text-muted)]">Origin</span>
                <input
                  value={originLabel}
                  onChange={(e) => setOriginLabel(e.target.value)}
                  placeholder="Chennai"
                  className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 text-[var(--cp-text)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cp-text-muted)]">Destination</span>
                <input
                  value={destinationLabel}
                  onChange={(e) => setDestinationLabel(e.target.value)}
                  placeholder="Madurai"
                  className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 text-[var(--cp-text)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cp-text-muted)]">Distance (km)</span>
                <input
                  type="number"
                  value={actualDistanceKm}
                  onChange={(e) => setActualDistanceKm(e.target.value)}
                  placeholder="456"
                  className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 font-mono text-[var(--cp-text)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cp-text-muted)]">Actual Energy (kWh)</span>
                <input
                  type="number"
                  step="0.1"
                  value={actualEnergyKwh}
                  onChange={(e) => setActualEnergyKwh(e.target.value)}
                  placeholder="72.4"
                  className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 font-mono text-[var(--cp-text)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cp-text-muted)]">Predicted Energy (kWh)</span>
                <input
                  type="number"
                  step="0.1"
                  value={predictedEnergyKwh}
                  onChange={(e) => setPredictedEnergyKwh(e.target.value)}
                  placeholder="75.2"
                  className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 font-mono text-[var(--cp-text)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cp-text-muted)]">Charging Cost (₹)</span>
                <input
                  type="number"
                  value={actualCostInr}
                  onChange={(e) => setActualCostInr(e.target.value)}
                  placeholder="1100"
                  className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 font-mono text-[var(--cp-text)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cp-text-muted)]">Charging Stops</span>
                <input
                  type="number"
                  value={chargingSessionCount}
                  onChange={(e) => setChargingSessionCount(e.target.value)}
                  className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 font-mono text-[var(--cp-text)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cp-text-muted)]">Charge Time (min)</span>
                <input
                  type="number"
                  value={totalChargeTimeMin}
                  onChange={(e) => setTotalChargeTimeMin(e.target.value)}
                  className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 font-mono text-[var(--cp-text)]"
                />
              </label>
            </div>

            {formError && <p className="mt-3 text-[11px] text-[var(--cp-err)]">{formError}</p>}

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setLogOpen(false)}
                className="flex-1 rounded-xl border border-[var(--cp-border)] py-2.5 text-xs font-semibold text-[var(--cp-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={logMutation.isPending}
                onClick={() => {
                  if (!originLabel.trim() || !destinationLabel.trim() || !actualDistanceKm || !actualEnergyKwh) {
                    setFormError('Fill origin, destination, distance, and actual energy.');
                    return;
                  }
                  logMutation.mutate();
                }}
                className="cp-btn-primary flex-1 rounded-xl py-2.5 text-xs font-semibold disabled:opacity-50"
              >
                {logMutation.isPending ? 'Saving...' : 'Save Record'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
