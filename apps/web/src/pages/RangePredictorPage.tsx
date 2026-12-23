import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertCircle, Gauge, TrendingDown, TrendingUp } from 'lucide-react';
import { useJourneyStore } from '../lib/journey-store';
import { VehicleOptions } from '../components/VehicleOptions';
import type { PlannerVehicle, RangePredictionDTO, VehicleVariantSummaryDTO } from '@chargepilot/shared';
import { ConfidenceBadge } from '../components/Badges';
import { ApiError, apiFetch } from '../lib/api';

export function RangePredictorPage() {
  const [params] = useSearchParams();
  const currentVehicle = useJourneyStore((state) => state.selectedVariantId);
  const [variantId, setVariantId] = useState(params.get('variantId') ?? currentVehicle);
  const [socPct, setSocPct] = useState(80);
  const [avgSpeedKmh, setAvgSpeedKmh] = useState(95);
  const [ambientTempC, setAmbientTempC] = useState(36);
  const [acOn, setAcOn] = useState(true);
  const [elevationGainM, setElevationGainM] = useState(250);
  const [elevationLossM, setElevationLossM] = useState(180);
  const [distanceKm, setDistanceKm] = useState(220);
  const [trafficFactor, setTrafficFactor] = useState(1.05);
  const [headwindKmh, setHeadwindKmh] = useState(10);
  const [rainIntensity, setRainIntensity] = useState<'NONE' | 'LIGHT' | 'HEAVY'>('NONE');
  const [drivingStyle, setDrivingStyle] = useState<'ECO' | 'NORMAL' | 'SPIRITED'>('NORMAL');

  const catalog = useQuery({
    queryKey: ['planner-vehicles'],
    queryFn: () => apiFetch<{ vehicles: PlannerVehicle[] }>('/catalog/vehicles'),
  });
  const vehiclesQuery = useQuery({
    queryKey: ['vehicles-list'],
    queryFn: () => apiFetch<{ variants: VehicleVariantSummaryDTO[] }>('/vehicles'),
  });

  useEffect(() => {
    const initial = catalog.data?.vehicles[0] ?? vehiclesQuery.data?.variants[0];
    if (!variantId && initial) setVariantId(initial.variantId);
  }, [variantId, vehiclesQuery.data, catalog.data]);

  const predictMutation = useMutation({
    mutationFn: () =>
      apiFetch<RangePredictionDTO>('/range/predict', {
        method: 'POST',
        body: JSON.stringify({
          variantId,
          socPct,
          distanceKm,
          avgSpeedKmh,
          ambientTempC,
          acOn,
          elevationGainM,
          elevationLossM,
          trafficFactor,
          headwindKmh,
          rainIntensity,
          drivingStyle,
        }),
      }),
  });

  const result = predictMutation.data;

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6">
      <div className="mb-6 border-b border-[var(--cp-border)] pb-5">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--cp-text)]">
          <Gauge className="h-6 w-6 text-[var(--cp-accent)]" />
          Physics-Informed Range Predictor
        </h1>
        <p className="mt-1 text-sm text-[var(--cp-text-muted)]">
          Estimate real-world highway range and arrival SOC across speed, temperature, AC load,
          wind, rain, and elevation. Never treated as a guaranteed figure.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[420px_1fr]">
        {/* Controls */}
        <section className="space-y-4 rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--cp-text-muted)]">
              Vehicle Variant
            </label>
            <select
              value={variantId}
              onChange={(e) => { setVariantId(e.target.value); predictMutation.reset(); }}
              className="w-full rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 text-xs text-[var(--cp-text)] outline-none focus:border-[var(--cp-accent)]"
            >
              <VehicleOptions vehicles={catalog.data?.vehicles ?? []} />
              {(vehiclesQuery.data?.variants ?? []).map((v) => (
                <option key={v.variantId} value={v.variantId}>
                  {v.manufacturerName} {v.modelName} — {v.variantName}
                </option>
              ))}
            </select>
          </div>

          <SliderRow
            label="Starting Battery SOC"
            value={socPct}
            unit="%"
            min={10}
            max={100}
            onChange={setSocPct}
          />
          <SliderRow
            label="Trip Leg Distance"
            value={distanceKm}
            unit="km"
            min={20}
            max={500}
            step={10}
            onChange={setDistanceKm}
          />
          <SliderRow
            label="Cruising Speed"
            value={avgSpeedKmh}
            unit="km/h"
            min={40}
            max={130}
            onChange={setAvgSpeedKmh}
          />
          <SliderRow
            label="Ambient Temperature"
            value={ambientTempC}
            unit="°C"
            min={5}
            max={48}
            onChange={setAmbientTempC}
          />
          <SliderRow
            label="Elevation Gain (uphill)"
            value={elevationGainM}
            unit="m"
            min={0}
            max={1500}
            step={25}
            onChange={setElevationGainM}
          />
          <SliderRow
            label="Elevation Loss (descent)"
            value={elevationLossM}
            unit="m"
            min={0}
            max={1500}
            step={25}
            onChange={setElevationLossM}
          />
          <SliderRow
            label="Headwind (+ head / − tail)"
            value={headwindKmh}
            unit="km/h"
            min={-40}
            max={40}
            step={5}
            onChange={setHeadwindKmh}
          />

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="mb-1 block text-xs text-[var(--cp-text-muted)]">Driving Style</label>
              <select
                value={drivingStyle}
                onChange={(e) => setDrivingStyle(e.target.value as 'ECO' | 'NORMAL' | 'SPIRITED')}
                className="w-full rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-1.5 text-xs text-[var(--cp-text)]"
              >
                <option value="ECO">Eco</option>
                <option value="NORMAL">Normal</option>
                <option value="SPIRITED">Spirited</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--cp-text-muted)]">Rain</label>
              <select
                value={rainIntensity}
                onChange={(e) => setRainIntensity(e.target.value as 'NONE' | 'LIGHT' | 'HEAVY')}
                className="w-full rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-1.5 text-xs text-[var(--cp-text)]"
              >
                <option value="NONE">Dry</option>
                <option value="LIGHT">Light</option>
                <option value="HEAVY">Heavy</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1 text-xs">
            <label className="flex cursor-pointer items-center gap-2 text-[var(--cp-text)]">
              <input
                type="checkbox"
                checked={acOn}
                onChange={(e) => setAcOn(e.target.checked)}
                className="accent-[var(--cp-accent)]"
              />
              Climate control (AC) ON
            </label>
            <button
              type="button"
              onClick={() => setTrafficFactor((v) => (v > 1.1 ? 1.0 : 1.15))}
              className="rounded border border-[var(--cp-border)] px-2 py-1 text-[11px] text-[var(--cp-text-muted)] hover:border-[var(--cp-accent-border)]"
            >
              Traffic: {trafficFactor > 1.1 ? 'Heavy' : 'Light'}
            </button>
          </div>

          <button
            type="button"
            disabled={!variantId || predictMutation.isPending}
            onClick={() => predictMutation.mutate()}
            className="w-full rounded-xl cp-btn-primary py-3 text-sm font-bold transition hover:opacity-90 disabled:opacity-50"
          >
            {predictMutation.isPending ? 'Calculating...' : 'Calculate Predicted Range'}
          </button>

          {predictMutation.isError && (
            <p className="text-xs text-rose-300">
              {predictMutation.error instanceof ApiError
                ? predictMutation.error.message
                : 'Prediction failed. Check API connection.'}
            </p>
          )}
        </section>

        {/* Results */}
        <section className="space-y-5">
          {!result ? (
            <div className="flex h-full min-h-[340px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--cp-border)] bg-[var(--cp-panel)]/60 p-8 text-center">
              <Gauge className="h-10 w-10 text-[var(--cp-text-subtle)]" />
              <p className="mt-3 text-sm font-medium text-[var(--cp-text-muted)]">
                Select a vehicle variant and click Calculate
              </p>
              <p className="mt-1 max-w-sm text-xs text-[var(--cp-text-subtle)]">
                Returns conservative min, expected mid, and optimistic max range along with an
                explainable factor breakdown.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-widest text-[var(--cp-accent)]">
                      ChargePilot Predicted Range (Not Guaranteed)
                    </p>
                    <p className="mt-1 font-mono text-4xl font-bold tabular-nums text-[var(--cp-text)]">
                      {result.estimatedRangeMidKm} <span className="text-xl text-[var(--cp-text-muted)]">km</span>
                    </p>
                  </div>
                  <ConfidenceBadge level={result.confidenceLevel} />
                </div>

                <div className="mt-5 grid grid-cols-3 gap-3">
                  <StatBox
                    label="Conservative Min"
                    value={`${result.estimatedRangeMinKm} km`}
                    sub="Safety planning bound"
                    tone="amber"
                  />
                  <StatBox
                    label="Energy Rate"
                    value={`${result.predictedWhPerKm} Wh/km`}
                    sub={`${result.predictedKmPerKwh} km/kWh`}
                  />
                  <StatBox
                    label={`Arrival SOC (${result.distanceEvaluatedKm} km)`}
                    value={
                      result.predictedArrivalSocMidPct !== null
                        ? `${result.predictedArrivalSocMidPct}%`
                        : '—'
                    }
                    sub={
                      result.predictedArrivalSocMinPct !== null
                        ? `Min ${result.predictedArrivalSocMinPct}% / Max ${result.predictedArrivalSocMaxPct}%`
                        : ''
                    }
                    tone={
                      result.predictedArrivalSocMinPct !== null &&
                      result.predictedArrivalSocMinPct < 15
                        ? 'rose'
                        : 'lime'
                    }
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-6">
                <h2 className="text-sm font-bold text-[var(--cp-text)]">Factors Affecting Prediction</h2>
                <div className="mt-4 space-y-3">
                  {result.factors.length === 0 ? (
                    <p className="text-xs text-[var(--cp-text-muted)]">Close to baseline 80 km/h flat cruise.</p>
                  ) : (
                    result.factors.map((f) => {
                      const penalty = f.impactWhPerKm > 0;
                      return (
                        <div
                          key={f.code}
                          className="flex items-start justify-between gap-4 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-4 py-3 text-xs"
                        >
                          <div className="flex items-start gap-2.5">
                            {penalty ? (
                              <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                            ) : (
                              <TrendingDown className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                            )}
                            <div>
                              <p className="font-semibold text-[var(--cp-text)]">{f.label}</p>
                              <p className="text-[var(--cp-text-muted)]">{f.note}</p>
                            </div>
                          </div>
                          <span
                            className={`shrink-0 font-mono font-semibold tabular-nums ${
                              penalty ? 'text-amber-300' : 'text-emerald-300'
                            }`}
                          >
                            {penalty ? '+' : ''}
                            {f.impactWhPerKm} Wh/km
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5 text-xs text-amber-200">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="h-4 w-4" />
                  Model Assumptions & Honesty Notice
                </div>
                <p className="mt-1.5 text-amber-100/90">{result.disclaimer}</p>
                {result.assumptions.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-amber-200/80">
                    {result.assumptions.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function SliderRow({
  label,
  value,
  unit,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="text-[var(--cp-text-muted)]">{label}</span>
        <span className="font-mono font-semibold tabular-nums text-[var(--cp-accent)]">
          {value} {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full cursor-pointer accent-[var(--cp-accent)]"
      />
    </div>
  );
}

function StatBox({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'default' | 'amber' | 'lime' | 'rose';
}) {
  const valueTone =
    tone === 'amber'
      ? 'text-amber-300'
      : tone === 'lime'
        ? 'text-[var(--cp-accent)]'
        : tone === 'rose'
          ? 'text-rose-300'
          : 'text-[var(--cp-text)]';
  return (
    <div className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] p-3">
      <p className="text-[11px] text-[var(--cp-text-muted)]">{label}</p>
      <p className={`mt-1 font-mono text-lg font-bold tabular-nums ${valueTone}`}>{value}</p>
      {sub && <p className="mt-0.5 text-[10px] text-[var(--cp-text-subtle)]">{sub}</p>}
    </div>
  );
}
