import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import type { LatLngInput, MissedReplan, OptimizedPlanDTO, PlannedStopDTO } from '@chargepilot/shared';
import { apiFetch } from '../../lib/api';
import { useJourneyStore } from '../../lib/journey-store';
import { formatDuration } from '../../lib/units';
import { formatInr, formatSession } from '../../lib/trip-cost';
import { TripCost } from './TripCost';

interface Props {
  stop?: PlannedStopDTO;
  automatic?: boolean;
  plan: OptimizedPlanDTO;
  variantId: string;
  position: [number, number];
  battery: number;
  simulation?: boolean;
  onPreview: (plan: OptimizedPlanDTO | null) => void;
  onClose: () => void;
  onApply: (plan: OptimizedPlanDTO, soc: number) => void;
}

export function MissedStopPanel({ stop, plan, variantId, position, battery, simulation, automatic, onPreview, onClose, onApply }: Props) {
  const state = useJourneyStore();
  const [soc, setSoc] = useState(battery);
  const [confirmed, setConfirmed] = useState(Boolean(simulation || automatic));
  const [debouncedSoc, setDebouncedSoc] = useState(soc);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSoc(soc), 450);
    return () => clearTimeout(timer);
  }, [soc]);
  const [lng, lat] = position;
  const end = plan.route.coordinates.at(-1)!;
  const destination = state.lastPlan?.destination ?? { lat: end[1], lng: end[0] };
  const origin: LatLngInput = { lat, lng, label: 'Current position' };
  const reserve = Math.min(45, state.enrouteMinSocPct + (state.holidayMode ? 6 : 0));
  const request = {
    variantId, currentLocation: origin, destination, currentSocPct: debouncedSoc,
    missedStationId: stop?.stationId, unavailableStationIds: state.blockedStationIds,
    originalCoordinates: plan.route.coordinates, remainingWaypoints: state.lastPlan?.waypoints ?? [],
    enrouteMinSocPct: reserve, destinationMinSocPct: Math.min(60, state.destinationMinSocPct + (state.holidayMode ? 4 : 0)),
    maxChargeLimitPct: state.maxChargeLimitPct,
    cruisingSpeedKmh: Math.min(130, Math.max(45, state.cruisingSpeedKmh * state.relativeSpeedPct / 100)),
    acOn: state.acOn, ambientTempC: state.ambientTempC, trafficFactor: state.trafficFactor,
    headwindKmh: state.headwindKmh, rainIntensity: state.rainIntensity,
    sohPct: Math.max(50, Math.min(100, 100 - state.batteryDegradationPct)),
  };
  const query = useQuery({
    queryKey: ['missed-stop', request],
    queryFn: ({ signal }) => apiFetch<MissedReplan>('/trips/missed-stop-replan', {
      method: 'POST', body: JSON.stringify(request), signal,
    }),
    enabled: confirmed && debouncedSoc === soc, retry: false, gcTime: 0,
  });
  const result = confirmed && soc === debouncedSoc && !query.isFetching ? query.data : undefined;
  const replacement = result?.plan;
  useEffect(() => {
    onPreview(replacement ?? null);
    return () => onPreview(null);
  }, [onPreview, replacement]);

  function apply() {
    if (!result || !replacement) return;
    useJourneyStore.setState({
      origin, destination, initialSocPct: soc, waypoints: result.remainingWaypoints,
      forcedStationIds: [], optimizationMode: replacement.mode,
      lastPlan: {
        origin, destination, waypoints: result.remainingWaypoints,
        vehicle: state.lastPlan?.vehicle ?? { variantId, label: state.selectedVariantLabel, connectorCodes: [] },
        selectedRouteId: replacement.route.id, selectedPlan: replacement, recovered: true,
        strategies: { fastest: replacement, cheapest: replacement, balanced: replacement },
        alternativeRoutes: [replacement.route],
      },
    });
    onApply(replacement, soc);
  }

  useEffect(() => {
    if (automatic && replacement && result?.verdict !== 'TURN_BACK') apply();
  }, [automatic, result, replacement]);

  return (
    <section className="mt-3 space-y-3 rounded-2xl border border-[var(--cp-accent-border)] bg-[var(--cp-panel)] p-3 text-[13px]">
      <div className="flex justify-between gap-2">
        <strong>{stop ? (simulation ? 'Missed stop simulation' : 'Missed charging stop') + ' · ' + stop.stationName : 'Off route · recalculating from your location'}</strong>
        <button type="button" aria-label="Close missed stop check" onClick={onClose}><X size={18} /></button>
      </div>
      <label className="block font-semibold">
        {simulation ? 'Test battery' : 'Current battery'} · {soc}%
        <input type="range" min={0} max={100} value={soc} className="mt-2 w-full"
          onChange={(e) => setSoc(Number(e.target.value))} />
      </label>
      {!confirmed ? (
        <button type="button" className="cp-btn-primary w-full rounded-xl p-3 font-bold" onClick={() => setConfirmed(true)}>
          Confirm {soc}% and check route
        </button>
      ) : !navigator.onLine || query.isError ? (
        <p role="alert">Unable to check road access. Reconnect and <button className="underline" onClick={() => query.refetch()}>try again</button>.</p>
      ) : !result ? (
        <p role="status">Checking driving distances, battery reserve and charging costs…</p>
      ) : (
        <div aria-live="polite" className="space-y-2">
          <p className="font-bold">{{
            DIRECT: 'Destination reachable without another charge',
            CONTINUE_FORWARD: 'Continue to the next reachable charger',
            TURN_BACK: 'No complete route ahead found. Return via the mapped road.',
            NO_PLAN: 'No complete route verified with your reserve.',
          }[result.verdict]}</p>
          {result.checks.map((check, i) => (
            <div key={i} className="rounded-xl bg-[var(--cp-panel-subtle)] p-2.5">
              <strong>{check.direction === 'AHEAD' ? 'Ahead' : 'Back'} · {check.name}</strong>
              {check.distanceKm != null && <p>{check.distanceKm.toFixed(1)} km · {check.driveMin} min drive</p>}
              <p>{{
                BELOW_RESERVE: `Cannot reach with a ${reserve}% reserve`,
                UNVERIFIED: 'Road access unverified',
                ONWARD_GAP: 'Charger in range, onward route unverified',
                REACHABLE: `In range · conservative arrival ${Math.floor(check.arrivalPct ?? 0)}%`,
              }[check.status]}</p>
              {check.stop && <>
                <p className="font-bold text-[var(--cp-accent)]">Charge to {check.stop.targetDepartureSocPct}% · {formatDuration(check.stop.chargeDurationMin)} · {formatInr(check.stop.estimatedCostInr)}</p>
                <p className="text-xs">{formatSession(check.stop)}</p>
              </>}
            </div>
          ))}
          {replacement ? <>
            <p>Remaining trip · {replacement.totalDistanceKm} km · {formatDuration(replacement.totalJourneyTimeMin)}</p>
            <TripCost plan={replacement} />
            <p className="text-xs text-[var(--cp-text-muted)]">Estimates only. Confirm access and charger availability before relying on this route.</p>
            <button type="button" onClick={apply} className="cp-btn-primary w-full rounded-xl p-3 font-bold">Use updated route</button>
          </> : <p>Check other options or contact roadside assistance. Do not assume a return route is available.</p>}
        </div>
      )}
    </section>
  );
}
