import type { OptimizationMode } from '@chargepilot/shared';
import type { PlanResponseCache } from '../../lib/journey-store';
import { formatInr } from '../../lib/trip-cost';
import { formatDuration } from '../../lib/units';

const options = [
  ['FASTEST', 'fastest', 'Fastest'],
  ['BALANCED', 'balanced', 'Balanced'],
  ['CHEAPEST', 'cheapest', 'Cheapest'],
] as const;

interface Props {
  road: string;
  strategies: PlanResponseCache['strategies'];
  mode: OptimizationMode;
  onChangeRoad?: () => void;
  onSelect: (mode: OptimizationMode) => void;
}

export function TravelStrategy({ road, strategies, mode, onChangeRoad, onSelect }: Props) {
  return (
    <section aria-label="Charging plan">
      <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--cp-accent-soft)] px-3 py-2">
        <span className="text-[13px] font-bold text-[var(--cp-text)]">{road}</span>
        {onChangeRoad && (
          <button type="button" onClick={onChangeRoad} className="cp-action shrink-0">Change route</button>
        )}
      </div>
      <h2 className="mt-3 text-lg font-bold tracking-tight">{onChangeRoad && '2. '}How would you like to travel?</h2>
      <p className="mt-1 text-xs text-[var(--cp-text-muted)]">Compare total travel time and charging cost on this route.</p>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {options.map(([value, key, label]) => {
          const plan = strategies[key];
          return (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => onSelect(value)}
              className={`rounded-xl border px-1 py-2 text-[12px] font-bold transition ${mode === value
                ? 'border-[var(--cp-text)] bg-[var(--cp-text)] text-[var(--cp-canvas)]'
                : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]'
              }`}
            >
              {label}
              <span className="block text-[11px] font-medium tabular-nums">
                {plan.feasible ? formatDuration(plan.totalJourneyTimeMin) : 'Route gap'}
              </span>
              {plan.feasible && <span className="block tabular-nums">{formatInr(plan.totalChargingCostInr)}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
