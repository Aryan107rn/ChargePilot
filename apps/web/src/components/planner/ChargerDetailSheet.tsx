import { useState } from 'react';
import {
  Ban,
  Bookmark,
  Check,
  Copy,
  CornerUpLeft,
  Flag,
  Plus,
  Share2,
  Star,
  X,
  Zap,
} from 'lucide-react';
import type { PlannedStopDTO } from '@chargepilot/shared';
import { useJourneyStore, type MapCorridorStation } from '../../lib/journey-store';
import { formatInr, formatSession } from '../../lib/trip-cost';
import { formatDuration } from '../../lib/units';

interface ChargerDetailSheetProps {
  station: MapCorridorStation | null;
  plannedStop?: PlannedStopDTO | null;
  inPlan: boolean;
  onClose: () => void;
  onAddOrRemoveFromPlan: (stationId: string) => void;
  onAvoidStation: (stationId: string) => void;
  onMissStop?: (stop: PlannedStopDTO) => void;
}

export function ChargerDetailSheet({
  station,
  plannedStop = null,
  inPlan,
  onClose,
  onAddOrRemoveFromPlan,
  onAvoidStation,
  onMissStop,
}: ChargerDetailSheetProps) {
  const {
    preferredNetworks,
    avoidedNetworks,
    bookmarkedStationIds,
    togglePreferredNetwork,
    toggleAvoidedNetwork,
    toggleBookmarkStation,
  } = useJourneyStore();

  const [copied, setCopied] = useState<'addr' | 'share' | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportText, setReportText] = useState('');
  const [reportSent, setReportSent] = useState(false);

  if (!station) return null;

  const isBookmarked = bookmarkedStationIds.includes(station.id);
  const isPreferredNet = preferredNetworks.some((n) =>
    station.operatorName.toLowerCase().includes(n.toLowerCase()),
  );
  const isAvoidedNet = avoidedNetworks.some((n) =>
    station.operatorName.toLowerCase().includes(n.toLowerCase()),
  );
  const operatorKey = station.operatorName.split(' ')[0] || station.operatorName;

  function copyText(text: string, kind: 'addr' | 'share') {
    void navigator.clipboard?.writeText(text);
    setCopied(kind);
    window.setTimeout(() => setCopied(null), 1600);
  }

  return (
    <aside className="cp-panel absolute bottom-3 right-16 top-3 z-40 flex w-[min(350px,calc(100%-5rem))] flex-col overflow-hidden rounded-3xl">
      <div className="flex items-start justify-between gap-2 border-b border-[var(--cp-border)] p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-500">
            <Zap className="h-3.5 w-3.5" />
            {station.operatorName}
          </div>
          <h2 className="mt-1 text-sm font-bold leading-snug text-[var(--cp-text)]">
            {station.name}
          </h2>
          <p className="mt-0.5 text-[11px] text-[var(--cp-text-muted)]">{station.city}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close charger details"
          className="rounded-full p-1.5 text-[var(--cp-text-muted)] hover:bg-[var(--cp-panel-subtle)] hover:text-[var(--cp-text)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="cp-scroll flex-1 space-y-3.5 overflow-y-auto p-4 text-xs">
        {/* Planned Stop Charge Summary & Missed-Stop Recovery Action */}
        {plannedStop && (
          <div className="rounded-2xl bg-[var(--cp-canvas)] p-3.5">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--cp-text-subtle)]">
              <span>Stop {plannedStop.stopOrder} in your route</span>
              <span className="font-mono">{plannedStop.distanceFromOriginKm} km</span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-mono text-base font-bold text-[var(--cp-text)]">
                {Math.round(plannedStop.predictedArrivalSocPct)}% →{' '}
                <span className="text-emerald-500">
                  {Math.round(plannedStop.targetDepartureSocPct)}%
                </span>
              </span>
              <span className="font-mono text-[11px] text-[var(--cp-text-muted)]">
                {formatDuration(plannedStop.chargeDurationMin)} (+{plannedStop.overheadMin}m)
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--cp-panel)]">
              <div
                className="h-full rounded-full bg-emerald-500/40"
                style={{ width: `${Math.min(100, plannedStop.targetDepartureSocPct)}%` }}
              >
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{
                    width: `${(plannedStop.predictedArrivalSocPct / Math.max(1, plannedStop.targetDepartureSocPct)) * 100}%`,
                  }}
                />
              </div>
            </div>
            <div className="mt-2 flex justify-between text-[11px] text-[var(--cp-text-muted)]">
              <span>Est. {formatInr(plannedStop.estimatedCostInr)}</span>
              <span>Conservative arr: {plannedStop.conservativeArrivalSocPct}%</span>
            </div>

            <p className="mt-1 text-xs text-[var(--cp-text-muted)]">{formatSession(plannedStop)}</p>
            {onMissStop && (
              <button
                type="button"
                onClick={() => {
                  onMissStop(plannedStop);
                  onClose();
                }}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-[11px] font-bold text-[#111110] transition hover:bg-amber-400"
              >
                <CornerUpLeft className="h-3.5 w-3.5" />
                I missed this stop — update route
              </button>
            )}

            {plannedStop.backupStation && (
              <div className="mt-2.5 rounded-xl bg-[var(--cp-panel)] px-2.5 py-2 text-[10px]">
                <span className="font-semibold text-[var(--cp-info)]">Backup charger: </span>
                <span className="text-[var(--cp-text)]">{plannedStop.backupStation.stationName}</span>
                <span className="text-[var(--cp-text-subtle)]">
                  {' '}
                  · {plannedStop.backupStation.distanceFromOriginKm} km
                </span>
              </div>
            )}
          </div>
        )}

        {/* Primary action buttons */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => onAddOrRemoveFromPlan(station.id)}
            className={`inline-flex flex-col items-center gap-1 rounded-xl border py-2 text-[10px] font-semibold transition ${
              inPlan
                ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-500 dark:text-emerald-300'
                : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text)]'
            }`}
          >
            {inPlan ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {inPlan ? 'In Plan' : 'Add Stop'}
          </button>
          <button
            type="button"
            onClick={() => toggleBookmarkStation(station.id)}
            className={`inline-flex flex-col items-center gap-1 rounded-xl border py-2 text-[10px] font-semibold transition ${
              isBookmarked
                ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            {isBookmarked ? 'Saved' : 'Save'}
          </button>
          <button
            type="button"
            onClick={() =>
              copyText(
                `${station.name} (${station.operatorName}) — ${station.lat.toFixed(5)}, ${station.lng.toFixed(5)}`,
                'share',
              )
            }
            className="inline-flex flex-col items-center gap-1 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] py-2 text-[10px] font-semibold text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
          >
            {copied === 'share' ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Share2 className="h-3.5 w-3.5" />
            )}
            {copied === 'share' ? 'Copied' : 'Share'}
          </button>
        </div>

        {/* Status honesty card */}
        <div className="rounded-2xl bg-[var(--cp-canvas)] p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[var(--cp-text)]">Live status</span>
            <span className="rounded-full bg-[var(--cp-panel)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--cp-text-muted)]">
              {station.currentStatus}
            </span>
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--cp-text-subtle)]">
            {station.isSimulated
              ? 'User-added or corridor reference station.'
              : 'Static/community listing. Live plug occupancy requires a CPO OCPI feed — verify before exiting.'}
          </p>
        </div>

        {/* Plugs & specs */}
        <div className="space-y-2 rounded-2xl bg-[var(--cp-canvas)] p-3">
          <div className="text-[11px] font-semibold text-[var(--cp-text)]">Plugs & Power</div>
          <div className="flex flex-wrap gap-1.5">
            {(station.connectorCodes.length ? station.connectorCodes : ['CCS2']).map((code) => (
              <span
                key={code}
                className="rounded-lg bg-[var(--cp-panel)] px-2.5 py-1 font-mono text-[10px] font-semibold text-[var(--cp-text)]"
              >
                {code} · {station.maxPowerKw ? `${station.maxPowerKw} kW` : 'Power N/A'}
              </span>
            ))}
          </div>
          <div className="pt-0.5 text-[11px] text-[var(--cp-text-muted)]">
            Tariff:{' '}
            <strong className="font-mono text-[var(--cp-text)]">
              {plannedStop?.pricing
                ? `${formatInr(plannedStop.pricing.rateInrPerKwh)}/kWh${plannedStop.pricing.usedFallbackRate ? ' (assumed)' : ''}`
                : station.pricePerKwhInr != null ? `${formatInr(station.pricePerKwhInr)}/kWh` : 'Unknown'}
            </strong>
          </div>
        </div>

        {/* Coordinates copy */}
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--cp-canvas)] px-3 py-2.5">
          <div>
            <div className="text-[10px] text-[var(--cp-text-subtle)]">Coordinates</div>
            <div className="font-mono text-[11px] text-[var(--cp-text)]">
              {station.lat.toFixed(5)}, {station.lng.toFixed(5)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => copyText(`${station.lat.toFixed(5)}, ${station.lng.toFixed(5)}`, 'addr')}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--cp-panel)] px-2.5 py-1 text-[10px] font-medium text-[var(--cp-text)]"
          >
            {copied === 'addr' ? (
              <Check className="h-3 w-3 text-emerald-500" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            {copied === 'addr' ? 'Copied' : 'Copy'}
          </button>
        </div>

        {/* Network preference */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => togglePreferredNetwork(operatorKey)}
            className={`inline-flex items-center justify-center gap-1 rounded-xl border py-2 text-[11px] font-medium transition ${
              isPreferredNet
                ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-500 dark:text-emerald-300'
                : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
            }`}
          >
            <Star className="h-3.5 w-3.5" /> Prefer
          </button>
          <button
            type="button"
            onClick={() => toggleAvoidedNetwork(operatorKey)}
            className={`inline-flex items-center justify-center gap-1 rounded-xl border py-2 text-[11px] font-medium transition ${
              isAvoidedNet
                ? 'border-rose-500/40 bg-rose-500/12 text-rose-500 dark:text-rose-300'
                : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
            }`}
          >
            <Ban className="h-3.5 w-3.5" /> Avoid {operatorKey}
          </button>
        </div>

        {/* Exclude & Report */}
        <div className="space-y-2 border-t border-[var(--cp-border)] pt-3">
          <button
            type="button"
            onClick={() => {
              onAvoidStation(station.id);
              onClose();
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-500/12 py-2 text-[11px] font-semibold text-[var(--cp-err)] hover:bg-rose-500/20"
          >
            <Ban className="h-3.5 w-3.5" /> Avoid this charger in trip
          </button>

          <button
            type="button"
            onClick={() => {
              setReportOpen((v) => !v);
              setReportSent(false);
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--cp-border)] py-2 text-[11px] font-medium text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
          >
            <Flag className="h-3.5 w-3.5" /> Report issue
          </button>

          {reportOpen && !reportSent && (
            <div className="space-y-2 rounded-xl bg-[var(--cp-canvas)] p-2.5">
              <textarea
                rows={2}
                value={reportText}
                onChange={(e) => setReportText(e.target.value)}
                placeholder="Plug down, wrong location, price update..."
                className="w-full rounded-lg border border-[var(--cp-border)] bg-[var(--cp-panel)] px-2 py-1.5 text-[11px] text-[var(--cp-text)] outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (!reportText.trim()) return;
                  try {
                    const key = 'chargepilot-station-reports';
                    const existing = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown[];
                    existing.push({
                      stationId: station.id,
                      stationName: station.name,
                      note: reportText.trim(),
                      reportedAt: new Date().toISOString(),
                    });
                    localStorage.setItem(key, JSON.stringify(existing));
                  } catch {
                    // ignore
                  }
                  setReportSent(true);
                  setReportText('');
                }}
                className="cp-btn-primary w-full rounded-lg py-1.5 text-[11px] font-semibold"
              >
                Save report
              </button>
            </div>
          )}
          {reportSent && (
            <p className="text-center text-[10px] text-emerald-500">Report saved locally.</p>
          )}
        </div>
      </div>
    </aside>
  );
}
