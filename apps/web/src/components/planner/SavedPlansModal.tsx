import { useState } from 'react';
import { Bookmark, Trash2, X } from 'lucide-react';
import { useJourneyStore, type SavedPlan } from '../../lib/journey-store';
import { formatDistance, formatDuration } from '../../lib/units';

interface SavedPlansModalProps {
  open: boolean;
  canSaveCurrent: boolean;
  defaultName: string;
  onClose: () => void;
  onLoadPlan: (plan: SavedPlan) => void;
}

export function SavedPlansModal({
  open,
  canSaveCurrent,
  defaultName,
  onClose,
  onLoadPlan,
}: SavedPlansModalProps) {
  const { savedPlans, saveCurrentPlan, deleteSavedPlan, units } = useJourneyStore();
  const [planName, setPlanName] = useState(defaultName);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Saved Plans"
    >
      <div className="cp-panel flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-[var(--cp-border)] px-5 py-4">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-[var(--cp-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--cp-text)]">Saved Plans</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close saved plans"
            className="rounded-lg p-1 text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {canSaveCurrent && (
            <div className="rounded-2xl border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)]/50 p-3">
              <div className="mb-1.5 font-semibold text-[var(--cp-text)]">Save current route</div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder={defaultName || 'Weekend trip'}
                  className="flex-1 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 text-xs text-[var(--cp-text)] outline-none focus:border-[var(--cp-accent)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    saveCurrentPlan(planName || defaultName);
                    setPlanName('');
                  }}
                  className="cp-btn-primary rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  Save
                </button>
              </div>
            </div>
          )}

          {savedPlans.length === 0 ? (
            <p className="py-8 text-center text-[var(--cp-text-muted)]">
              No saved plans yet. Plan any route and click Save to keep it here for quick reload.
            </p>
          ) : (
            <div className="space-y-2">
              {savedPlans.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-canvas)]/70 p-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onLoadPlan(p);
                      onClose();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-semibold text-[var(--cp-text)]">{p.name}</div>
                    <div className="mt-0.5 text-[10px] text-[var(--cp-text-muted)]">
                      {p.variantLabel} · {p.initialSocPct}% start
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-[var(--cp-accent)]">
                      {formatDistance(p.totalDistanceKm, units)} ·{' '}
                      {formatDuration(p.totalJourneyTimeMin)} · {p.stopsCount} stops
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteSavedPlan(p.id)}
                    aria-label={`Delete ${p.name}`}
                    className="rounded-lg p-2 text-[var(--cp-text-subtle)] hover:text-[var(--cp-err)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
