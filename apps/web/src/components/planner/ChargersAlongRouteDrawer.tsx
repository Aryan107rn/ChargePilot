import { useMemo, useState } from 'react';
import { Check, Plus, Search, X, Zap } from 'lucide-react';
import type { MapCorridorStation } from '../../lib/journey-store';

interface ChargersAlongRouteDrawerProps {
  open: boolean;
  stations: MapCorridorStation[];
  plannedStationIds: Set<string>;
  forcedStationIds: Set<string>;
  onClose: () => void;
  onSelectStation: (station: MapCorridorStation) => void;
  onToggleAddToPlan: (stationId: string) => void;
}

export function ChargersAlongRouteDrawer({
  open,
  stations,
  plannedStationIds,
  forcedStationIds,
  onClose,
  onSelectStation,
  onToggleAddToPlan,
}: ChargersAlongRouteDrawerProps) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'POWER' | 'NAME'>('POWER');
  const [minKw, setMinKw] = useState(0);
  const [plugFilter, setPlugFilter] = useState<string>('ALL');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = stations.filter((s) => {
      if (minKw > 0 && (s.maxPowerKw ?? 0) < minKw) return false;
      if (plugFilter !== 'ALL' && !s.connectorCodes.includes(plugFilter)) return false;
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !s.operatorName.toLowerCase().includes(q) &&
        !s.city.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    if (sortBy === 'POWER') {
      list.sort((a, b) => (b.maxPowerKw ?? 0) - (a.maxPowerKw ?? 0));
    } else {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }, [stations, query, sortBy, minKw, plugFilter]);

  if (!open) return null;

  return (
    <aside className="cp-panel absolute bottom-3 left-3 top-3 z-40 flex w-[min(390px,calc(100%-1.5rem))] flex-col overflow-hidden rounded-2xl">
      <div className="border-b border-[var(--cp-border)] p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Zap className="h-4 w-4 text-[var(--cp-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--cp-text)]">
              Chargers Along Route ({filtered.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chargers list"
            className="rounded-lg p-1 text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--cp-text-subtle)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search station, network, or city..."
            className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] py-2 pl-8 pr-3 text-xs text-[var(--cp-text)] outline-none focus:border-[var(--cp-accent)]"
          />
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px]">
          <button
            type="button"
            onClick={() => setSortBy((s) => (s === 'POWER' ? 'NAME' : 'POWER'))}
            className="rounded-full border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-1 font-medium text-[var(--cp-text)]"
          >
            Sort: {sortBy === 'POWER' ? 'Power kW' : 'A–Z'}
          </button>
          {[0, 30, 60, 120].map((kw) => (
            <button
              key={kw}
              type="button"
              onClick={() => setMinKw(kw)}
              className={`rounded-full border px-2.5 py-1 font-medium transition ${
                minKw === kw
                  ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                  : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
              }`}
            >
              {kw === 0 ? 'All kW' : `${kw}+ kW`}
            </button>
          ))}
          {['ALL', 'CCS2', 'TYPE2_AC'].map((plug) => (
            <button
              key={plug}
              type="button"
              onClick={() => setPlugFilter(plug)}
              className={`rounded-full border px-2.5 py-1 font-medium transition ${
                plugFilter === plug
                  ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                  : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
              }`}
            >
              {plug === 'ALL' ? 'All plugs' : plug === 'TYPE2_AC' ? 'Type 2' : plug}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3 text-xs">
        {filtered.length === 0 ? (
          <p className="py-10 text-center text-[var(--cp-text-muted)]">
            No stations match these filters.
          </p>
        ) : (
          filtered.map((s) => {
            const inPlan = plannedStationIds.has(s.id) || forcedStationIds.has(s.id);
            return (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)]/75 p-2.5 transition hover:border-[var(--cp-accent-border)]"
              >
                <button
                  type="button"
                  onClick={() => onSelectStation(s)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-semibold text-[var(--cp-text)]">{s.name}</span>
                    {inPlan && (
                      <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-500 dark:text-emerald-300">
                        In plan
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-[var(--cp-text-muted)]">
                    {s.operatorName} · {s.city}
                  </div>
                  <div className="mt-1 flex items-center gap-2 font-mono text-[10px]">
                    <span className="text-[var(--cp-accent)]">
                      {s.maxPowerKw ? `${s.maxPowerKw} kW` : 'Power N/A'}
                    </span>
                    <span className="text-[var(--cp-text-subtle)]">
                      {s.connectorCodes.join(', ') || 'CCS2'}
                    </span>
                    <span className="text-[var(--cp-text-subtle)]">· {s.currentStatus}</span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleAddToPlan(s.id)}
                  aria-label={inPlan ? `Remove ${s.name} from plan` : `Add ${s.name} to plan`}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition ${
                    inPlan
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-500'
                      : 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                  }`}
                >
                  {inPlan ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
