import type { PlannerVehicle } from '@chargepilot/shared';
import { VehicleOptions } from '../VehicleOptions';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Car,
  ChevronRight,
  CloudRain,
  Gauge,
  Moon,
  RotateCcw,
  Route,
  Sliders,
  Sun,
  X,
  Zap,
} from 'lucide-react';
import { useJourneyStore } from '../../lib/journey-store';
import { useThemeStore } from '../../lib/theme-store';
import { AMENITY_OPTIONS, INDIA_CPO_NETWORKS, formatSpeed } from '../../lib/units';

interface SettingsDrawerProps {
  open: boolean;
  vehicles: PlannerVehicle[];
  onClose: () => void;
  onApplyAndReplan: () => void;
}

type Section = 'HOME' | 'VEHICLE' | 'CHARGING' | 'ROUTING' | 'DISPLAY';

export function SettingsDrawer({
  open,
  vehicles,
  onClose,
  onApplyAndReplan,
}: SettingsDrawerProps) {
  const [section, setSection] = useState<Section>('HOME');
  const mode = useThemeStore((s) => s.mode);
  const toggleTheme = useThemeStore((s) => s.toggle);

  const s = useJourneyStore();

  if (!open) return null;

  const effectiveSpeed = Math.round(s.cruisingSpeedKmh * (s.relativeSpeedPct / 100));

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]">
      <div className="cp-panel flex h-full w-full max-w-[380px] flex-col overflow-hidden rounded-l-3xl border-r-0">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--cp-border)] px-5 py-4">
          <div className="flex items-center gap-2">
            {section !== 'HOME' && (
              <button
                type="button"
                onClick={() => setSection('HOME')}
                className="rounded-lg border border-[var(--cp-border)] px-2 py-1 text-[10px] font-medium text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
              >
                ← Back
              </button>
            )}
            <h2 className="text-sm font-semibold text-[var(--cp-text)]">
              {section === 'HOME' && 'Settings'}
              {section === 'VEHICLE' && 'Vehicle'}
              {section === 'CHARGING' && 'Charging'}
              {section === 'ROUTING' && 'Routing & Weather'}
              {section === 'DISPLAY' && 'Display & Drive HUD'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1 text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {section === 'HOME' && (
            <>
              <div className="space-y-1.5">
                {[
                  {
                    id: 'VEHICLE' as Section,
                    icon: Car,
                    title: 'Vehicle',
                    sub: s.selectedVariantLabel || 'Select EV',
                  },
                  {
                    id: 'CHARGING' as Section,
                    icon: Zap,
                    title: 'Charging',
                    sub: `Reserve ${s.enrouteMinSocPct}% / ${s.destinationMinSocPct}% · Limit ${s.maxChargeLimitPct}%`,
                  },
                  {
                    id: 'ROUTING' as Section,
                    icon: Route,
                    title: 'Routing & Weather',
                    sub: `${s.stopPreference} · ${formatSpeed(effectiveSpeed, s.units)} · ${s.ambientTempC}°C`,
                  },
                  {
                    id: 'DISPLAY' as Section,
                    icon: Sliders,
                    title: 'Display & Appearance',
                    sub: `${s.units === 'METRIC' ? 'km · Wh/km' : 'mi · Wh/mi'} · ${mode === 'dark' ? 'Dark' : 'Light'}`,
                  },
                ].map(({ id, icon: Icon, title, sub }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSection(id)}
                    className="flex w-full items-center justify-between rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-canvas)]/70 p-3.5 text-left transition hover:border-[var(--cp-accent-border)]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--cp-text)]">{title}</div>
                        <div className="truncate text-[10px] text-[var(--cp-text-muted)]">{sub}</div>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--cp-text-subtle)]" />
                  </button>
                ))}
              </div>

              {/* Manual overrides summary */}
              <div className="rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-panel-subtle)] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--cp-text)]">
                    Active tuning
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      s.setSetting('relativeSpeedPct', 100);
                      s.setSetting('batteryDegradationPct', 0);
                      s.setSetting('cruisingSpeedKmh', 85);
                      s.setSetting('enrouteMinSocPct', 12);
                      s.setSetting('destinationMinSocPct', 18);
                      s.setSetting('maxChargeLimitPct', 100);
                      s.setSetting('minPowerKw', 0);
                      s.setSetting('weatherMode', 'AUTO');
                      s.setSetting('rainIntensity', 'NONE');
                      s.setSetting('headwindKmh', 0);
                      s.setSetting('avoidTolls', false);
                      s.setSetting('avoidHighways', false);
                      s.setSetting('blockedStationIds', []);
                    }}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--cp-accent)] hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" /> Reset defaults
                  </button>
                </div>
                <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--cp-text-muted)]">
                  Degradation: {s.batteryDegradationPct}% · Relative speed: {s.relativeSpeedPct}% ·
                  Blocked chargers: {s.blockedStationIds.length} · Preferred networks:{' '}
                  {s.preferredNetworks.length}
                </p>
              </div>

              {/* Quick links */}
              <div className="grid grid-cols-2 gap-2">
                <Link
                  to="/vehicles"
                  onClick={onClose}
                  className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2.5 text-center font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
                >
                  EV Garage
                </Link>
                <Link
                  to="/analytics"
                  onClick={onClose}
                  className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2.5 text-center font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
                >
                  Drive History
                </Link>
                <Link
                  to="/simulator"
                  onClick={onClose}
                  className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2.5 text-center font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
                >
                  What-If Sim
                </Link>
                <Link
                  to="/explore"
                  onClick={onClose}
                  className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2.5 text-center font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
                >
                  Stations Map
                </Link>
              </div>
            </>
          )}

          {section === 'VEHICLE' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block font-semibold text-[var(--cp-text)]">
                  Selected EV variant
                </label>
                <select
                  value={s.selectedVariantId}
                  onChange={(e) => {
                    const found = vehicles.find((v) => v.variantId === e.target.value);
                    if (found) s.setVehicle(found.variantId, found.label);
                  }}
                  className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2.5 text-xs text-[var(--cp-text)] outline-none focus:border-[var(--cp-accent)]"
                >
                  {!vehicles.some((v) => v.variantId === s.selectedVariantId) &&
                    <option value={s.selectedVariantId}>{s.selectedVariantLabel || 'Choose vehicle'}</option>}
                  <VehicleOptions vehicles={vehicles} />
                </select>
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-[var(--cp-text)]">Battery degradation</span>
                  <span className="font-mono font-semibold text-[var(--cp-accent)]">
                    {s.batteryDegradationPct}% (SoH {100 - s.batteryDegradationPct}%)
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={30}
                  step={1}
                  value={s.batteryDegradationPct}
                  onChange={(e) => s.setSetting('batteryDegradationPct', Number(e.target.value))}
                  className="w-full accent-[var(--cp-accent)]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-[var(--cp-text)]">Base cruising speed</span>
                  <span className="font-mono font-semibold text-[var(--cp-accent)]">
                    {formatSpeed(s.cruisingSpeedKmh, s.units)}
                  </span>
                </div>
                <input
                  type="range"
                  min={55}
                  max={120}
                  step={5}
                  value={s.cruisingSpeedKmh}
                  onChange={(e) => s.setSetting('cruisingSpeedKmh', Number(e.target.value))}
                  className="w-full accent-[var(--cp-accent)]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-[var(--cp-text)]">Relative speed scaling</span>
                  <span className="font-mono font-semibold text-[var(--cp-accent)]">
                    {s.relativeSpeedPct}% ({formatSpeed(effectiveSpeed, s.units)})
                  </span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={125}
                  step={5}
                  value={s.relativeSpeedPct}
                  onChange={(e) => s.setSetting('relativeSpeedPct', Number(e.target.value))}
                  className="w-full accent-[var(--cp-accent)]"
                />
              </div>

              <label className="flex items-center justify-between rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2.5">
                <span className="text-[var(--cp-text)]">Cabin AC enabled</span>
                <input
                  type="checkbox"
                  checked={s.acOn}
                  onChange={(e) => s.setSetting('acOn', e.target.checked)}
                  className="h-4 w-4 accent-[var(--cp-accent)]"
                />
              </label>

              <Link
                to="/vehicles"
                onClick={onClose}
                className="block rounded-xl border border-dashed border-[var(--cp-accent-border)] py-2.5 text-center font-semibold text-[var(--cp-accent)]"
              >
                + Manage or add vehicles in Garage
              </Link>
            </div>
          )}

          {section === 'CHARGING' && (
            <div className="space-y-4">
              <div>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-[var(--cp-text)]">Min arrival @ charger</span>
                  <span className="font-mono font-semibold text-[var(--cp-accent)]">
                    {s.enrouteMinSocPct}%
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={35}
                  value={s.enrouteMinSocPct}
                  onChange={(e) => s.setSetting('enrouteMinSocPct', Number(e.target.value))}
                  className="w-full accent-[var(--cp-accent)]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-[var(--cp-text)]">
                    Min arrival @ destination
                  </span>
                  <span className="font-mono font-semibold text-[var(--cp-accent)]">
                    {s.destinationMinSocPct}%
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={60}
                  value={s.destinationMinSocPct}
                  onChange={(e) => s.setSetting('destinationMinSocPct', Number(e.target.value))}
                  className="w-full accent-[var(--cp-accent)]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-[var(--cp-text)]">Max charge limit</span>
                  <span className="font-mono font-semibold text-[var(--cp-accent)]">
                    {s.maxChargeLimitPct}%
                  </span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={100}
                  step={5}
                  value={s.maxChargeLimitPct}
                  onChange={(e) => s.setSetting('maxChargeLimitPct', Number(e.target.value))}
                  className="w-full accent-[var(--cp-accent)]"
                />
              </div>

              <div>
                <div className="mb-1.5 font-semibold text-[var(--cp-text)]">Minimum power</div>
                <div className="flex flex-wrap gap-1.5">
                  {[0, 22, 30, 50, 60, 120].map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => s.setSetting('minPowerKw', kw)}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-medium ${
                        s.minPowerKw === kw
                          ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                          : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                      }`}
                    >
                      {kw === 0 ? 'Any' : `${kw}+ kW`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 font-semibold text-[var(--cp-text)]">
                  Minimum stalls (filter preference)
                </div>
                <div className="flex gap-1.5">
                  {[1, 2, 4, 6].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => s.setSetting('minStalls', cnt)}
                      className={`flex-1 rounded-xl border py-1.5 font-mono text-[11px] font-semibold ${
                        s.minStalls === cnt
                          ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                          : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                      }`}
                    >
                      {cnt}+
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[10px] text-[var(--cp-text-subtle)]">
                  Stall counts are shown where reported by Open Charge Map; missing counts are not
                  assumed.
                </p>
              </div>

              <div>
                <div className="mb-1.5 font-semibold text-[var(--cp-text)]">
                  Charging networks (Neutral → Prefer → Avoid)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {INDIA_CPO_NETWORKS.map((net) => {
                    const isPref = s.preferredNetworks.includes(net);
                    const isAvoid = s.avoidedNetworks.includes(net);
                    return (
                      <button
                        key={net}
                        type="button"
                        onClick={() => {
                          if (!isPref && !isAvoid) s.togglePreferredNetwork(net);
                          else if (isPref) s.toggleAvoidedNetwork(net);
                          else s.toggleAvoidedNetwork(net);
                        }}
                        className={`rounded-full border px-2.5 py-1 text-[10px] font-medium ${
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

              <div>
                <div className="mb-1.5 font-semibold text-[var(--cp-text)]">
                  Preferred amenities (saved)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {AMENITY_OPTIONS.map((am) => {
                    const active = s.amenityFilter.includes(am);
                    return (
                      <button
                        key={am}
                        type="button"
                        onClick={() => s.toggleAmenityFilter(am)}
                        className={`rounded-full border px-2.5 py-1 text-[10px] font-medium ${
                          active
                            ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                            : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                        }`}
                      >
                        {am}
                      </button>
                    );
                  })}
                </div>
              </div>

              {s.blockedStationIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => s.setSetting('blockedStationIds', [])}
                  className="w-full rounded-xl border border-rose-500/40 bg-rose-500/10 py-2 text-[11px] font-semibold text-[var(--cp-err)]"
                >
                  Clear {s.blockedStationIds.length} excluded charger(s)
                </button>
              )}
            </div>
          )}

          {section === 'ROUTING' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block font-semibold text-[var(--cp-text)]">
                  Departure time (for ETAs & Day 2 dividers)
                </label>
                <input
                  type="datetime-local"
                  value={s.departureTimeIso.slice(0, 16)}
                  onChange={(e) => {
                    const d = new Date(e.target.value);
                    if (!Number.isNaN(d.getTime())) s.setSetting('departureTimeIso', d.toISOString());
                  }}
                  className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 text-xs text-[var(--cp-text)]"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-[var(--cp-text)]">
                  <CloudRain className="h-3.5 w-3.5 text-[var(--cp-accent)]" /> Weather assumptions
                </div>
                <div className="mb-2 grid grid-cols-2 gap-2">
                  {(['AUTO', 'MANUAL'] as const).map((wm) => (
                    <button
                      key={wm}
                      type="button"
                      onClick={() => s.setSetting('weatherMode', wm)}
                      className={`rounded-xl border py-2 text-[11px] font-semibold ${
                        s.weatherMode === wm
                          ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                          : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                      }`}
                    >
                      {wm === 'AUTO' ? 'Real-time / Auto' : 'Manual override'}
                    </button>
                  ))}
                </div>
                <div className="space-y-2.5 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)]/70 p-3">
                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span>Ambient temperature</span>
                      <span className="font-mono text-[var(--cp-accent)]">{s.ambientTempC}°C</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={48}
                      value={s.ambientTempC}
                      onChange={(e) => s.setSetting('ambientTempC', Number(e.target.value))}
                      className="w-full accent-[var(--cp-accent)]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px]">
                      <span>Headwind (+ / tailwind -)</span>
                      <span className="font-mono text-[var(--cp-accent)]">{s.headwindKmh} km/h</span>
                    </div>
                    <input
                      type="range"
                      min={-30}
                      max={40}
                      step={5}
                      value={s.headwindKmh}
                      onChange={(e) => s.setSetting('headwindKmh', Number(e.target.value))}
                      className="w-full accent-[var(--cp-accent)]"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['NONE', 'LIGHT', 'HEAVY'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => s.setSetting('rainIntensity', r)}
                        className={`rounded-lg border py-1 text-[10px] font-medium ${
                          s.rainIntensity === r
                            ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                            : 'border-[var(--cp-border)] bg-[var(--cp-panel)] text-[var(--cp-text-muted)]'
                        }`}
                      >
                        {r === 'NONE' ? 'Dry' : r === 'LIGHT' ? 'Light rain' : 'Heavy rain'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-[var(--cp-text)]">Traffic multiplier</span>
                  <span className="font-mono font-semibold text-[var(--cp-accent)]">
                    {s.trafficFactor.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={1.45}
                  step={0.05}
                  value={s.trafficFactor}
                  onChange={(e) => s.setSetting('trafficFactor', Number(e.target.value))}
                  className="w-full accent-[var(--cp-accent)]"
                />
              </div>

              <label className="flex items-center justify-between rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2.5">
                <span className="flex items-center gap-2 text-[var(--cp-text)]">
                  <Gauge className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
                  Suggest lower speed if gap found
                </span>
                <input
                  type="checkbox"
                  checked={s.adjustSpeedToReach}
                  onChange={(e) => s.setSetting('adjustSpeedToReach', e.target.checked)}
                  className="h-4 w-4 accent-[var(--cp-accent)]"
                />
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => s.setSetting('avoidTolls', !s.avoidTolls)}
                  className={`rounded-full border px-3 py-1.5 text-[11px] font-medium ${
                    s.avoidTolls
                      ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                      : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                  }`}
                >
                  Avoid tolls
                </button>
                <button
                  type="button"
                  onClick={() => s.setSetting('avoidHighways', !s.avoidHighways)}
                  className={`rounded-full border px-3 py-1.5 text-[11px] font-medium ${
                    s.avoidHighways
                      ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                      : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                  }`}
                >
                  Avoid highways
                </button>
              </div>
            </div>
          )}

          {section === 'DISPLAY' && (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 font-semibold text-[var(--cp-text)]">Distance units</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => s.setSetting('units', 'METRIC')}
                    className={`rounded-xl border py-2 text-[11px] font-semibold ${
                      s.units === 'METRIC'
                        ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                        : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                    }`}
                  >
                    Metric (km · Wh/km)
                  </button>
                  <button
                    type="button"
                    onClick={() => s.setSetting('units', 'IMPERIAL')}
                    className={`rounded-xl border py-2 text-[11px] font-semibold ${
                      s.units === 'IMPERIAL'
                        ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                        : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
                    }`}
                  >
                    Imperial (mi · Wh/mi)
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                className="flex w-full items-center justify-between rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3.5 py-2.5 font-medium text-[var(--cp-text)]"
              >
                <span>Appearance theme</span>
                <span className="inline-flex items-center gap-1.5 text-[var(--cp-accent)]">
                  {mode === 'dark' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
                  {mode === 'dark' ? 'Obsidian Gold' : 'Alabaster Gold'}
                </span>
              </button>

              <div className="space-y-2 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)]/70 p-3">
                <div className="font-semibold text-[var(--cp-text)]">Driving mode overlays</div>
                <label className="flex items-center justify-between text-[11px]">
                  <span>Show battery SOC profile</span>
                  <input
                    type="checkbox"
                    checked={s.showBatteryProfile}
                    onChange={(e) => s.setSetting('showBatteryProfile', e.target.checked)}
                    className="h-4 w-4 accent-[var(--cp-accent)]"
                  />
                </label>
                <label className="flex items-center justify-between text-[11px]">
                  <span>Show speed limit badge</span>
                  <input
                    type="checkbox"
                    checked={s.showSpeedLimitOverlay}
                    onChange={(e) => s.setSetting('showSpeedLimitOverlay', e.target.checked)}
                    className="h-4 w-4 accent-[var(--cp-accent)]"
                  />
                </label>
                <label className="flex items-center justify-between text-[11px]">
                  <span>Show GPS speed HUD</span>
                  <input
                    type="checkbox"
                    checked={s.showGpsSpeedOverlay}
                    onChange={(e) => s.setSetting('showGpsSpeedOverlay', e.target.checked)}
                    className="h-4 w-4 accent-[var(--cp-accent)]"
                  />
                </label>
                <label className="flex items-center justify-between text-[11px]">
                  <span>Show corridor chargers on map</span>
                  <input
                    type="checkbox"
                    checked={s.showChargersLayer}
                    onChange={(e) => s.setSetting('showChargersLayer', e.target.checked)}
                    className="h-4 w-4 accent-[var(--cp-accent)]"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-[var(--cp-border)] px-5 py-3.5">
          <button
            type="button"
            onClick={() => {
              onApplyAndReplan();
              onClose();
            }}
            className="cp-btn-primary w-full rounded-xl py-2.5 text-xs font-semibold"
          >
            Apply & Recalculate Route
          </button>
        </div>
      </div>
    </div>
  );
}
