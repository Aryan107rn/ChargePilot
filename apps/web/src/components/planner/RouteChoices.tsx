import { ChevronRight } from 'lucide-react';
import type { AlternativeRoutePlanSummaryDTO, RouteAlternativeDTO } from '@chargepilot/shared';
import { formatDistance, formatDuration, type DistanceUnits } from '../../lib/units';
import { formatInr } from '../../lib/trip-cost';

interface Props {
  routes: RouteAlternativeDTO[];
  plans: AlternativeRoutePlanSummaryDTO[];
  selected: string;
  units: DistanceUnits;
  onSelect: (id: string) => void;
}

export function RouteChoices({ routes, plans, selected, units, onSelect }: Props) {
  return (
    <section aria-label="Compare routes" className="space-y-3">
      <div>
        <h2 className="text-lg font-bold tracking-tight">1. Choose your route</h2>
        <p className="mt-1 text-[13px] text-[var(--cp-text-muted)]">
          {plans.length > 1 ? `Compare ${plans.length} routes` : 'One route found'}. Select a road to choose your charging plan.
        </p>
        <p className="mt-1 text-xs text-[var(--cp-text-muted)]">Time estimates include charging.</p>
      </div>
      {plans.map((p, i) => {
        const active = p.routeId === selected;
        const route = routes.find((r) => r.id === p.routeId);
        return (
          <div key={p.routeId} className={`rounded-2xl border ${active
            ? 'border-[var(--cp-accent)] bg-[var(--cp-accent-soft)]'
            : 'border-[var(--cp-border)] bg-[var(--cp-panel)]/80'}`}>
            <button type="button" aria-label={`Choose route ${i + 1}: ${p.label}`} onClick={() => onSelect(p.routeId)}
              className="w-full rounded-2xl p-3 text-left text-[13px] tabular-nums">
              <span className="flex items-center justify-between gap-2 font-bold">
                <span className="flex items-center gap-2">
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs text-white ${active ? 'bg-emerald-600' : 'bg-slate-600'}`}>{i + 1}</span>
                  {p.label}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {p.feasible ? formatDuration(p.totalJourneyTimeMin) : 'Route gap'}
                  <ChevronRight size={16} className="text-[var(--cp-accent)]" />
                </span>
              </span>
              <span className="mt-2 block text-[12px] text-[var(--cp-text-muted)]">
                {formatDistance(p.distanceKm, units)}
                {p.feasible && <> · {p.stopsCount ? `${p.stopsCount} charging stop${p.stopsCount === 1 ? '' : 's'}` : 'No charging needed'}
                  {p.totalChargingCostInr != null && <> · <strong>{formatInr(p.totalChargingCostInr)}</strong></>}
                </>}
              </span>
              <span className="mt-1 block text-[12px] text-[var(--cp-text-muted)]">
                {p.feasible
                  ? <>Arrive at {Math.round(p.predictedArrivalSocPct)}%{active && ' · Shown in blue'}</>
                  : 'No plan meets the battery reserve.'}
              </span>
              {route && route.provider !== 'OSRM_OSM' && (
                <span className="mt-1 block text-xs font-semibold text-[var(--cp-warn)]">
                  {route.provider === 'CORRIDOR_FIXTURE' ? 'Sample corridor' : 'Road routing unavailable · distance estimate only'}
                </span>
              )}
            </button>
            {!!p.stops?.length && (
              <details className="mx-3 border-t border-[var(--cp-border)] text-[12px]">
                <summary className="py-2 font-semibold text-[var(--cp-accent)]">
                  Charging stations · {formatDuration(p.totalChargeTimeMin ?? 0)}
                </summary>
                <ol className="space-y-2 pb-3">
                  {p.stops.map((st, index) => (
                    <li key={st.stationId}>
                      <div className="flex justify-between gap-2 font-bold">
                        <span>{index + 1}. {st.stationName}</span>
                        {st.estimatedCostInr != null && <span>{formatInr(st.estimatedCostInr)}</span>}
                      </div>
                      <div className="text-[var(--cp-text-muted)]">
                        {st.city} · {st.connectorCode} · {st.effectivePowerKw} kW
                        <br />{Math.round(st.predictedArrivalSocPct)}% → {Math.round(st.targetDepartureSocPct)}% · {formatDuration(st.chargeDurationMin)}
                        {st.pricing && ` · ${formatInr(st.pricing.rateInrPerKwh)}/kWh${st.pricing.usedFallbackRate ? ' (assumed)' : ''}`}
                        {st.isSimulated && ' · Simulated station'}
                      </div>
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        );
      })}
    </section>
  );
}
