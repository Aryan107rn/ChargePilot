import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { SlidersHorizontal } from 'lucide-react';
import type { OptimizationMode, TripSimulationDiffDTO } from '@chargepilot/shared';
import { apiFetch } from '../lib/api';
import { useJourneyStore } from '../lib/journey-store';

export function SimulatorPage() {
  const {
    origin,
    destination,
    selectedVariantId,
    selectedVariantLabel,
    useLiveIndiaStations,
  } = useJourneyStore();

  const [initialSocPct, setInitialSocPct] = useState(70);
  const [cruisingSpeedKmh, setCruisingSpeedKmh] = useState(110);
  const [ambientTempC, setAmbientTempC] = useState(40);
  const [acOn, setAcOn] = useState(true);
  const [trafficFactor, setTrafficFactor] = useState(1.15);
  const [rainIntensity, setRainIntensity] = useState<'NONE' | 'LIGHT' | 'HEAVY'>('NONE');
  const [optimizationMode, setOptimizationMode] = useState<OptimizationMode>('BALANCED');

  const simMutation = useMutation({
    mutationFn: () =>
      apiFetch<TripSimulationDiffDTO>('/trips/simulate', {
        method: 'POST',
        body: JSON.stringify({
          origin,
          destination,
          variantId: selectedVariantId,
          initialSocPct,
          cruisingSpeedKmh,
          ambientTempC,
          acOn,
          trafficFactor,
          rainIntensity,
          optimizationMode,
          useLiveIndiaStations,
        }),
      }),
  });

  if (!origin || !destination || !selectedVariantId) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <SlidersHorizontal className="mx-auto h-10 w-10 text-[var(--cp-accent)]" />
        <h1 className="mt-4 text-2xl font-semibold text-[var(--cp-text)]">What-If Simulator</h1>
        <p className="mt-2 text-sm text-[var(--cp-text-muted)]">
          Pick any origin, destination, and EV in <strong>Plan Trip</strong> first, then test how
          speed, weather, AC, and battery affect that exact journey.
        </p>
        <Link
          to="/planner"
          className="cp-btn-primary mt-6 inline-flex rounded-xl px-6 py-2.5 text-sm font-semibold"
        >
          Go to Plan Trip
        </Link>
      </div>
    );
  }

  const data = simMutation.data;

  return (
    <div className="mx-auto max-w-[1320px] px-4 py-6 sm:px-6">
      <div className="border-b border-[var(--cp-border)] pb-4">
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-[var(--cp-text)]">
          <SlidersHorizontal className="h-6 w-6 text-[var(--cp-accent)]" />
          What-If Simulator: {origin.label} → {destination.label}
        </h1>
        <p className="mt-1 text-xs text-[var(--cp-text-muted)]">
          {selectedVariantLabel} · All values below are simulated estimates.
        </p>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[360px_1fr]">
        <div className="cp-panel space-y-4 rounded-2xl p-5 text-xs">
          <SimSlider label="Starting battery" value={initialSocPct} unit="%" min={20} max={100} onChange={setInitialSocPct} />
          <SimSlider label="Highway speed" value={cruisingSpeedKmh} unit="km/h" min={55} max={125} onChange={setCruisingSpeedKmh} />
          <SimSlider label="Temperature" value={ambientTempC} unit="°C" min={5} max={46} onChange={setAmbientTempC} />

          <div className="grid grid-cols-2 gap-2">
            <select
              value={rainIntensity}
              onChange={(e) => setRainIntensity(e.target.value as 'NONE' | 'LIGHT' | 'HEAVY')}
              className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2 py-1.5 text-[var(--cp-text)]"
            >
              <option value="NONE">Dry road</option>
              <option value="LIGHT">Light rain</option>
              <option value="HEAVY">Heavy rain</option>
            </select>
            <select
              value={optimizationMode}
              onChange={(e) => setOptimizationMode(e.target.value as OptimizationMode)}
              className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2 py-1.5 text-[var(--cp-text)]"
            >
              <option value="FASTEST">Fastest</option>
              <option value="BALANCED">Balanced</option>
              <option value="CHEAPEST">Cheapest</option>
            </select>
          </div>

          <div className="space-y-2 text-[var(--cp-text-muted)]">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={acOn} onChange={(e) => setAcOn(e.target.checked)} className="accent-[var(--cp-accent)]" />
              Keep AC running
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={trafficFactor > 1.1}
                onChange={(e) => setTrafficFactor(e.target.checked ? 1.18 : 1.05)}
                className="accent-[var(--cp-accent)]"
              />
              Heavy traffic (+18%)
            </label>
          </div>

          <button
            type="button"
            disabled={simMutation.isPending}
            onClick={() => simMutation.mutate()}
            className="cp-btn-primary w-full rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            {simMutation.isPending ? 'Simulating...' : 'Compare Against Baseline'}
          </button>
        </div>

        <div className="space-y-4">
          {!data ? (
            <div className="cp-panel flex min-h-[260px] items-center justify-center rounded-2xl border-dashed p-8 text-xs text-[var(--cp-text-muted)]">
              Adjust conditions and click Compare Against Baseline.
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <DeltaCard label="Time change" value={`${data.deltas.journeyTimeMin > 0 ? '+' : ''}${data.deltas.journeyTimeMin} min`} negative={data.deltas.journeyTimeMin > 0} />
                <DeltaCard label="Cost change" value={`${data.deltas.chargingCostInr > 0 ? '+' : ''}₹${data.deltas.chargingCostInr.toFixed(0)}`} negative={data.deltas.chargingCostInr > 0} />
                <DeltaCard label="Energy change" value={`${data.deltas.energyKwh > 0 ? '+' : ''}${data.deltas.energyKwh} kWh`} negative={data.deltas.energyKwh > 0} />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <PlanSummaryCard title="Baseline (90%, 85 km/h, 30°C)" plan={data.baseline} />
                <PlanSummaryCard title="Simulated scenario" plan={data.scenario} highlight />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function SimSlider({ label, value, unit, min, max, onChange }: { label: string; value: number; unit: string; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="mb-1 flex justify-between">
        <span className="text-[var(--cp-text-muted)]">{label}</span>
        <span className="font-mono font-semibold text-[var(--cp-accent)]">{value} {unit}</span>
      </div>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--cp-accent)]" />
    </div>
  );
}

function DeltaCard({ label, value, negative }: { label: string; value: string; negative: boolean }) {
  return (
    <div className="cp-panel rounded-2xl p-4">
      <p className="text-[11px] text-[var(--cp-text-muted)]">{label}</p>
      <p className="mt-1 font-mono text-2xl font-bold" style={{ color: negative ? 'var(--cp-err)' : 'var(--cp-ok)' }}>
        {value}
      </p>
    </div>
  );
}

function PlanSummaryCard({ title, plan, highlight = false }: { title: string; plan: TripSimulationDiffDTO['baseline']; highlight?: boolean }) {
  return (
    <div className={`cp-panel rounded-2xl p-5 text-xs ${highlight ? 'border-[var(--cp-accent-border)]' : ''}`}>
      <h3 className="text-sm font-semibold text-[var(--cp-text)]">{title}</h3>
      {!plan.feasible ? (
        <p className="mt-2 text-[var(--cp-err)]">{plan.infeasibilityReason}</p>
      ) : (
        <dl className="mt-3 space-y-2">
          <div className="flex justify-between"><dt className="text-[var(--cp-text-muted)]">Stops</dt><dd className="font-mono text-[var(--cp-text)]">{plan.stops.length}</dd></div>
          <div className="flex justify-between"><dt className="text-[var(--cp-text-muted)]">Total time</dt><dd className="font-mono text-[var(--cp-text)]">{plan.totalJourneyTimeMin} min</dd></div>
          <div className="flex justify-between"><dt className="text-[var(--cp-text-muted)]">Energy</dt><dd className="font-mono text-[var(--cp-text)]">{plan.totalEnergyKwh} kWh</dd></div>
          <div className="flex justify-between"><dt className="text-[var(--cp-text-muted)]">Est. cost</dt><dd className="font-mono text-[var(--cp-accent)]">₹{plan.totalChargingCostInr.toFixed(0)}</dd></div>
          <div className="flex justify-between"><dt className="text-[var(--cp-text-muted)]">Arrival battery</dt><dd className="font-mono text-[var(--cp-text)]">{plan.predictedArrivalSocPct}%</dd></div>
        </dl>
      )}
    </div>
  );
}
