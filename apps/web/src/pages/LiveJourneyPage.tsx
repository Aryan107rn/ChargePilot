import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Flag,
  LocateFixed,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import {
  INDIA_EMERGENCY_NUMBERS,
  type OptimizedPlanDTO,
  type PlannedStopDTO,
  type RecoveryOptionDTO,
  type RecoveryReason,
  type RecoveryResponseDTO,
} from '@chargepilot/shared';
import { measureRoute } from '../lib/route-progress';
import { MissedStopPanel } from '../components/planner/MissedStopPanel';
import { TripCost } from '../components/planner/TripCost';
import { formatInr } from '../lib/trip-cost';
import { apiFetch } from '../lib/api';
import { formatPlace, formatShortPlace } from '../lib/hindi-places';
import { useJourneyStore } from '../lib/journey-store';
import { useLangStore } from '../lib/lang-store';
import { useMapSurfaceStore } from '../lib/map-surface-store';
import {
  enqueueOfflineEvent,
  flushOfflineEvents,
  listOfflineEvents,
  loadOfflineBundle,
  saveOfflineBundle,
} from '../lib/offline-store';

interface MissedStopDirectionOption {
  direction: 'GO_BACK' | 'MOVE_FORWARD';
  stationId: string;
  stationName: string;
  operatorName: string;
  city: string;
  lat: number;
  lng: number;
  distanceKm: number;
  detourKm: number;
  durationMin: number;
  maxPowerKw: number | null;
  currentStatus: string;
  isSimulated: boolean;
  predictedArrivalSocPct: number;
  conservativeArrivalSocPct: number;
  safeAboveReserve: boolean;
  reachable: boolean;
  routeCoordinates: Array<[number, number]>;
}

interface MissedStopDecisionResponse {
  verdict: 'CONTINUE_FORWARD' | 'TURN_BACK' | 'ECO_FORWARD' | 'EMERGENCY';
  headline: string;
  explanation: string;
  currentSocPct: number;
  currentDistanceFromOriginKm: number;
  enrouteMinSocPct: number;
  goBackOption: MissedStopDirectionOption | null;
  moveForwardOption: MissedStopDirectionOption | null;
  emergencyNumbers: { national: string; highway: string; oemRsa: string | null };
}

interface RecoveryTriggerArgs {
  reason: RecoveryReason;
  excludeStationIds?: string[];
  label?: string;
}

