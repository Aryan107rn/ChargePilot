import { ChevronDown, ReceiptIndianRupee } from 'lucide-react';
import type { OptimizedPlanDTO } from '@chargepilot/shared';
import { formatInr, formatSession } from '../../lib/trip-cost';

export function TripCost({ plan }: { plan: OptimizedPlanDTO }) {
  if (!plan.feasible) return null;
  const { stops, totalChargingCostInr: charging, estimatedTollInr: toll } = plan;
  const assumed = stops.filter((s) => s.pricing?.usedFallbackRate).length;
  const energy = stops.reduce((sum, stop) => sum + stop.energyToChargeKwh, 0);
  const rateNote = assumed ? `${assumed} assumed rate${assumed > 1 ? 's' : ''}` : 'View costs';
  let runningPaise = 0;

  return (
    <details className="cp-receipt group mt-3 rounded-2xl border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-text)] tabular-nums">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 p-3">
        <ReceiptIndianRupee className="h-5 w-5 shrink-0 text-[var(--cp-accent)]" />
        <span className="flex-1 text-[13px] font-bold">
          Estimated charging
          <span className="block text-[11px] font-medium text-[var(--cp-text-muted)]">
            {stops.length ? `${energy.toFixed(2)} kWh added · ${rateNote}` : 'No charging stops needed'}
          </span>
        </span>
        <strong className="text-base tracking-tight">{formatInr(charging)}</strong>
        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-3 pb-3 text-[12px]">
        <ol>
          {stops.map((stop) => {
            runningPaise += Math.round(stop.estimatedCostInr * 100);
            return (
              <li key={stop.stopOrder} className="border-t border-[var(--cp-border)] py-2.5">
                <div className="flex justify-between gap-2 font-bold">
                  <span className="min-w-0 break-words">{stop.stopOrder}. {stop.stationName}</span>
                  <span>{formatInr(stop.estimatedCostInr)}</span>
                </div>
                <div className="mt-1 text-[var(--cp-text-muted)]">{formatSession(stop)}</div>
                <div className="mt-0.5 flex justify-between gap-2 text-[11px] text-[var(--cp-text-muted)]">
                  <span>{stop.isSimulated ? 'Simulated station' : stop.operatorName}</span>
                  <span className="shrink-0">So far {formatInr(runningPaise / 100)}</span>
                </div>
              </li>
            );
          })}
        </ol>
        <div className="space-y-1 border-t border-[var(--cp-border)] pt-2">
          <div className="flex justify-between"><span>Charging stops</span><span>{formatInr(charging)}</span></div>
          <div className="flex justify-between"><span>Estimated tolls</span><span>{toll == null ? 'Unknown · excluded' : formatInr(toll)}</span></div>
          {toll != null && <div className="flex justify-between font-bold"><span>Charging + tolls</span><span>{formatInr(charging + toll)}</span></div>}
        </div>
        <p className="mt-2 text-[11px] text-[var(--cp-text-muted)]">
          Excludes energy already in the battery and unlisted fees. Check rates with each operator.
        </p>
      </div>
    </details>
  );
}
