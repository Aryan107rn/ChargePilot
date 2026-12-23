import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ArrowRight,
  BatteryCharging,
  Car,
  Compass,
  Navigation,
  Route,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';
import type { JourneyAnalyticsReportDTO } from '@chargepilot/shared';
import { CountUpNumber } from '../components/CountUpNumber';
import { LocationAutocomplete } from '../components/LocationAutocomplete';
import { StationCanopyWireframe } from '../components/StationCanopyWireframe';
import { apiFetch } from '../lib/api';
import { useJourneyStore } from '../lib/journey-store';

interface CatalogVehicle {
  variantId: string;
  label: string;
  grossCapacityKwh: number | null;
  certifiedRangeKm: number | null;
  maxDcPowerKw: number | null;
}

export function DashboardPage() {
  const navigate = useNavigate();
  const [parallax, setParallax] = useState({ x: 0, y: 0 });

  const {
    origin,
    destination,
    selectedVariantId,
    selectedVariantLabel,
    initialSocPct,
    lastPlan,
    setOrigin,
    setDestination,
    swapEndpoints,
    setVehicle,
    setSetting,
  } = useJourneyStore();

  const vehiclesQuery = useQuery({
    queryKey: ['planner-vehicles'],
    queryFn: () => apiFetch<{ vehicles: CatalogVehicle[] }>('/catalog/vehicles'),
    retry: false,
  });

  const historyQuery = useQuery({
    queryKey: ['trips-history'],
    queryFn: () => apiFetch<{ trips: JourneyAnalyticsReportDTO[] }>('/trips/history'),
    retry: false,
  });

  // Auto-select first EV only if user hasn't picked one yet
  useEffect(() => {
    if (!selectedVariantId && vehiclesQuery.data?.vehicles[0]) {
      const v = vehiclesQuery.data.vehicles[0];
      setVehicle(v.variantId, v.label);
    }
  }, [selectedVariantId, vehiclesQuery.data, setVehicle]);

  const activeVehicle = vehiclesQuery.data?.vehicles.find((v) => v.variantId === selectedVariantId);
  const recentTrips = historyQuery.data?.trips ?? [];
  const activePlan = lastPlan?.selectedPlan ?? null;

  function handleMouseMove(e: React.MouseEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setParallax({ x: nx * -16, y: ny * -9 });
  }

  function handleStartPlanning(e: React.FormEvent) {
    e.preventDefault();
    navigate('/planner');
  }

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-10 pt-5 sm:px-6">
      {/* Friendly Header */}
      <header className="cp-animate-in flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--cp-text)] sm:text-[28px]">
            Where are you driving?
          </h1>
          <p className="mt-1 text-xs text-[var(--cp-text-muted)] sm:text-sm">
            Pick your EV, enter any origin and destination, and ChargePilot plans safe charging
            stops with backup options.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/explore"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] px-3 text-xs font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
          >
            <Compass className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
            Find Chargers
          </Link>
          <Link
            to="/simulator"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] px-3 text-xs font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
            What-If
          </Link>
        </div>
      </header>

      {/* Centerpiece Hero Stage: Animated Wireframe Canopy + Frosted Glass Quick Planner + Live KPIs */}
      <section
        className="relative mt-4 min-h-[370px] overflow-hidden rounded-3xl py-4 lg:min-h-[400px] lg:py-6"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setParallax({ x: 0, y: 0 })}
      >
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-90">
          <StationCanopyWireframe parallaxX={parallax.x} parallaxY={parallax.y} />
        </div>

        <div className="relative z-10 grid items-center gap-5 lg:grid-cols-[390px_1fr_340px]">
          {/* Left Frosted Glass Card: Instant Trip Starter (Zero Confusion!) */}
          <form
            onSubmit={handleStartPlanning}
            className="cp-glass cp-animate-in cp-delay-1 space-y-3 rounded-2xl p-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--cp-text)]">Quick Trip Planner</h2>
              <span className="text-[11px] text-[var(--cp-accent)]">Any route</span>
            </div>

            <div className="space-y-2">
              <LocationAutocomplete
                placeholder="From (e.g. Pune, Delhi, Nagpur...)"
                value={origin}
                onChange={setOrigin}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={swapEndpoints}
                  aria-label="Swap origin and destination"
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--cp-border)] bg-[var(--cp-panel)] px-2 py-0.5 text-[10px] text-[var(--cp-text-muted)] hover:border-[var(--cp-accent-border)] hover:text-[var(--cp-accent)]"
                >
                  <ArrowLeftRight className="h-3 w-3" /> Swap
                </button>
              </div>
              <LocationAutocomplete
                placeholder="To (e.g. Goa, Jaipur, Mumbai...)"
                value={destination}
                onChange={setDestination}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[var(--cp-text-muted)]">Your EV</label>
              <select
                value={selectedVariantId}
                onChange={(e) => {
                  const found = vehiclesQuery.data?.vehicles.find(
                    (v) => v.variantId === e.target.value,
                  );
                  if (found) setVehicle(found.variantId, found.label);
                }}
                className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 text-xs text-[var(--cp-text)] outline-none focus:border-[var(--cp-accent)]"
              >
                {(vehiclesQuery.data?.vehicles ?? []).length === 0 ? (
                  <option value="">Loading EV list...</option>
                ) : (
                  (vehiclesQuery.data?.vehicles ?? []).map((v) => (
                    <option key={v.variantId} value={v.variantId}>
                      {v.label}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-[var(--cp-text-muted)]">Current battery</span>
                <span className="font-mono font-semibold text-[var(--cp-accent)]">
                  {initialSocPct}%
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={initialSocPct}
                onChange={(e) => setSetting('initialSocPct', Number(e.target.value))}
                className="w-full accent-[var(--cp-accent)]"
              />
            </div>

            <button
              type="submit"
              className="cp-btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold"
            >
              Plan Trip &amp; Charging Stops
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>

          {/* Open center reveals the animated charging station wireframe */}
          <div className="hidden lg:block" />

          {/* Right 2x2 Frosted Glass Cards: Strictly Dynamic Real Data */}
          <div className="grid grid-cols-2 gap-3.5">
            <GlassKpiCard
              title="Battery pack"
              value={activeVehicle?.grossCapacityKwh ?? null}
              unit="kWh"
              sub={activeVehicle ? 'Selected EV' : 'Pick an EV'}
              icon={BatteryCharging}
              highlight
            />
            <GlassKpiCard
              title="Max DC speed"
              value={activeVehicle?.maxDcPowerKw ?? null}
              unit="kW"
              sub={activeVehicle?.maxDcPowerKw === null ? 'Not published' : 'Peak rate'}
              icon={Zap}
            />
            <GlassKpiCard
              title="Last trip"
              value={activePlan ? activePlan.totalDistanceKm : null}
              unit="km"
              sub={
                lastPlan
                  ? `${lastPlan.origin.label ?? 'Start'} → ${lastPlan.destination.label ?? 'End'}`
                  : 'No trip planned yet'
              }
              icon={Route}
              highlight
            />
            <GlassKpiCard
              title="Trips logged"
              value={recentTrips.length}
              sub={recentTrips.length === 0 ? 'Complete a ride to track' : 'Saved in history'}
              icon={Car}
            />
          </div>
        </div>
      </section>

      {/* Bottom 3-Step Clear Workflow Guide + Active Trip / History */}
      <section className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="cp-panel cp-animate-in cp-delay-2 rounded-2xl p-5">
          <h2 className="text-[15px] font-semibold text-[var(--cp-text)]">How ChargePilot works</h2>
          <ol className="mt-4 space-y-3 text-xs text-[var(--cp-text-muted)]">
            <li className="flex gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--cp-accent-soft)] font-mono text-[10px] font-bold text-[var(--cp-accent)]">
                1
              </span>
              <span>
                <strong className="text-[var(--cp-text)]">Choose your EV &amp; route</strong> —
                uses your vehicle&apos;s real specs and flags unknown values honestly.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--cp-accent-soft)] font-mono text-[10px] font-bold text-[var(--cp-accent)]">
                2
              </span>
              <span>
                <strong className="text-[var(--cp-text)]">Compare charging plans</strong> — see
                Fastest, Balanced &amp; Cheapest routes with backup stops and reserve safety.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--cp-accent-soft)] font-mono text-[10px] font-bold text-[var(--cp-accent)]">
                3
              </span>
              <span>
                <strong className="text-[var(--cp-text)]">Drive &amp; auto-recover</strong> — if a
                stop is missed or down, ChargePilot recalculates safe alternatives.
              </span>
            </li>
          </ol>
        </div>

        {/* Active / Most Recent Planned Trip */}
        <div className="cp-panel cp-animate-in cp-delay-3 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[var(--cp-text)]">Current trip plan</h2>
            {lastPlan && (
              <Link to="/live" className="text-xs font-medium text-[var(--cp-accent)] hover:underline">
                Open Live
              </Link>
            )}
          </div>

          {!lastPlan || !activePlan ? (
            <div className="mt-4 rounded-xl border border-dashed border-[var(--cp-border)] p-5 text-center text-xs text-[var(--cp-text-muted)]">
              <Navigation className="mx-auto mb-2 h-6 w-6 text-[var(--cp-text-subtle)]" />
              No trip planned yet. Enter any origin and destination above to get started.
            </div>
          ) : (
            <div className="mt-4 space-y-2.5 text-xs">
              <p className="font-semibold text-[var(--cp-text)]">
                {lastPlan.origin.label ?? 'Origin'} → {lastPlan.destination.label ?? 'Destination'}
              </p>
              <p className="text-[var(--cp-text-muted)]">{selectedVariantLabel}</p>
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] p-3 font-mono">
                <div>
                  <span className="block text-[10px] text-[var(--cp-text-subtle)]">Stops</span>
                  <span className="text-[var(--cp-text)]">{activePlan.stops.length}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-[var(--cp-text-subtle)]">Time</span>
                  <span className="text-[var(--cp-text)]">
                    {Math.floor(activePlan.totalJourneyTimeMin / 60)}h {activePlan.totalJourneyTimeMin % 60}m
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-[var(--cp-text-subtle)]">Arrival</span>
                  <span className="text-[var(--cp-accent)]">{activePlan.predictedArrivalSocPct}%</span>
                </div>
              </div>
              <Link
                to="/planner"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--cp-accent)] hover:underline"
              >
                View stops &amp; map <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          )}
        </div>

        {/* Recent Journeys (Honest empty state) */}
        <div className="cp-panel cp-animate-in cp-delay-4 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[var(--cp-text)]">Recent journeys</h2>
            <Link to="/analytics" className="text-xs text-[var(--cp-text-muted)] hover:text-[var(--cp-accent)]">
              View history
            </Link>
          </div>
          {recentTrips.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--cp-text-muted)]">
              Completed trips appear here with actual vs predicted energy consumption.
            </p>
          ) : (
            <ul className="mt-4 space-y-2.5 text-xs">
              {recentTrips.slice(0, 4).map((t) => (
                <li
                  key={t.tripId}
                  className="flex items-center justify-between rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2"
                >
                  <span className="font-medium text-[var(--cp-text)]">
                    {t.originLabel} → {t.destinationLabel}
                  </span>
                  <span className="font-mono text-[var(--cp-accent)]">{t.avgWhPerKm} Wh/km</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function GlassKpiCard({
  title,
  value,
  unit,
  sub,
  icon: Icon,
  highlight = false,
}: {
  title: string;
  value: number | null;
  unit?: string;
  sub: string;
  icon: typeof Zap;
  highlight?: boolean;
}) {
  return (
    <div className="cp-glass flex min-h-[126px] flex-col justify-between rounded-2xl p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-[var(--cp-text-muted)]">{title}</span>
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
          style={{
            borderColor: 'var(--cp-accent-border)',
            backgroundColor: 'var(--cp-accent-soft)',
            color: 'var(--cp-accent)',
          }}
        >
          <Icon className="h-4 w-4" />
        </span>
      </div>

      <div className="mt-3">
        <div className="flex items-baseline gap-1">
          {value !== null ? (
            <CountUpNumber
              value={value}
              decimals={Number.isInteger(value) ? 0 : 1}
              className="text-2xl font-semibold tracking-tight"
            />
          ) : (
            <span className="font-mono text-xl text-[var(--cp-text-subtle)]">—</span>
          )}
          {value !== null && unit && (
            <span className="text-xs text-[var(--cp-text-muted)]">{unit}</span>
          )}
        </div>
        <p
          className="mt-0.5 truncate text-[11px]"
          style={{ color: highlight ? 'var(--cp-accent)' : 'var(--cp-text-muted)' }}
        >
          {sub}
        </p>
      </div>
    </div>
  );
}