export function LiveJourneyPage() {
  const navigate = useNavigate();
  const {
    lastPlan,
    selectedVariantId,
    activeTripId,
    enrouteMinSocPct,
    cruisingSpeedKmh,
    acOn,
    ambientTempC,
    blockedStationIds,
    setLastPlan,
    setSetting,
  } = useJourneyStore();
  const bundle = useMemo(() => loadOfflineBundle(), [lastPlan]);

  const activePlan = lastPlan?.selectedPlan ?? bundle?.plan ?? null;
  const coords = activePlan?.route.coordinates ?? [];
  const lang = useLangStore((s) => s.lang);
  const originLabel = formatShortPlace(lastPlan?.origin.label ?? 'Start', lang);
  const destLabel = formatShortPlace(lastPlan?.destination.label ?? 'Destination', lang);
  const vehicleLabel = lastPlan?.vehicle.label ?? bundle?.vehicleLabel ?? 'Selected EV';
  const variantId = lastPlan?.vehicle.variantId ?? bundle?.variantId ?? selectedVariantId;
  const tripId = activeTripId ?? bundle?.tripId ?? `trip-${Date.now()}`;

  const [socPct, setSocPct] = useState(activePlan?.socTrajectory[0]?.socPct ?? 60);
  const [progressKm, setProgressKm] = useState(0);
  const [followCar, setFollowCar] = useState(true);
  const livePanel = useRef<HTMLElement>(null);
  const [completed, setCompleted] = useState(0);
  const [tracking, setTracking] = useState(() => Boolean(activePlan && navigator.geolocation));
  const [checkingMiss, setCheckingMiss] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [missedPreview, setMissedPreview] = useState<OptimizedPlanDTO | null>(null);
  const [gpsCoord, setGpsCoord] = useState<[number, number] | null>(null);
  const [deviation, setDeviation] = useState<[number, number] | null>(null);
  const [autoFix, setAutoFix] = useState<[number, number] | null>(null);
  const ignoredDeviation = useRef(false);
  const batteryAnchor = useRef<{ along: number; soc: number; point?: [number, number]; offset?: number }>({ along: 0, soc: socPct });
  const [gpsStatus, setGpsStatus] = useState('Finding your position…');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [queuedCount, setQueuedCount] = useState(listOfflineEvents().length);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<RecoveryResponseDTO | null>(null);
  const [decision, setDecision] = useState<MissedStopDecisionResponse | null>(null);
  const [previewOptionId, setPreviewOptionId] = useState<string | null>(null);
  const [offlineSavedAt, setOfflineSavedAt] = useState<string | null>(bundle?.savedAt ?? null);
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [showStops, setShowStops] = useState(false);

  const distance = activePlan?.totalDistanceKm ?? 0;
  const road = useMemo(() => measureRoute(coords, distance), [coords, distance]);
  const currentCoord = useMemo(() => tracking ? gpsCoord : road.at(progressKm), [tracking, gpsCoord, road, progressKm]);
  const destCoord: [number, number] | null = coords.length > 0 ? coords[coords.length - 1]! : null;
  const nextStop = activePlan?.stops[completed] ?? null;
  const passed = !!nextStop && progressKm > nextStop.distanceFromOriginKm + 0.8;
  const missed = !!nextStop && passed && dismissed !== nextStop.stationId;
  const showMiss = checkingMiss || missed || Boolean(tracking && deviation);
  const observed = missedPreview ?? activePlan;
  useEffect(() => {
    if (!tracking || !navigator.geolocation) return;
    let offRoadFixes = 0;
    const id = navigator.geolocation.watchPosition((fix) => {
      if (fix.coords.accuracy > 150) {
        setGpsStatus('Weak GPS signal · waiting for a more precise position');
        return;
      }
      const point: [number, number] = [fix.coords.longitude, fix.coords.latitude];
      const { offset, along } = road.locate(point);
      offRoadFixes = offset >= 1 ? offRoadFixes + 1 : 0;
      if (offset < 1) ignoredDeviation.current = false;
      setDeviation(offRoadFixes >= 2 && !ignoredDeviation.current ? point : null);
      const trajectory = activePlan?.socTrajectory ?? [];
      const spent = trajectory.reduce((sum, p, i) => sum + (i ? Math.max(0, trajectory[i - 1]!.socPct - p.socPct) : 0), 0);
      if (distance > 0 && spent > 0) {
        const previous = batteryAnchor.current;
        const gpsKm = previous.point ? 111.32 * Math.hypot(
          (point[0] - previous.point[0]) * Math.cos(point[1] * Math.PI / 180), point[1] - previous.point[1],
        ) : 0;
        const km = offset < 1 && (previous.offset ?? 0) < 1 ? Math.abs(along - previous.along) : gpsKm;
        if (!previous.point || km >= 0.05) {
          const soc = Math.max(0, previous.soc - km * spent / distance);
          batteryAnchor.current = { along, offset, point, soc };
          setSocPct(Math.round(soc));
        }
      }
      if (offset < 1) setProgressKm(along);
      setGpsCoord(point);
      setGpsStatus(offset >= 1 ? 'Off route · progress paused' : `Live GPS · ±${Math.round(fix.coords.accuracy)} m`);
    }, (error) => {
      if (error.code !== 1) {
        setGpsStatus('GPS signal lost · waiting for a new position');
        return;
      }
      setTracking(false);
      setGpsCoord(null);
      setStatusMsg('Location access denied. Allow location in your browser or use the progress slider.');
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [tracking, road, activePlan, distance]);

  useEffect(() => {
    if (!tracking || (!deviation && !missed) || !gpsCoord) { setAutoFix(null); return; }
    setAutoFix(prev => prev && Math.hypot((gpsCoord[0]-prev[0])*Math.cos(gpsCoord[1]*Math.PI/180), gpsCoord[1]-prev[1])*111 < 1 ? prev : gpsCoord);
  }, [gpsCoord, tracking, deviation, missed]);

  useEffect(() => {
    if (showMiss) {
      livePanel.current?.scrollTo({ top: 0 });
      setRecovery(null);
      setDecision(null);
      setPreviewOptionId(null);
    }
  }, [showMiss]);

  const previewedOption: RecoveryOptionDTO | null =
    recovery?.options.find((opt) => opt.optionId === previewOptionId) ?? null;

  const setSurface = useMapSurfaceStore((s) => s.setSurface);
  const resetLiveOverlays = useMapSurfaceStore((s) => s.resetLiveOverlays);

  const displayedPlan: OptimizedPlanDTO | null = previewedOption?.plan ?? observed;
  const displayedCoords = displayedPlan?.route.coordinates ?? coords;
  const displayedStops = displayedPlan?.stops ?? [];
  const followVehicle = Boolean(tracking && gpsCoord && followCar && !decision && !previewedOption && !showMiss);

  useEffect(() => {
    setSurface({ livePosition: currentCoord, followVehicle });
  }, [currentCoord, followVehicle, setSurface]);

  useEffect(() => {
    setSurface({
      coordinates: displayedCoords,
      stops: displayedStops,
      alternativeRoutes: [],
      selectedRouteId: displayedPlan?.route.id ?? null,
      onSelectRoute: undefined, onSelectStation: undefined, onMapClickAddPin: undefined,
      addPinMode: false, allStations: [], showChargersLayer: false, focusCenter: null,
      alternativeRoutePlans: [],
      startSocPct: socPct,
      arrivalSocPct: displayedPlan?.predictedArrivalSocPct ?? null,
      goBackRoute: decision?.goBackOption?.routeCoordinates ?? null,
      moveForwardRoute: decision?.moveForwardOption?.routeCoordinates ?? null,
      goBackSafe: decision?.goBackOption?.safeAboveReserve ?? true,
      moveForwardSafe: decision?.moveForwardOption?.safeAboveReserve ?? true,
      panelOpen: true,
      bottomInsetPx: 48,
    });
  }, [
    displayedCoords,
    displayedStops,
    displayedPlan?.predictedArrivalSocPct,
    socPct,
    decision,
    setSurface,
  ]);

  useEffect(() => {
    return () => {
      resetLiveOverlays();
    };
  }, [resetLiveOverlays]);

  const recoverMutation = useMutation({
    mutationFn: async ({ reason, excludeStationIds = [] }: RecoveryTriggerArgs) => {
      if (!currentCoord || !destCoord || !variantId) {
        throw new Error('Plan a trip first before running recovery.');
      }

      const unavailableIds = Array.from(
        new Set([
          ...blockedStationIds,
          ...excludeStationIds,
          ...(reason === 'STATION_UNAVAILABLE' && nextStop && excludeStationIds.length === 0
            ? [nextStop.stationId]
            : []),
        ]),
      );

      const recoverPromise = apiFetch<RecoveryResponseDTO>('/trips/recover', {
        method: 'POST',
        body: JSON.stringify({
          variantId,
          currentLocation: { lat: currentCoord[1], lng: currentCoord[0] },
          destination: { lat: destCoord[1], lng: destCoord[0] },
          currentSocPct: socPct,
          enrouteMinSocPct,
          cruisingSpeedKmh,
          acOn,
          ambientTempC,
          reason,
          unavailableStationIds: unavailableIds,
        }),
      });

      const shouldRunDecision =
        (reason === 'STATION_UNAVAILABLE' ||
          reason === 'HIGH_CONSUMPTION') &&
        activePlan &&
        activePlan.route.coordinates.length >= 2;

      const decisionPromise = shouldRunDecision
        ? apiFetch<MissedStopDecisionResponse>('/trips/missed-stop-decision', {
            method: 'POST',
            body: JSON.stringify({
              variantId,
              currentLat: currentCoord[1],
              currentLng: currentCoord[0],
              currentSocPct: socPct,
              enrouteMinSocPct,
              cruisingSpeedKmh,
              acOn,
              ambientTempC,
              route: activePlan.route,
              blockedStationIds: unavailableIds,
            }),
          }).catch(() => null)
        : Promise.resolve(null);

      const [recoverRes, decisionRes] = await Promise.all([recoverPromise, decisionPromise]);
      return { recoverRes, decisionRes };
    },
    onSuccess: ({ recoverRes, decisionRes }, vars) => {
      setRecovery(recoverRes);
      setDecision(decisionRes);
      setPreviewOptionId(recoverRes.options[0]?.optionId ?? null);
      const label = vars.label ?? recoverRes.status.replace(/_/g, ' ');
      setStatusMsg(
        recoverRes.options.length > 0
          ? `Backup ready (${label}): ${recoverRes.options.length} safe option(s)`
          : `Backup check (${label}): ${recoverRes.status.replace(/_/g, ' ')}`,
      );
    },
    onError: (err) =>
      setStatusMsg(err instanceof Error ? err.message : 'Unable to reach recovery service.'),
  });

  function saveCurrentPlanOffline(planToSave: OptimizedPlanDTO, message?: string) {
    if (!variantId) return;
    const savedAt = new Date().toISOString();
    saveOfflineBundle({
      tripId,
      savedAt,
      vehicleLabel,
      variantId,
      plan: planToSave,
      emergencyNumbers: {
        national: INDIA_EMERGENCY_NUMBERS.nationalEmergency,
        highway: INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline,
      },
    });
    setOfflineSavedAt(savedAt);
    setStatusMsg(message ?? 'Saved offline for low-signal highways.');
  }

  function applyRecoveryOption(option: RecoveryOptionDTO) {
    if (lastPlan) {
      setLastPlan({ ...lastPlan, selectedPlan: option.plan });
    }
    if (option.strategy === 'ECO_RESCUE') {
      setSetting('cruisingSpeedKmh', option.recommendedSpeedKmh);
      setSetting('acOn', option.acRecommended);
    }
    saveCurrentPlanOffline(option.plan, `Applied "${option.rankLabel}"`);
    setCompleted(0);
    setProgressKm(0);
    setGpsCoord(null);
    setPreviewOptionId(null);
    setRecovery(null);
    setDecision(null);
  }

  function clearRecoveryPreview() {
    setPreviewOptionId(null);
    setRecovery(null);
    setDecision(null);
    setStatusMsg(null);
  }

  function useBrowserGps() {
    if (!navigator.geolocation) {
      setStatusMsg('GPS not supported in this browser.');
      return;
    }
    setGpsCoord(null);
    setStatusMsg(null);
    setGpsStatus('Finding your position…');
    setTracking((v) => !v);
  }

  async function copyCurrentCoordinates() {
    if (!currentCoord) return;
    const text = `EV Location: ${currentCoord[1].toFixed(5)}, ${currentCoord[0].toFixed(5)} (Battery: ${socPct}%)`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCoords(true);
      window.setTimeout(() => setCopiedCoords(false), 2400);
    } catch {
      setStatusMsg(text);
    }
  }

  async function sendEvent(eventType: 'SOC_UPDATED' | 'TRIP_ENDED') {
    if (!currentCoord) return;
    const event = {
      clientEventId: crypto.randomUUID(),
      eventType,
      lat: currentCoord[1],
      lng: currentCoord[0],
      socPct,
      recordedAt: new Date().toISOString(),
      payload:
        eventType === 'TRIP_ENDED' && activePlan
          ? {
              originLabel: lastPlan?.origin.label ?? originLabel,
              destinationLabel: lastPlan?.destination.label ?? destLabel,
              measurementsEstimated: true,
              actualDistanceKm: activePlan.totalDistanceKm,
              predictedEnergyKwh: activePlan.totalEnergyKwh,
              actualEnergyKwh: activePlan.totalEnergyKwh,
              chargingSessionCount: activePlan.stops.length,
              totalChargeTimeMin: activePlan.totalChargeTimeMin,
              predictedCostInr: activePlan.totalChargingCostInr,
              actualCostInr: activePlan.totalChargingCostInr,
            }
          : undefined,
    };

    if (isOffline) {
      const count = enqueueOfflineEvent(tripId, event);
      setQueuedCount(count);
      setStatusMsg(`Offline: queued (${count})`);
      return;
    }

    try {
      await apiFetch(`/trips/${tripId}/events`, {
        method: 'POST',
        body: JSON.stringify(event),
      });
      setStatusMsg(eventType === 'TRIP_ENDED' ? 'Trip saved. Energy and costs are estimates.' : 'Battery updated.');
      if (eventType === 'TRIP_ENDED') navigate('/analytics');
    } catch {
      const count = enqueueOfflineEvent(tripId, event);
      setQueuedCount(count);
      setStatusMsg(`Offline — queued (${count})`);
    }
  }

  function handleUseStopBackup(stop: PlannedStopDTO) {
    recoverMutation.mutate({
      reason: 'STATION_UNAVAILABLE',
      excludeStationIds: [stop.stationId],
      label: `replacing ${stop.stationName}`,
    });
  }

  if (!activePlan) {
    return (
      <div className="pointer-events-auto flex h-screen flex-col items-center justify-center px-4 text-center">
        <BatteryCharging className="h-10 w-10 text-[var(--cp-accent)]" />
        <h1 className="mt-4 text-xl font-semibold text-[var(--cp-text)]">No active trip</h1>
        <p className="mt-1.5 max-w-sm text-sm text-[var(--cp-text-muted)]">
          Plan a route first and tap <strong>Drive</strong> for live tracking and backup plans.
        </p>
        <Link
          to="/"
          className="cp-btn-primary mt-5 inline-flex rounded-xl px-5 py-2.5 text-xs font-semibold"
        >
          Open Planner
        </Link>
      </div>
    );
  }

  const emergencyOemPhone =
    recovery?.emergencyInfo.oemRsaPhone ?? decision?.emergencyNumbers.oemRsa ?? null;

  return (
    <div className="pointer-events-none relative h-screen w-full overflow-hidden">
      {/* Minimal Floating Top-Right Action Pills (cleared left of global ≡ menu button) */}
      <div className="pointer-events-none absolute right-16 top-3 z-20 flex flex-wrap items-center justify-end gap-1.5">
        {previewedOption && (
          <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--cp-accent-border)] bg-[var(--cp-panel)]/92 px-3 py-1.5 text-[11px] font-semibold text-[var(--cp-accent)] shadow-sm backdrop-blur">
            <ShieldAlert className="h-3.5 w-3.5" />
            Preview: {previewedOption.rankLabel}
          </div>
        )}
        <button
          type="button"
          onClick={useBrowserGps}
          className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-[var(--cp-border)] bg-[var(--cp-panel)]/90 px-3 py-1.5 text-[11px] font-medium text-[var(--cp-text)] shadow-sm backdrop-blur hover:border-[var(--cp-accent-border)]"
        >
          <LocateFixed className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
          {tracking ? 'Stop GPS' : 'Start GPS'}
        </button>
        <button
          type="button"
          onClick={() => saveCurrentPlanOffline(activePlan)}
          title={offlineSavedAt ? `Saved ${new Date(offlineSavedAt).toLocaleTimeString()}` : 'Save offline'}
          className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-[var(--cp-border)] bg-[var(--cp-panel)]/90 px-3 py-1.5 text-[11px] font-medium text-[var(--cp-text)] shadow-sm backdrop-blur hover:border-[var(--cp-accent-border)]"
        >
          <Download className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
          {offlineSavedAt ? 'Saved' : 'Save Offline'}
        </button>
        <button
          type="button"
          onClick={() => setIsOffline((v) => !v)}
          className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-[var(--cp-border)] bg-[var(--cp-panel)]/90 px-3 py-1.5 text-[11px] font-medium text-[var(--cp-text)] shadow-sm backdrop-blur"
        >
          {isOffline ? (
            <WifiOff className="h-3.5 w-3.5 text-[var(--cp-err)]" />
          ) : (
            <Wifi className="h-3.5 w-3.5 text-[var(--cp-ok)]" />
          )}
          {isOffline ? 'Offline' : 'Online'}
        </button>
        {queuedCount > 0 && (
          <button
            type="button"
            onClick={async () => {
              const res = await flushOfflineEvents();
              setQueuedCount(res.remaining);
              setStatusMsg(`Synced ${res.synced} update(s).`);
            }}
            className="cp-btn-primary pointer-events-auto inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold shadow-sm"
          >
            <RefreshCw className="h-3 w-3" />
            Sync {queuedCount}
          </button>
        )}
        <button
          type="button"
          onClick={() => void sendEvent('TRIP_ENDED')}
          className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] px-3 py-1.5 text-[11px] font-semibold text-[var(--cp-accent)] shadow-sm backdrop-blur"
        >
          <Flag className="h-3.5 w-3.5" />
          End Trip
        </button>
      </div>

      {/* Single Clean Floating Left Sheet */}
      <aside ref={livePanel} className="pointer-events-auto cp-panel cp-scroll absolute bottom-3 left-3 z-30 block max-h-[62dvh] w-[min(372px,calc(100%-1.5rem))] overflow-y-auto rounded-2xl p-4 md:bottom-auto md:top-3 md:max-h-[calc(100%-1.5rem)]">
        {/* Route Header (Hindi names) */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold text-[var(--cp-text)]">
              {originLabel} → {destLabel}
            </h1>
            <p className="mt-0.5 truncate text-[11px] text-[var(--cp-text-muted)]">
              {vehicleLabel} · {Math.round(activePlan.totalDistanceKm)} km
            </p>
            {lastPlan?.recovered && <p className="mt-1 text-xs text-[var(--cp-accent)]">
              Updated itinerary · {Math.round(activePlan.totalJourneyTimeMin)} min · {formatInr(activePlan.totalChargingCostInr)} charging · arrive at {Math.round(activePlan.predictedArrivalSocPct)}%
            </p>}
            {tracking && gpsCoord && <button type="button" aria-pressed={followVehicle}
              className="cp-action mt-2" onClick={() => setFollowCar(!followCar)}>
              <LocateFixed size={15} /> {followCar ? 'Show whole route' : 'Follow my car'}
            </button>}
          </div>
          {!showMiss && (recovery || decision) && (
            <button
              type="button"
              onClick={clearRecoveryPreview}
              aria-label="Clear backup preview"
              className="rounded-lg border border-[var(--cp-border)] p-1 text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {statusMsg && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] px-3 py-1.5 text-[11px] text-[var(--cp-accent)]">
            <span className="truncate">{statusMsg}</span>
            <button type="button" onClick={() => setStatusMsg(null)} aria-label="Dismiss">
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {showMiss && currentCoord && (nextStop || deviation) && (
          <>
            <p role="status" className="mt-3 text-[13px] font-semibold text-[var(--cp-warn)]">
              {deviation ? 'You left the planned road.' : passed ? 'You passed a planned charger.' : 'Check your position and battery before recalculating.'}
              {gpsCoord ? ' Using GPS position.' : ' Using manual route position.'}
            </p>
            <MissedStopPanel key={String(autoFix) + (deviation ? 'off-road' : nextStop?.stationId)} plan={activePlan} stop={deviation ? undefined : nextStop ?? undefined}
              variantId={variantId} position={autoFix ?? currentCoord} automatic={Boolean(autoFix)} battery={socPct} onPreview={setMissedPreview}
              onClose={() => { setCheckingMiss(false); setDismissed(nextStop?.stationId ?? null); ignoredDeviation.current = true; setDeviation(null); setAutoFix(null); }}
              onApply={(updated, currentSoc) => {
                setCompleted(0);
                setCheckingMiss(false);
                setDismissed(null);
                batteryAnchor.current = { along: 0, soc: currentSoc };
                setDeviation(null);
                setAutoFix(null);
                setSocPct(currentSoc);
                setProgressKm(0);
                saveCurrentPlanOffline(updated, 'Remaining route updated.');
              }} />
          </>
        )}

        {!showMiss && nextStop && (
          <button type="button" className="cp-action mt-2" onClick={() => {
            setCompleted((n) => n + 1);
            setDismissed(null);
            setStatusMsg('Stop completed. Enter your actual battery level.');
          }}>Mark {nextStop.stationName} charged</button>
        )}

        {/* Battery & Next Stop */}
        <div className="mt-3.5 rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-canvas)]/70 p-3.5">
          <div className="flex items-end justify-between gap-3">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-[var(--cp-text-muted)]">
                {tracking ? 'Estimated battery' : 'Battery'}
              </span>
              <p className="font-mono text-3xl font-bold leading-none text-[var(--cp-accent)]">
                {socPct}%
              </p>
            </div>
            <div className="min-w-0 text-right text-[11px]">
              <span className="text-[var(--cp-text-muted)]">Next stop</span>
              <p className="truncate font-semibold text-[var(--cp-text)]">
                {missedPreview ? (missedPreview.stops[0]?.stationName ?? 'Direct drive') : nextStop?.stationName ?? 'Direct drive'}
              </p>
              {nextStop && !missedPreview && (
                <p className="text-[10px] text-[var(--cp-text-muted)]">
                  {formatPlace(nextStop.city, lang)} · Arr ~{Math.round(nextStop.predictedArrivalSocPct)}%
                  <br />Charge {nextStop.chargeDurationMin} min · {formatInr(nextStop.estimatedCostInr)}
                </p>
              )}
            </div>
          </div>

          <input
            disabled={showMiss}
            type="range"
            min={0}
            max={100}
            value={socPct}
            onChange={(e) => {
              const soc = Number(e.target.value);
              batteryAnchor.current = { ...batteryAnchor.current, soc };
              setSocPct(soc);
            }}
            aria-label="Battery percentage"
            className="mt-3 w-full accent-[var(--cp-accent)]"
          />

          <div className="mt-2 flex items-center justify-between text-[10px] text-[var(--cp-text-muted)]">
            <span>{tracking ? gpsStatus : 'Manual position · drag to update'}</span>
            <span className="font-mono">
              {progressKm.toFixed(1)} / {distance} km
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={distance}
            step={0.1}
            disabled={tracking}
            value={progressKm}
            onChange={(e) => {
              setGpsCoord(null);
              setTracking(false);
              setProgressKm(Number(e.target.value));
              setDismissed(null);
            }}
            aria-label="Route progress"
            className="mt-1 w-full accent-[var(--cp-accent)]"
          />

          <button
            type="button"
            disabled={showMiss}
            onClick={() => void sendEvent('SOC_UPDATED')}
            className="cp-btn-primary mt-3 w-full rounded-xl py-2 text-xs font-semibold"
          >
            Update Battery
          </button>
        </div>

        {/* Backup Plan Quick Triggers */}
        <div className="mt-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--cp-text)]">
            <ShieldAlert className="h-4 w-4 text-[var(--cp-accent)]" />
            Backup Plan
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {(
              [
                ['MISSED_STOP', 'Missed a stop'],
                ['STATION_UNAVAILABLE', 'Charger down'],
                ['HIGH_CONSUMPTION', 'Battery low'],
                ['ROUTE_DEVIATION', 'Wrong turn'],
              ] as Array<[RecoveryReason, string]>
            ).map(([reason, label]) => (
              <button
                key={reason}
                type="button"
                disabled={recoverMutation.isPending || (reason === 'MISSED_STOP' && !nextStop)}
                onClick={() => {
                  if (reason === 'MISSED_STOP') {
                    setCheckingMiss(true);
                    return;
                  }
                  setCheckingMiss(false);
                  setDismissed(nextStop?.stationId ?? null);
                  recoverMutation.mutate({ reason, label });
                }}
                className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-2 text-[11px] font-medium text-[var(--cp-text)] transition hover:border-[var(--cp-accent-border)] disabled:opacity-60"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {recoverMutation.isPending && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel-subtle)] px-3 py-2 text-[11px] text-[var(--cp-text-muted)]">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-[var(--cp-accent)]" />
            Finding safest backup route...
          </div>
        )}

        {/* Go Back vs Move Forward Decision */}
        {!showMiss && decision && (
          <div className="mt-3 space-y-2 border-t border-[var(--cp-border)] pt-3 text-[11px]">
            <div
              className={`rounded-xl border p-2.5 ${
                decision.verdict === 'EMERGENCY'
                  ? 'border-[var(--cp-err)]/40 bg-[var(--cp-err-soft)]'
                  : decision.verdict === 'ECO_FORWARD' || decision.verdict === 'TURN_BACK'
                    ? 'border-[var(--cp-warn)]/45 bg-[var(--cp-warn-soft)]'
                    : 'border-[var(--cp-ok)]/40 bg-[var(--cp-ok-soft)]'
              }`}
            >
              <p className="font-semibold text-[var(--cp-text)]">{decision.headline}</p>
              <p className="mt-0.5 text-[var(--cp-text-muted)]">{decision.explanation}</p>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {decision.goBackOption && (
                <div className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] p-2">
                  <div className="flex items-center justify-between font-semibold text-[var(--cp-text)]">
                    <span className="inline-flex items-center gap-0.5">
                      <ArrowLeft className="h-3 w-3 text-[var(--cp-warn)]" /> Back
                    </span>
                    <span
                      className={
                        decision.goBackOption.safeAboveReserve
                          ? 'text-[var(--cp-ok)]'
                          : 'text-[var(--cp-err)]'
                      }
                    >
                      {Math.round(decision.goBackOption.predictedArrivalSocPct)}%
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[10px] text-[var(--cp-text-muted)]">
                    {decision.goBackOption.stationName}
                  </p>
                  <p className="text-[10px] text-[var(--cp-text-subtle)]">
                    {decision.goBackOption.distanceKm.toFixed(1)} km · ~{Math.round(decision.goBackOption.durationMin)}m
                  </p>
                </div>
              )}
              {decision.moveForwardOption && (
                <div className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] p-2">
                  <div className="flex items-center justify-between font-semibold text-[var(--cp-text)]">
                    <span className="inline-flex items-center gap-0.5">
                      Next <ArrowRight className="h-3 w-3 text-[var(--cp-ok)]" />
                    </span>
                    <span
                      className={
                        decision.moveForwardOption.safeAboveReserve
                          ? 'text-[var(--cp-ok)]'
                          : 'text-[var(--cp-err)]'
                      }
                    >
                      {Math.round(decision.moveForwardOption.predictedArrivalSocPct)}%
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[10px] text-[var(--cp-text-muted)]">
                    {decision.moveForwardOption.stationName}
                  </p>
                  <p className="text-[10px] text-[var(--cp-text-subtle)]">
                    {decision.moveForwardOption.distanceKm.toFixed(1)} km · ~{Math.round(decision.moveForwardOption.durationMin)}m
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Recovery Options */}
        {!showMiss && recovery && (
          <div className="mt-3 space-y-2 border-t border-[var(--cp-border)] pt-3 text-[11px]">
            <div
              className={`rounded-xl border p-2.5 ${
                recovery.status === 'EMERGENCY_NO_STATION'
                  ? 'border-[var(--cp-err)]/50 bg-[var(--cp-err-soft)] text-[var(--cp-err)]'
                  : recovery.status === 'ECO_RESCUE_REQUIRED'
                    ? 'border-[var(--cp-warn)]/50 bg-[var(--cp-warn-soft)] text-[var(--cp-warn)]'
                    : 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-text)]'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Safe reach: {recovery.conservativeReachableKm} km
              </div>
              <p className="mt-0.5 text-[10px] text-[var(--cp-text-muted)]">
                {recovery.emergencyInfo.message}
              </p>
            </div>

            {recovery.options.map((opt) => {
              const isSelected = previewOptionId === opt.optionId;
              return (
                <div
                  key={opt.optionId}
                  className={`rounded-xl border p-2.5 ${
                    isSelected
                      ? 'border-[var(--cp-accent)] bg-[var(--cp-accent-soft)]/45'
                      : 'border-[var(--cp-border)] bg-[var(--cp-canvas)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--cp-accent)]">{opt.rankLabel}</span>
                    <button
                      type="button"
                      onClick={() => setPreviewOptionId(opt.optionId)}
                      className="rounded-md border border-[var(--cp-border)] bg-[var(--cp-panel)] px-1.5 py-0.5 text-[10px] text-[var(--cp-text)]"
                    >
                      {isSelected ? 'On Map' : 'Preview'}
                    </button>
                  </div>
                  <p className="mt-1 text-[10px] text-[var(--cp-text-muted)]">
                    {Math.round(opt.plan.totalJourneyTimeMin)} min · {opt.plan.stops.length} stop(s) · {opt.plan.totalChargeTimeMin} min charging · {formatInr(opt.plan.totalChargingCostInr)} · Dest {Math.round(opt.plan.predictedArrivalSocPct)}%
                  </p>
                  <button
                    type="button"
                    onClick={() => applyRecoveryOption(opt)}
                    className="cp-btn-primary mt-2 inline-flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    Apply Backup Plan
                  </button>
                </div>
              );
            })}

            {/* Compact Emergency Bar */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel-subtle)] p-2.5 text-[10px]">
              <PhoneCall className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
              <a href={`tel:${INDIA_EMERGENCY_NUMBERS.nationalEmergency}`} className="font-semibold text-[var(--cp-text)] hover:underline">
                {INDIA_EMERGENCY_NUMBERS.nationalEmergency}
              </a>
              <a href={`tel:${INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline}`} className="font-semibold text-[var(--cp-text)] hover:underline">
                NHAI {INDIA_EMERGENCY_NUMBERS.nhaiHighwayHelpline}
              </a>
              {emergencyOemPhone && (
                <a href={`tel:${emergencyOemPhone}`} className="font-semibold text-[var(--cp-accent)] hover:underline">
                  RSA {emergencyOemPhone}
                </a>
              )}
              <button
                type="button"
                onClick={() => void copyCurrentCoordinates()}
                className="ml-auto inline-flex items-center gap-1 rounded-md border border-[var(--cp-border)] bg-[var(--cp-panel)] px-1.5 py-0.5 text-[10px] text-[var(--cp-text)]"
              >
                {copiedCoords ? <CheckCircle2 className="h-3 w-3 text-[var(--cp-ok)]" /> : <Copy className="h-3 w-3" />}
                {copiedCoords ? 'Copied' : 'GPS'}
              </button>
            </div>
          </div>
        )}

        {/* Collapsible Planned Stops & Backup Chargers */}
        {activePlan.stops.length > 0 && (
          <div className="mt-3 border-t border-[var(--cp-border)] pt-3">
            <button
              type="button"
              onClick={() => setShowStops((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-medium text-[var(--cp-text)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
                Stops &amp; backups ({displayedStops.length})
              </span>
              {showStops ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            <TripCost plan={displayedPlan ?? activePlan} />
            {showStops && (
              <div className="mt-2 space-y-2">
                {displayedStops.map((stop, idx) => (
                  <div
                    key={stop.stationId}
                    className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] p-2.5 text-[11px]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[var(--cp-text)]">
                          {idx + 1}. {stop.stationName}
                        </p>
                        <p className="text-[10px] text-[var(--cp-text-muted)]">
                          {formatPlace(stop.city, lang)} · {Math.round(stop.chargeDurationMin)} min · Arr{' '}
                          {Math.round(stop.predictedArrivalSocPct)}% · {formatInr(stop.estimatedCostInr)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={recoverMutation.isPending}
                        onClick={() => handleUseStopBackup(stop)}
                        className="shrink-0 rounded-lg border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] px-2 py-1 text-[10px] font-semibold text-[var(--cp-accent)]"
                      >
                        Backup
                      </button>
                    </div>
                    {stop.backupStation && (
                      <p className="mt-1.5 border-t border-[var(--cp-border)] pt-1.5 text-[10px] text-[var(--cp-text-muted)]">
                        Backup: <strong className="text-[var(--cp-text)]">{stop.backupStation.stationName}</strong> ({formatPlace(stop.backupStation.city, lang)})
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
