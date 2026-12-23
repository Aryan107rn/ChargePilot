import { SlidersHorizontal, X } from 'lucide-react';
import type { StopPreference } from '@chargepilot/shared';
import { useJourneyStore } from '../../lib/journey-store';
import { INDIA_CPO_NETWORKS } from '../../lib/units';

interface PlanOptionsModalProps {
  open: boolean;
  onClose: () => void;
  onApplyAndReplan: () => void;
}

const STOP_OPTIONS: Array<{ value: StopPreference; label: string; desc: string }> = [
  { value: 'OPTIMAL', label: 'Optimal', desc: 'Fastest total time' },
  { value: 'FEWER', label: 'Fewer', desc: 'Longer, fewer stops' },
  { value: 'FEWEST', label: 'Fewest', desc: 'Minimize stops' },
];

export function PlanOptionsModal({ open, onClose, onApplyAndReplan }: PlanOptionsModalProps) {
  const {
    stopPreference,
    destinationMinSocPct,
    enrouteMinSocPct,
    maxChargeLimitPct,
    minPowerKw,
    avoidTolls,
    avoidHighways,
    avoidFerries,
    preferredNetworks,
    avoidedNetworks,
    setSetting,
    togglePreferredNetwork,
    toggleAvoidedNetwork,
  } = useJourneyStore();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Plan Options"
    >
      <div className="cp-panel flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-[var(--cp-border)] px-5 py-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[var(--cp-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--cp-text)]">Plan Options</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close plan options"
            className="rounded-lg p-1 text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
          {/* Charge stop strategy */}
          <div>
            <div className="mb-2 font-semibold text-[var(--cp-text)]">Charge stops</div>
            <div className="grid grid-cols-3 gap-2">
              {STOP_OPTIONS.map((opt) => {
                const active = stopPreference === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setSetting('stopPreference', opt.value)}
                    className={`rounded-xl border px-2 py-2.5 text-center transition ${
                      active
                        ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                        : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]'
                    }`}
                  >
                    <div className="font-semibold">{opt.label}</div>
                    <div className="mt-0.5 text-[9px] opacity-80">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Battery arrival & charge limit sliders */}
          <div className="space-y-3">
            <div>
              <div className="mb-1 flex justify-between">
                <span className="font-medium text-[var(--cp-text)]">Charger arrival reserve</span>
                <span className="font-mono font-semibold text-[var(--cp-accent)]">
                  {enrouteMinSocPct}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={35}
                value={enrouteMinSocPct}
                onChange={(e) => setSetting('enrouteMinSocPct', Number(e.target.value))}
                className="w-full accent-[var(--cp-accent)]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between">
                <span className="font-medium text-[var(--cp-text)]">Destination arrival SoC</span>
                <span className="font-mono font-semibold text-[var(--cp-accent)]">
                  {destinationMinSocPct}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={60}
                value={destinationMinSocPct}
                onChange={(e) => setSetting('destinationMinSocPct', Number(e.target.value))}
                className="w-full accent-[var(--cp-accent)]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between">
                <span className="font-medium text-[var(--cp-text)]">Max charge limit at stops</span>
                <span className="font-mono font-semibold text-[var(--cp-accent)]">
                  {maxChargeLimitPct}%
                </span>
              </div>
              <input
                type="range"
                min={60}
                max={100}
                step={5}
                value={maxChargeLimitPct}
                onChange={(e) => setSetting('maxChargeLimitPct', Number(e.target.value))}
                className="w-full accent-[var(--cp-accent)]"
              />
            </div>
          </div>

          {/* Minimum charger speed */}
          <div>
            <div className="mb-2 font-semibold text-[var(--cp-text)]">Minimum charger speed</div>
            <div className="flex flex-wrap gap-1.5">
              {[0, 22, 30, 50, 60, 120].map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => setSetting('minPowerKw', kw)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                    minPowerKw === kw
                      ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                      : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                  }`}
                >
                  {kw === 0 ? 'Any speed' : `${kw}+ kW`}
                </button>
              ))}
            </div>
          </div>

          {/* Avoid on route */}
          <div>
            <div className="mb-2 font-semibold text-[var(--cp-text)]">Avoid on route</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSetting('avoidTolls', !avoidTolls)}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                  avoidTolls
                    ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                    : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                }`}
              >
                Tolls
              </button>
              <button
                type="button"
                onClick={() => setSetting('avoidHighways', !avoidHighways)}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                  avoidHighways
                    ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                    : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                }`}
              >
                Highways
              </button>
              <button
                type="button"
                onClick={() => setSetting('avoidFerries', !avoidFerries)}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                  avoidFerries
                    ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                    : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                }`}
              >
                Ferries
              </button>
            </div>
            {(avoidTolls || avoidHighways || avoidFerries) && (
              <p className="mt-1.5 text-[10px] text-[var(--cp-text-subtle)]">
                Preference saved. Open OSRM routing flags toll/highway avoidance as advisory —
                review route lines on map before departing.
              </p>
            )}
          </div>

          {/* Charging networks */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="font-semibold text-[var(--cp-text)]">Charging networks</span>
              <span className="text-[10px] text-[var(--cp-text-subtle)]">
                Tap: Neutral → Prefer → Avoid
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {INDIA_CPO_NETWORKS.map((net) => {
                const isPref = preferredNetworks.includes(net);
                const isAvoid = avoidedNetworks.includes(net);
                return (
                  <button
                    key={net}
                    type="button"
                    onClick={() => {
                      if (!isPref && !isAvoid) togglePreferredNetwork(net);
                      else if (isPref) toggleAvoidedNetwork(net);
                      else toggleAvoidedNetwork(net);
                    }}
                    className={`rounded-full border px-2.5 py-1 text-[10px] font-medium transition ${
                      isPref
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-500 dark:text-emerald-300'
                        : isAvoid
                          ? 'border-rose-500/50 bg-rose-500/15 text-rose-500 line-through dark:text-rose-300'
                          : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                    }`}
                  >
                    {isPref ? '★ ' : isAvoid ? '✕ ' : ''}
                    {net}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex gap-2 border-t border-[var(--cp-border)] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-[var(--cp-border)] py-2.5 text-xs font-semibold text-[var(--cp-text)] hover:bg-[var(--cp-panel-subtle)]"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onApplyAndReplan();
              onClose();
            }}
            className="cp-btn-primary flex-1 rounded-xl py-2.5 text-xs font-semibold"
          >
            Apply & Replan
          </button>
        </div>
      </div>
    </div>
  );
}
