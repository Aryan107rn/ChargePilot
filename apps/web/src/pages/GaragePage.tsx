import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BatteryCharging, CarFront, Gauge, Trash2 } from 'lucide-react';
import type { UserVehicleDTO } from '@chargepilot/shared';
import { apiFetch } from '../lib/api';
import { useJourneyStore } from '../lib/journey-store';
import { useAuthStore } from '../lib/auth-store';
import { CoveredCar } from '../components/CoveredCar';

export function GaragePage() {
  const saveError = useLocation().state?.saveError;
  const user = useAuthStore((s) => s.user);
  const qc = useQueryClient();
  const [socDraft, setSocDraft] = useState<Record<string, number>>({});

  const garageQuery = useQuery({
    queryKey: ['garage'],
    queryFn: () => apiFetch<{ vehicles: UserVehicleDTO[] }>('/garage'),
    enabled: Boolean(user),
  });

  const updateSocMutation = useMutation({
    mutationFn: ({ id, socPct }: { id: string; socPct: number }) =>
      apiFetch(`/garage/${id}/battery-readings`, {
        method: 'POST',
        body: JSON.stringify({ socPct }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['garage'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/garage/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['garage'] }),
  });

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <BatteryCharging className="mx-auto h-10 w-10 text-[var(--cp-accent)]" />
        <h1 className="mt-4 text-2xl font-bold text-[var(--cp-text)]">Your EV Garage</h1>
        <p className="mt-2 text-sm text-[var(--cp-text-muted)]">
          Sign in to save multiple EV variants, track manual battery SOC readings, and unlock
          your vehicle preferences across visits.
        </p>
        <Link
          to="/auth"
          className="mt-6 inline-flex rounded-xl cp-btn-primary px-6 py-2.5 text-sm font-bold hover:opacity-90"
        >
          Sign in or Register
        </Link>
      </div>
    );
  }

  const vehicles = garageQuery.data?.vehicles ?? [];
  if (garageQuery.isPending) return <p role="status" className="p-8 text-center">Loading your garage…</p>;
  if (garageQuery.isError) return <div className="p-8 text-center"><p role="alert">Couldn’t load your garage.</p><button className="cp-action" onClick={() => garageQuery.refetch()}>Retry</button></div>;

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6">
      {saveError && <p role="alert">Signed in, but your car could not be saved. Choose Add vehicle to try again.</p>}
      <div className="flex items-center justify-between border-b border-[var(--cp-border)] pb-5">
        <div>
          <h1 className="text-2xl font-bold text-[var(--cp-text)]">My Garage</h1>
          <p className="mt-1 text-sm text-[var(--cp-text-muted)]">
            Saved vehicles and manual battery readings for {user.fullName}.
          </p>
        </div>
        <Link
          to="/vehicles"
          className="rounded-lg cp-btn-primary px-4 py-2 text-xs font-bold hover:opacity-90"
        >
          + Add vehicle
        </Link>
      </div>

      {(updateSocMutation.error || deleteMutation.error) && <p role="alert" className="mt-4 text-sm text-[var(--cp-err)]">{(updateSocMutation.error ?? deleteMutation.error)?.message}</p>}
      {vehicles.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-[var(--cp-border)] bg-[var(--cp-panel)]/60 p-10 text-center text-sm text-[var(--cp-text-muted)]">
          <CoveredCar />
          <p className="mb-4">Choose your first car to save it to your garage.</p>
          <Link to="/vehicles" className="cp-btn-primary inline-flex rounded-full px-5 py-2 font-bold">Add vehicle</Link>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {vehicles.map((uv) => {
            const draft = socDraft[uv.id] ?? uv.currentSocPct ?? 80;
            return (
              <div
                key={uv.id}
                className="rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-5"
              >
                <div className="flex items-start justify-between">
                  <span className="mr-3 grid h-10 w-10 place-items-center rounded-xl bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]"><CarFront size={21} aria-hidden="true" /></span>
                  <div className="flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cp-accent)]">
                      {uv.variant.manufacturerName}
                    </p>
                    <h2 className="text-lg font-bold text-[var(--cp-text)]">
                      {uv.nickname || `${uv.variant.modelName}`}
                    </h2>
                    <p className="text-xs text-[var(--cp-text-muted)]">{uv.variant.variantName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(uv.id)}
                    aria-label={'Remove ' + uv.variant.modelName + ' from garage'}
                    className="rounded-lg p-1.5 text-[var(--cp-text-subtle)] hover:bg-rose-500/10 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-4 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--cp-text-muted)]">Manual Battery SOC</span>
                    <span className="font-mono font-bold tabular-nums text-[var(--cp-accent)]">
                      {draft}%
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={draft}
                      onChange={(e) =>
                        setSocDraft((prev) => ({ ...prev, [uv.id]: Number(e.target.value) }))
                      }
                      className="flex-1 accent-[var(--cp-accent)]"
                    />
                    <button
                      type="button"
                      disabled={updateSocMutation.isPending}
                      onClick={() => updateSocMutation.mutate({ id: uv.id, socPct: draft })}
                      className="rounded-lg border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--cp-accent)] hover:bg-[var(--cp-accent-soft)]"
                    >
                      Save
                    </button>
                  </div>
                </div>

                <Link to="/" className="cp-action mt-3" onClick={() => {
                  const state = useJourneyStore.getState();
                  state.setVehicle(uv.variantId, uv.variant.manufacturerName + ' ' + uv.variant.modelName + ' · ' + uv.variant.variantName);
                  if (uv.currentSocPct != null) state.setSetting('initialSocPct', uv.currentSocPct);
                }}>Plan a trip with this EV</Link>
                <div className="mt-4 flex items-center justify-between text-xs">
                  <span className="text-[var(--cp-text-muted)]">
                    Calibration factor:{' '}
                    <span className="font-mono text-[var(--cp-text)]">
                      {uv.calibratedWhPerKmFactor.toFixed(2)}×
                    </span>
                  </span>
                  <Link
                    to={`/range?variantId=${uv.variantId}`}
                    className="inline-flex items-center gap-1 font-semibold text-[var(--cp-accent)] hover:text-[var(--cp-accent-bright)]"
                  >
                    <Gauge className="h-3.5 w-3.5" />
                    Predict Range
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
