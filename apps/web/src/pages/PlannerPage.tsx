import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Ban,
  BatteryCharging,
  Bookmark,
  Check,
  Clock,
  Crosshair,
  GripVertical,
  Heart,
  Home,
  Info,
  MapPinPlus,
  Navigation,
  Plus,
  Map as MapIcon,
  LoaderCircle,
  Share2,
  SlidersHorizontal,
  Snowflake,
  Table2,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { VehicleImage } from '../components/VehicleImage';
import type { UserVehicleDTO } from '@chargepilot/shared';
import { CoveredCar } from '../components/CoveredCar';
import type { PlannerVehicle, LatLngInput, OptimizationMode, OptimizedPlanDTO, PlannedStopDTO } from '@chargepilot/shared';
import { ChargePilotLogo } from '../components/ChargePilotLogo';
import { LocationAutocomplete } from '../components/LocationAutocomplete';
import { useMapSurfaceStore } from '../lib/map-surface-store';
import { RouteProfileStrip } from '../components/RouteProfileStrip';
import { ChargerDetailSheet } from '../components/planner/ChargerDetailSheet';
import { ChargersAlongRouteDrawer } from '../components/planner/ChargersAlongRouteDrawer';
import { PlanOptionsModal } from '../components/planner/PlanOptionsModal';
import { PlanTableOverlay } from '../components/planner/PlanTableOverlay';
import { SavedPlansModal } from '../components/planner/SavedPlansModal';
import { SettingsDrawer } from '../components/planner/SettingsDrawer';
import { MissedStopPanel } from '../components/planner/MissedStopPanel';
import { TravelStrategy } from '../components/planner/TravelStrategy';
import { RouteChoices } from '../components/planner/RouteChoices';
import { measureRoute } from '../lib/route-progress';
import { chooseRoute, type TripResponse } from '../lib/route-choices';
import { TripCost } from '../components/planner/TripCost';
import { formatInr, formatSession } from '../lib/trip-cost';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../lib/auth-store';
import {
  useJourneyStore,
  type MapCorridorStation,
  type SavedPlan,
} from '../lib/journey-store';
import {
  formatClockTime,
  formatDistance,
  formatDuration,
  getDayOffset,
} from '../lib/units';

type LeftView = 'DESTINATIONS' | 'ROUTES' | 'PLAN';

const CUSTOM_STATIONS_KEY = 'chargepilot-custom-stations';
let recentPlan: { body: string; expires: number; result: TripResponse } | undefined;

function loadCustomStations(): MapCorridorStation[] {
  try {
    const raw = localStorage.getItem(CUSTOM_STATIONS_KEY);
    return raw ? (JSON.parse(raw) as MapCorridorStation[]) : [];
  } catch {
    return [];
  }
}

export function PlannerPage() {
  const navigate = useNavigate();
  const userId = useAuthStore(state => state.user?.id);
  const garage = useQuery({
    queryKey: ['garage', userId],
    queryFn: () => apiFetch<{ vehicles: UserVehicleDTO[] }>('/garage'),
    enabled: Boolean(userId),
  });
  const s = useJourneyStore();

  const [leftView, setLeftView] = useState<LeftView>('DESTINATIONS');
  const [collapsed, setCollapsed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [planTableOpen, setPlanTableOpen] = useState(false);
  const [chargersOpen, setChargersOpen] = useState(false);
  const [selectedStation, setSelectedStation] = useState<MapCorridorStation | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [dragWpIdx, setDragWpIdx] = useState<number | null>(null);
  const [focusCenter, setFocusCenter] = useState<[number, number] | null>(null);

  const [addPinMode, setAddPinMode] = useState(false);
  const [customStations, setCustomStations] = useState<MapCorridorStation[]>(loadCustomStations);
  const [pendingPin, setPendingPin] = useState<{ lat: number; lng: number } | null>(null);
  const [newPinName, setNewPinName] = useState('');
  const [newPinKw, setNewPinKw] = useState(60);

  const [missedSim, setMissedSim] = useState<{
    stop: PlannedStopDTO;
    lat: number;
    lng: number;
    socPct: number;
  } | null>(null);
  const [missedPreview, setMissedPreview] = useState<OptimizedPlanDTO | null>(null);

  const vehiclesQuery = useQuery({
    queryKey: ['planner-vehicles'],
    queryFn: () => apiFetch<{ vehicles: PlannerVehicle[] }>('/catalog/vehicles'),
  });

  useEffect(() => {
    if (s.selectedVariantId) return;
    const vehicles = vehiclesQuery.data?.vehicles;
    const defaultVehicle = vehicles?.find((v) => v.variantId === 'india-2026:ev-in-009') ?? vehicles?.[0];
    if (defaultVehicle) s.setVehicle(defaultVehicle.variantId, defaultVehicle.label);
  }, [s.selectedVariantId, vehiclesQuery.data, s.setVehicle]);

  const selectedVehicle = vehiclesQuery.data?.vehicles.find((v) => v.variantId === s.selectedVariantId);
  const effectiveReservePct = Math.min(45, s.enrouteMinSocPct + (s.holidayMode ? 6 : 0));
  const planMutation = useMutation({
    // Planning is read-only. Retry a dropped network connection once.
    retry: (attempt, error) => attempt === 0 && error instanceof TypeError,
    retryDelay: 300,
    mutationFn: (opts?: {
      includeReferenceHubs?: boolean;
      o?: LatLngInput | null;
      d?: LatLngInput | null;
      wps?: LatLngInput[];
      routeId?: string;
      blocked?: string[];
      forced?: string[];
      mode?: OptimizationMode;
    }) => {
      const state = useJourneyStore.getState();
      const speed = Math.min(
        130,
        Math.max(45, Math.round(state.cruisingSpeedKmh * (state.relativeSpeedPct / 100))),
      );
      const reserve = Math.min(45, state.enrouteMinSocPct + (state.holidayMode ? 6 : 0));
      const destReserve = Math.min(60, state.destinationMinSocPct + (state.holidayMode ? 4 : 0));
      const body = JSON.stringify({
          origin: opts?.o ?? state.origin,
          destination: opts?.d ?? state.destination,
          waypoints: opts?.wps ?? state.waypoints,
          variantId: state.selectedVariantId,
          initialSocPct: state.initialSocPct,
          enrouteMinSocPct: reserve,
          destinationMinSocPct: destReserve,
          optimizationMode: opts?.mode ?? state.optimizationMode,
          // Older persisted browser state used the optimization labels here.
          // Normalize at the API boundary so an upgrade never makes planning fail.
          stopPreference: (['OPTIMAL', 'FEWER', 'FEWEST'] as const).includes(state.stopPreference as never)
            ? state.stopPreference
            : 'OPTIMAL',
          maxChargeLimitPct: state.maxChargeLimitPct,
          minPowerKw: state.minPowerKw,
          preferredNetworks: state.preferredNetworks,
          avoidedNetworks: state.avoidedNetworks,
          forcedStationIds: opts?.forced ?? state.forcedStationIds,
          avoidTolls: state.avoidTolls,
          avoidHighways: state.avoidHighways,
          routeId: opts?.routeId ?? (leftView === 'PLAN' && !opts?.o ? state.lastPlan?.selectedRouteId : undefined),
          departureTimeIso: state.departureTimeIso,
          cruisingSpeedKmh: speed,
          acOn: state.acOn,
          ambientTempC: state.ambientTempC,
          trafficFactor: state.trafficFactor,
          headwindKmh: state.headwindKmh,
          rainIntensity: (['NONE', 'LIGHT', 'HEAVY'] as const).includes(state.rainIntensity as never)
            ? state.rainIntensity
            : 'NONE',
          sohPct: Math.max(50, Math.min(100, 100 - state.batteryDegradationPct)),
          blockedStationIds: opts?.blocked ?? state.blockedStationIds,
          useLiveIndiaStations: state.useLiveIndiaStations,
          includeReferenceHubs: opts?.includeReferenceHubs ?? state.lastPlan?.usedReferenceHubs ?? false,
        });
      if (recentPlan?.body === body && recentPlan.expires > Date.now()) {
        return Promise.resolve(recentPlan.result);
      }
      return apiFetch<TripResponse>('/trips/plan', { method: 'POST', body }).then(result => {
        if (result.selectedPlan.feasible && result.selectedPlan.route.provider === 'OSRM_OSM') {
          recentPlan = { body, result, expires: Date.now() + 60_000 };
        }
        return result;
      });
    },
    onSuccess: (data, opts) => {
      const { otherRouteChoices: _choices, ...current } = data;
      s.setSetting('optimizationMode', current.selectedPlan.mode);
      s.setLastPlan(current);
      setPlanTableOpen(false);
      setSelectedStation(null);
      setFormError(null);
      setMissedSim(null);
      setMissedPreview(null);
      setCollapsed(false);
      const requestedRoad = opts?.routeId ?? (leftView === 'PLAN' && !opts?.o ? s.lastPlan?.selectedRouteId : undefined);
      const previousRoad = s.lastPlan?.alternativeRoutes.find((r) => r.id === requestedRoad);
      const keepRoad = requestedRoad && current.selectedRouteId === requestedRoad
        && (!previousRoad || previousRoad.label === current.selectedPlan.route.label);
      setLeftView(keepRoad || !current.alternativeRoutePlans?.length ? 'PLAN' : 'ROUTES');
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Unable to plan route. Please try again.');
    },
  });

  const cachedPlan = s.lastPlan;
  const planData = cachedPlan?.vehicle.variantId === s.selectedVariantId ? cachedPlan : null;
  const activePlan = planData
    ? s.optimizationMode === 'FASTEST'
      ? planData.strategies.fastest
      : s.optimizationMode === 'CHEAPEST'
        ? planData.strategies.cheapest
        : planData.strategies.balanced
    : null;

  const combinedStations = useMemo(() => {
    const map = new Map<string, MapCorridorStation>();
    for (const st of [...(planData?.allCorridorStations ?? []), ...customStations]) {
      if (!map.has(st.id)) map.set(st.id, st);
    }
    return Array.from(map.values());
  }, [planData?.allCorridorStations, customStations]);

  const plannedStationIds = useMemo(
    () => new Set((activePlan?.stops ?? []).map((st) => st.stationId)),
    [activePlan?.stops],
  );
  const forcedStationSet = useMemo(() => new Set(s.forcedStationIds), [s.forcedStationIds]);

  function handlePlanClick(overrides?: {
    o?: LatLngInput | null;
    d?: LatLngInput | null;
    wps?: LatLngInput[];
    routeId?: string;
    includeReferenceHubs?: boolean;
  }) {
    const o = overrides?.o ?? s.origin;
    const d = overrides?.d ?? s.destination;
    if (!o || !d) {
      setFormError('Select both a starting location and destination.');
      setLeftView('DESTINATIONS');
      return;
    }
    if ((overrides?.wps ?? s.waypoints).some((wp) => wp.label === '')) {
      setFormError('Choose a location for each stop or remove the empty stop.');
      return;
    }
    const approxKm = Math.hypot((d.lat - o.lat) * 111, (d.lng - o.lng) * 111 * Math.cos((o.lat * Math.PI) / 180));
    if (approxKm < 2) {
      setFormError('Origin and destination are too close (< 2 km). Choose two different locations.');
      setLeftView('DESTINATIONS');
      return;
    }
    setFormError(null);
    planMutation.mutate(overrides);
  }

  function handleAvoidStation(stationId: string) {
    s.toggleBlockedStation(stationId);
    const nextBlocked = useJourneyStore.getState().blockedStationIds;
    if (s.origin && s.destination) {
      planMutation.mutate({ blocked: nextBlocked });
    }
  }

  function handleToggleAddToPlan(stationId: string) {
    s.toggleForcedStation(stationId);
    const nextForced = useJourneyStore.getState().forcedStationIds;
    if (s.origin && s.destination) {
      planMutation.mutate({ forced: nextForced });
    }
  }

  function changeRoad() {
    setPlanTableOpen(false);
    setSelectedStation(null);
    setMissedSim(null);
    setMissedPreview(null);
    setLeftView('ROUTES');
  }

  function handleSelectRoute(routeId: string, mode = s.optimizationMode) {
    if (planMutation.isPending) return;
    setSelectedStation(null);
    setMissedSim(null);
    setMissedPreview(null);
    setFocusCenter(null);
    setFormError(null);
    setCollapsed(false);
    setPlanTableOpen(false);
    if (routeId === activePlan?.route.id && mode === activePlan.mode) {
      setLeftView('PLAN');
      return;
    }
    const source = planMutation.data ?? planData;
    const choice = source && chooseRoute(source, routeId, mode);
    if (choice) {
      setLeftView('PLAN');
      s.setSetting('optimizationMode', mode);
      s.setLastPlan(choice);
    } else if (s.origin && s.destination) {
      planMutation.mutate({ routeId, mode });
    }
  }

  function handleLoadSaved(plan: SavedPlan) {
    s.loadSavedPlan(plan);
    planMutation.mutate({
      o: plan.origin,
      d: plan.destination,
      wps: plan.waypoints,
      mode: plan.optimizationMode,
    });
  }

  async function handleSharePlan() {
    if (!planData || !activePlan) return;
    const lines = [
      `ChargePilot EV Route: ${planData.origin.label ?? 'Start'} → ${planData.destination.label ?? 'End'}`,
      activePlan.route.label,
      `Vehicle: ${planData.vehicle.label} (${s.initialSocPct}% start)`,
      `Distance: ${formatDistance(activePlan.totalDistanceKm, s.units)} · Total time: ${formatDuration(activePlan.totalJourneyTimeMin)}`,
      activePlan.feasible ? `Charging stops: ${activePlan.stops.length}` : 'No feasible route',
    ];
    if (activePlan.feasible) {
      lines.push(...activePlan.stops.map((st) =>
        `${st.stopOrder}. ${st.stationName} (${Math.round(st.predictedArrivalSocPct)}% → ${Math.round(st.targetDepartureSocPct)}%) · ${formatSession(st)} = ${formatInr(st.estimatedCostInr)}`));
      lines.push(`Estimated charging en route: ${formatInr(activePlan.totalChargingCostInr)}`);
      if (activePlan.estimatedTollInr != null) lines.push(`Estimated tolls: ${formatInr(activePlan.estimatedTollInr)}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
    } catch {
      setFormError('Unable to copy this trip. Allow clipboard access or export the plan table.');
      return;
    }
    setCopiedShare(true);
    window.setTimeout(() => setCopiedShare(false), 1800);
  }

  function handleLocateMe() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const loc = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'My location',
        };
        setFocusCenter([loc.lng, loc.lat]);
        if (!s.origin) s.setOrigin(loc);
      },
      () => {},
      { timeout: 6000 },
    );
  }

  function handleSaveCustomPin() {
    if (!pendingPin || !newPinName.trim()) return;
    const pin: MapCorridorStation = {
      id: `user-pin-${Date.now()}`,
      name: newPinName.trim(),
      operatorName: 'User Added Charger',
      city: `${pendingPin.lat.toFixed(2)}, ${pendingPin.lng.toFixed(2)}`,
      lat: pendingPin.lat,
      lng: pendingPin.lng,
      connectorCodes: ['CCS2'],
      maxPowerKw: newPinKw,
      pricePerKwhInr: 20,
      currentStatus: 'UNKNOWN',
      isSimulated: true,
    };
    const next = [...customStations, pin];
    setCustomStations(next);
    try {
      localStorage.setItem(CUSTOM_STATIONS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    setPendingPin(null);
    setNewPinName('');
    setAddPinMode(false);
  }

  function triggerMissedStop(stop: PlannedStopDTO) {
    if (!activePlan) return;
    const coords = activePlan.route.coordinates;
    const position = Math.min(stop.distanceFromOriginKm + 18, activePlan.totalDistanceKm - 0.5);
    const pastCoord = measureRoute(coords, activePlan.totalDistanceKm).at(position);
    if (!pastCoord) return;
    const sim = {
      stop,
      lat: pastCoord[1],
      lng: pastCoord[0],
      socPct: Math.max(8, Math.round(stop.predictedArrivalSocPct - 3)),
    };
    setMissedSim(sim);
    setSelectedStation(null);
  }

  function tryPresetRoute(o: LatLngInput, d: LatLngInput) {
    useJourneyStore.setState({ waypoints: [], forcedStationIds: [] });
    s.setOrigin(o);
    s.setDestination(d);
    s.setSetting('blockedStationIds', []);
    setFormError(null);
    planMutation.mutate({ o, d, wps: [], includeReferenceHubs: false, blocked: [] });
  }

  // Build timeline items with ETAs & Day 2 dividers (just like ABRP!)
  const timeline = useMemo(() => {
    if (!activePlan || !activePlan.feasible) return [];
    const items: Array<{
      stop: PlannedStopDTO;
      legKm: number;
      legDriveMin: number;
      arrivalClock: string;
      arrivalDay: number;
      showDayDivider: boolean;
    }> = [];
    const avgSpeed =
      activePlan.totalDriveTimeMin > 0
        ? activePlan.totalDistanceKm / (activePlan.totalDriveTimeMin / 60)
        : 70;
    let elapsedMin = 0;
    let prevKm = 0;
    let prevDay = getDayOffset(s.departureTimeIso, 0);

    for (const stop of activePlan.stops) {
      const legKm = Math.max(0, stop.distanceFromOriginKm - prevKm);
      const legDriveMin = Math.round((legKm / Math.max(30, avgSpeed)) * 60 + stop.detourTimeMin);
      elapsedMin += legDriveMin;
      const arrivalDay = getDayOffset(s.departureTimeIso, elapsedMin);
      items.push({
        stop,
        legKm,
        legDriveMin,
        arrivalClock: formatClockTime(s.departureTimeIso, elapsedMin),
        arrivalDay,
        showDayDivider: arrivalDay > prevDay,
      });
      prevDay = arrivalDay;
      elapsedMin += stop.chargeDurationMin + stop.overheadMin;
      prevKm = stop.distanceFromOriginKm;
    }
    return items;
  }, [activePlan, s.departureTimeIso]);

  const bottomInsetPx = planTableOpen ? 300 : 88;
  const setSurface = useMapSurfaceStore((st) => st.setSurface);

  useEffect(() => {
    setSurface({
      coordinates: missedPreview?.route.coordinates ?? activePlan?.route.coordinates ?? [],
      alternativeRoutes: missedPreview ? [] : planData?.alternativeRoutes ?? [],
      alternativeRoutePlans: planData?.alternativeRoutePlans ?? [],
      selectedRouteId: planData?.selectedRouteId ?? activePlan?.route.id ?? null,
      stops: missedPreview?.stops ?? activePlan?.stops ?? [],
      allStations: combinedStations,
      startSocPct: missedSim?.socPct ?? (activePlan ? s.initialSocPct : null),
      arrivalSocPct: missedPreview?.predictedArrivalSocPct ?? (activePlan?.feasible ? activePlan.predictedArrivalSocPct : null),
      showChargersLayer: s.showChargersLayer,
      livePosition: missedSim ? [missedSim.lng, missedSim.lat] : null,
      goBackRoute: null,
      moveForwardRoute: null,
      addPinMode,
      panelOpen: !collapsed,
      bottomInsetPx,
      focusCenter,
      onSelectStation: (st) => {
        setSelectedStation(st);
      },
      onSelectRoute: leftView === 'DESTINATIONS' || missedPreview || planMutation.isPending ? undefined : (id) => {
        if (leftView === 'ROUTES' || id !== activePlan?.route.id) handleSelectRoute(id);
      },
      onMapClickAddPin: (lat, lng) => setPendingPin({ lat, lng }),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activePlan,
    planData,
    leftView,
    planMutation.isPending,
    combinedStations,
    s.initialSocPct,
    s.showChargersLayer,
    missedSim,
    missedPreview,
    addPinMode,
    collapsed,
    bottomInsetPx,
    focusCenter,
    setSurface,
  ]);

  return (
    <div className="cp-planner pointer-events-none relative h-dvh w-full overflow-hidden">
      {/* TOP-RIGHT ROUTE SETTINGS BUTTON (left of global ≡ menu button) */}
      <div className="pointer-events-auto absolute right-16 top-3 z-20 flex items-center gap-2">
        {s.holidayMode && (
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-[var(--cp-panel)]/95 px-2.5 py-1 text-[10px] font-semibold text-[var(--cp-err)] shadow-sm backdrop-blur-md">
            <Snowflake className="h-3 w-3" /> Holiday +{6}% reserve
          </span>
        )}
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Route settings"
          title="Route settings"
          className="cp-panel flex h-10 w-10 items-center justify-center rounded-full text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
        >
          <SlidersHorizontal className="h-4 w-4" />
        </button>
      </div>

      {/* RIGHT-EDGE ABRP CIRCULAR MAP TOOLBAR (zero overlap with bottom profile/table/attribution) */}
      <div className="pointer-events-auto absolute right-3 top-16 z-20 flex flex-col items-center gap-2">
        {leftView === 'PLAN' && activePlan?.feasible && (
          <button
            type="button"
            onClick={() => setPlanTableOpen((v) => !v)}
            title="Plan table"
            aria-label="Toggle plan table"
            className={`flex h-10 w-10 items-center justify-center rounded-full border shadow-lg transition ${
              planTableOpen
                ? 'border-[var(--cp-accent)] bg-[var(--cp-accent)] text-[#111110]'
                : 'cp-panel text-[var(--cp-text)]'
            }`}
          >
            <Table2 className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            s.setSetting('holidayMode', !s.holidayMode);
            if (s.origin && s.destination) {
              window.setTimeout(() => handlePlanClick(), 0);
            }
          }}
          title="Holiday mode (adds extra battery reserve margin)"
          aria-label="Toggle holiday mode"
          className={`flex h-10 w-10 items-center justify-center rounded-full border shadow-lg transition ${
            s.holidayMode
              ? 'border-rose-500 bg-rose-600 text-white'
              : 'cp-panel text-[var(--cp-text)]'
          }`}
        >
          <Snowflake className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => s.setSetting('showChargersLayer', !s.showChargersLayer)}
          title="Toggle nearby chargers layer"
          aria-label="Toggle nearby chargers layer"
          className={`flex h-10 w-10 items-center justify-center rounded-full border shadow-lg transition ${
            s.showChargersLayer
              ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
              : 'cp-panel text-[var(--cp-text-muted)]'
          }`}
        >
          <Zap className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setAddPinMode((v) => !v)}
          title="Click map to drop a missing charger pin"
          aria-label="Add missing charger pin"
          className={`flex h-10 w-10 items-center justify-center rounded-full border shadow-lg transition ${
            addPinMode
              ? 'border-[var(--cp-accent)] bg-[var(--cp-accent)] text-[#111110]'
              : 'cp-panel text-[var(--cp-text)]'
          }`}
        >
          <MapPinPlus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleLocateMe}
          title="Center on my location"
          aria-label="My location"
          className="cp-panel flex h-10 w-10 items-center justify-center rounded-full text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
        >
          <Crosshair className="h-4 w-4" />
        </button>
      </div>

      {collapsed && !chargersOpen && (
        <button type="button" onClick={() => setCollapsed(false)}
          className="cp-panel pointer-events-auto absolute left-3 top-3 z-30 flex h-11 items-center gap-2 rounded-full px-3 text-sm font-bold">
          <ChargePilotLogo size={26} />
          {leftView === 'PLAN' ? 'View trip' : leftView === 'ROUTES' ? 'View routes' : 'Plan a trip'}
        </button>
      )}
      {leftView === 'DESTINATIONS' && !collapsed && !chargersOpen && (
        <aside className="cp-sheet cp-editor cp-panel pointer-events-auto absolute left-4 top-4 z-30 flex flex-col overflow-hidden rounded-3xl">
          <header className="flex items-center justify-between gap-2 px-5 pt-5">
            <div className="flex items-center gap-2 text-[17px] font-extrabold tracking-tight">
              <ChargePilotLogo size={32} />ChargePilot
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setSavedOpen(true)} className="cp-action">
                <Bookmark size={15} /> Saved{s.savedPlans.length ? ' (' + s.savedPlans.length + ')' : ''}
              </button>
              <button type="button" onClick={() => setCollapsed(true)} className="cp-action" aria-label="Show map">
                <MapIcon size={16} /> Map
              </button>
            </div>
          </header>
          <div className="cp-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div>
              <h1 className="text-[26px] font-bold leading-tight tracking-[-0.04em]">Plan your EV trip</h1>
              <p className="mt-1 text-[13px] text-[var(--cp-text-muted)]">Enter your start and destination, check your EV and battery, then tap Plan my trip.</p>
            </div>
            <div className="cp-locations space-y-2.5">
              <LocationAutocomplete
                label="From"
                placeholder="Search starting point"
                value={s.origin}
                onChange={s.setOrigin}
              />

              {s.waypoints.map((wp, idx) => (
                <div
                  key={idx}
                  draggable
                  onDragStart={() => setDragWpIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragWpIdx === null || dragWpIdx === idx) return;
                    const delta = idx > dragWpIdx ? 1 : -1;
                    let cur = dragWpIdx;
                    while (cur !== idx) {
                      s.moveWaypoint(cur, delta);
                      cur += delta;
                    }
                    setDragWpIdx(null);
                  }}
                  onDragEnd={() => setDragWpIdx(null)}
                  className={`flex items-center gap-1 rounded-xl transition ${
                    dragWpIdx === idx ? 'opacity-50 ring-1 ring-[var(--cp-accent)]' : ''
                  }`}
                >
                  <span
                    className="cursor-grab p-1 text-[var(--cp-text-subtle)] hover:text-[var(--cp-text)] active:cursor-grabbing"
                    title="Drag to reorder"
                  >
                    <GripVertical className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <LocationAutocomplete
                      placeholder={`Stop ${idx + 1}...`}
                      value={wp}
                      onChange={(loc) => {
                        s.updateWaypoint(idx, loc ?? { ...wp, label: '' });
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => s.moveWaypoint(idx, -1)}
                    aria-label="Move stop up"
                    className="rounded-lg border border-[var(--cp-border)] p-1.5 text-[var(--cp-text-muted)] disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === s.waypoints.length - 1}
                    onClick={() => s.moveWaypoint(idx, 1)}
                    aria-label="Move stop down"
                    className="rounded-lg border border-[var(--cp-border)] p-1.5 text-[var(--cp-text-muted)] disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => s.removeWaypoint(idx)}
                    aria-label="Remove stop"
                    className="rounded-lg border border-[var(--cp-border)] p-1.5 text-[var(--cp-err)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}

              <LocationAutocomplete
                label="To"
                placeholder="Search destination"
                value={s.destination}
                onChange={s.setDestination}
              />
            </div>

            <div className="flex items-center justify-between gap-1">
              <button type="button" disabled={s.waypoints.length >= 6}
                onClick={() => s.addWaypoint({ lat: 20.5937, lng: 78.9629, label: '' })} className="cp-action">
                <Plus size={15} /> Add stop
              </button>
              <button type="button" onClick={s.reverseFullPlan} className="cp-action">
                <ArrowLeftRight size={15} /> Swap
              </button>
              <button type="button" onClick={() => setOptionsOpen(true)} className="cp-action">
                <SlidersHorizontal size={15} /> Options
              </button>
            </div>
            <div className="cp-vehicle rounded-2xl p-4">
              <div className="flex w-full items-center gap-3 text-left">
                <VehicleImage src={selectedVehicle?.imageUrl} model={s.selectedVariantLabel || 'EV'} className="h-12 w-[72px]" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-[var(--cp-text-muted)]">Selected for this trip</span>
                  <span className="block text-[14px] font-bold leading-snug">{selectedVehicle?.label || s.selectedVariantLabel || (vehiclesQuery.isPending ? 'Loading vehicles…' : 'Choose vehicle')}</span>
                  {selectedVehicle && (
                    <span className="mt-0.5 block text-xs text-[var(--cp-text-muted)]">
                      {selectedVehicle.connectorCodes.map((c) => c === 'TYPE2_AC' ? 'Type 2 AC' : c).join(' · ')}
                    </span>
                  )}
                </span>
              </div>
              <div role="group" aria-label="Change vehicle" className="mt-3 grid grid-cols-2 gap-2">
                {userId && garage.data?.vehicles.map(car => {
                  const profile = vehiclesQuery.data?.vehicles.find(v => v.variantId === car.variantId);
                  const name = car.nickname || car.variant.modelName;
                  const selected = s.selectedVariantId === car.variantId;
                  return <button key={car.id} type="button" aria-pressed={selected} disabled={planMutation.isPending}
                    onClick={() => {
                      s.setVehicle(car.variantId, profile?.label ?? name + ' · ' + car.variant.variantName);
                      if (car.currentSocPct != null) s.setSetting('initialSocPct', car.currentSocPct);
                    }}
                    className={'relative flex min-w-0 flex-col items-center rounded-xl border p-2 text-center ' + (selected ? 'border-[var(--cp-accent)] bg-[var(--cp-accent-soft)]' : 'border-[var(--cp-border)] hover:border-[var(--cp-accent)]')}>
                    {selected && <Check aria-hidden="true" size={14} className="absolute right-1 top-1 text-[var(--cp-accent)]" />}
                    <VehicleImage src={profile?.imageUrl} model={car.variant.modelName} className="h-10 w-16" />
                    <span className="mt-1 text-xs font-bold">{name}</span>
                    <span className="text-[11px] text-[var(--cp-text-muted)]">{car.variant.variantName}</span>
                  </button>;
                })}
                <button type="button" onClick={() => navigate('/vehicles')} className="flex flex-col items-center justify-center rounded-xl bg-[#303030] p-2 text-xs font-bold text-white">
                  <CoveredCar /><span className="mt-1">+ Add vehicle</span>
                </button>
              </div>
              {userId && garage.isPending && <p role="status" className="mt-2 text-xs">Loading saved cars…</p>}
              {userId && garage.isError && <button className="cp-action" onClick={() => garage.refetch()}>Retry loading saved cars</button>}
              {!userId && <button type="button" className="cp-action mt-2" onClick={() => navigate('/auth')}>Sign in to see your saved cars</button>}
              <label className="mt-3 block border-t border-[var(--cp-border)] pt-3">
                <span className="flex items-center gap-2 text-[13px] font-semibold">
                  <BatteryCharging size={18} className="text-[var(--cp-ok)]" /> Starting battery
                  <strong className="ml-auto text-[15px] text-[var(--cp-ok)] tabular-nums">{s.initialSocPct}%</strong>
                </span>
                <input type="range" min={10} max={100} aria-label="Starting battery"
                  value={s.initialSocPct} onChange={(e) => s.setSetting('initialSocPct', Number(e.target.value))}
                  className="mt-1 block w-full accent-[var(--cp-ok)]" />
              </label>
            </div>
            {/* Quick Recents */}
            {s.recentLocations.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--cp-text-subtle)]">
                  <span>Recent places</span>
                  {s.homeLocation && (
                    <button
                      type="button"
                      onClick={() => {
                        s.setDestination(s.homeLocation);
                        setLeftView('DESTINATIONS');
                      }}
                      className="inline-flex items-center gap-1 text-[var(--cp-accent)]"
                    >
                      <Home className="h-3 w-3" /> Home
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {s.recentLocations.slice(0, 4).map((loc, idx) => (
                    <button
                      key={`${loc.label}-${idx}`}
                      type="button"
                      onClick={() => {
                        s.setDestination(loc);
                        setLeftView('DESTINATIONS');
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-1 text-[11px] text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
                    >
                      <Clock className="h-3 w-3 text-[var(--cp-text-subtle)]" />
                      <span className="max-w-[120px] truncate">{loc.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="mb-2 text-[12px] font-semibold text-[var(--cp-text-muted)]">Try a sample trip</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    label: 'Nagpur → Mumbai',
                    o: { lat: 21.1458, lng: 79.0882, label: 'Nagpur' },
                    d: { lat: 19.076, lng: 72.8777, label: 'Mumbai' },
                  },
                  {
                    label: 'Chennai → Madurai',
                    o: { lat: 13.0827, lng: 80.2707, label: 'Chennai' },
                    d: { lat: 9.9252, lng: 78.1198, label: 'Madurai' },
                  },
                  {
                    label: 'Delhi → Jaipur',
                    o: { lat: 28.6139, lng: 77.209, label: 'Delhi' },
                    d: { lat: 26.9124, lng: 75.7873, label: 'Jaipur' },
                  },
                  {
                    label: 'Hyderabad → Vijayawada',
                    o: { lat: 17.385, lng: 78.4867, label: 'Hyderabad' },
                    d: { lat: 16.5062, lng: 80.648, label: 'Vijayawada' },
                  },
                  {
                    label: 'Mumbai → Pune',
                    o: { lat: 19.076, lng: 72.8777, label: 'Mumbai' },
                    d: { lat: 18.5204, lng: 73.8567, label: 'Pune' },
                  },
                ].map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    disabled={!s.selectedVariantId || planMutation.isPending}
                    onClick={() => tryPresetRoute(c.o, c.d)}
                    className="rounded-full border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-1 text-[12px] font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

          </div>
          <div className="border-t border-[var(--cp-border)] px-5 py-4">
            {formError && <p role="alert" className="mb-2 text-[13px] text-[var(--cp-err)]">{formError}</p>}
            {vehiclesQuery.isError && !s.selectedVariantId && (
              <button className="cp-action mb-2" onClick={() => vehiclesQuery.refetch()}>Couldn’t load vehicles. Retry</button>
            )}
            <button type="button" disabled={planMutation.isPending || !s.selectedVariantId}
              onClick={() => handlePlanClick()}
              className="cp-btn-primary flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-bold disabled:opacity-60">
              {planMutation.isPending ? <><LoaderCircle className="motion-safe:animate-spin" size={18} /> Calculating stops and costs…</> : <>Plan my trip <ArrowRight size={18} /></>}
            </button>
            {activePlan && <div className="mt-1 text-center">
              <button type="button" onClick={() => {
                if (!planData) return;
                useJourneyStore.setState({ origin: planData.origin, destination: planData.destination, waypoints: planData.waypoints ?? [] });
                setLeftView(!planData.recovered && planData.alternativeRoutePlans?.length ? 'ROUTES' : 'PLAN');
              }} className="cp-action">Resume previous trip</button>
            </div>}
          </div>
        </aside>
      )}

      {/* 3. ACTIVE ROUTE ITINERARY DRAWER (FULL-HEIGHT ABRP STYLE) */}
      {leftView !== 'DESTINATIONS' && !collapsed && !chargersOpen && (
        <aside className="cp-sheet cp-results pointer-events-auto cp-panel absolute bottom-4 left-4 top-4 z-30 flex flex-col overflow-hidden rounded-3xl">
          {/* Header */}
          <div className="border-b border-[var(--cp-border)] px-4 pb-3 pt-3.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={leftView === 'PLAN' && planData?.alternativeRoutePlans?.length ? changeRoad : () => setLeftView('DESTINATIONS')}
                aria-label={leftView === 'PLAN' && planData?.alternativeRoutePlans?.length ? 'Back to routes' : 'Edit destinations'}
                className="rounded-lg p-1.5 text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setLeftView('DESTINATIONS')}
                className="min-w-0 flex-1 truncate text-center text-sm font-bold text-[var(--cp-text)]"
              >
                {planData?.origin.label ?? 'Start'} → {planData?.destination.label ?? 'Destination'}
              </button>
              <button
                type="button"
                onClick={() => setOptionsOpen(true)}
                aria-label="Plan options"
                className="rounded-lg p-1.5 text-[var(--cp-accent)] hover:bg-[var(--cp-accent-soft)]"
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => setCollapsed(true)} aria-label="Show map" className="cp-action">
                <MapIcon size={15} /> Map
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div key={leftView} className="cp-scroll flex-1 space-y-3 overflow-y-auto p-4 text-xs">
            {formError && <p role="alert" className="text-[var(--cp-err)]">{formError}</p>}
            {planMutation.isPending ? (
              <div className="space-y-3 py-6">
                <div className="text-center text-xs font-medium text-[var(--cp-accent)]">
                  Optimizing charging stops...
                </div>
                <div className="h-20 animate-pulse rounded-2xl bg-[var(--cp-panel-subtle)]" />
                <div className="h-16 animate-pulse rounded-2xl bg-[var(--cp-panel-subtle)]" />
                <div className="h-16 animate-pulse rounded-2xl bg-[var(--cp-panel-subtle)]" />
              </div>
            ) : !planData || !activePlan ? (
              <div className="py-10 text-center text-[var(--cp-text-muted)]">
                <Navigation className="mx-auto mb-2 h-7 w-7 text-[var(--cp-text-subtle)]" />
                No route calculated yet.
              </div>
            ) : leftView === 'ROUTES' ? (
              <RouteChoices routes={planData.alternativeRoutes} plans={planData.alternativeRoutePlans ?? []}
                selected={activePlan.route.id} units={s.units} onSelect={handleSelectRoute} />
            ) : (
              <>
                {!planData.recovered && (
                  <TravelStrategy
                    road={activePlan.route.label}
                    strategies={planData.strategies}
                    mode={s.optimizationMode}
                    onChangeRoad={planData.alternativeRoutePlans?.length ? changeRoad : undefined}
                    onSelect={(mode) => handleSelectRoute(activePlan.route.id, mode)}
                  />
                )}
                {/* Summary Card */}
                <div className="rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-canvas)]/85 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-base font-bold text-[var(--cp-text)]">
                      {activePlan.feasible
                        ? formatDuration(activePlan.totalJourneyTimeMin)
                        : 'Route gap'}
                    </span>
                    <span className="rounded-full bg-[var(--cp-info-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--cp-info)]">
                      {planData.recovered ? 'Updated route' : s.optimizationMode === 'FASTEST'
                        ? 'Fastest' : s.optimizationMode === 'CHEAPEST' ? 'Cheapest' : 'Balanced'}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-[var(--cp-text-muted)]">
                    <span>Drive {formatDuration(activePlan.totalDriveTimeMin)}</span>
                    <span className="text-[var(--cp-accent)]">
                      Charge {formatDuration(activePlan.totalChargeTimeMin)}
                      {activePlan.totalOverheadTimeMin > 0
                        ? ` (+${activePlan.totalOverheadTimeMin}m)`
                        : ''}
                    </span>
                    <span>{formatDistance(activePlan.totalDistanceKm, s.units)}</span>
                    <span>{activePlan.stops.length} stops</span>
                    <span>{activePlan.totalEnergyKwh.toFixed(1)} kWh</span>
                    {activePlan.estimatedTollInr != null ? (
                      <span>Toll ~₹{activePlan.estimatedTollInr}</span>
                    ) : (
                      <span>Tolls N/A</span>
                    )}
                  </div>
                  <TripCost plan={activePlan} />
                </div>

                {!activePlan.feasible ? (
                  <div className="space-y-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-[var(--cp-err)]">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      Not safely reachable with current stations
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--cp-text)]">
                      {activePlan.infeasibilityReason}
                    </p>
                    {planData.hasCorridorGapFillOption && (
                      <button
                        type="button"
                        onClick={() => handlePlanClick({ includeReferenceHubs: true })}
                        className="cp-btn-primary w-full rounded-xl px-3 py-2 text-[11px] font-semibold"
                      >
                        Fill Gap With Reference Hubs (Simulated)
                      </button>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          tryPresetRoute(
                            { lat: 13.0827, lng: 80.2707, label: 'Chennai' },
                            { lat: 9.9252, lng: 78.1198, label: 'Madurai' },
                          )
                        }
                        className="rounded-full border border-[var(--cp-border)] bg-[var(--cp-panel)] px-2.5 py-1 text-[10px] text-[var(--cp-text)]"
                      >
                        Chennai → Madurai
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          tryPresetRoute(
                            { lat: 28.6139, lng: 77.209, label: 'Delhi' },
                            { lat: 26.9124, lng: 75.7873, label: 'Jaipur' },
                          )
                        }
                        className="rounded-full border border-[var(--cp-border)] bg-[var(--cp-panel)] px-2.5 py-1 text-[10px] text-[var(--cp-text)]"
                      >
                        Delhi → Jaipur
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative pl-6">
                    {/* Continuous 2px vertical timeline rail connecting Start → Stops → Destination */}
                    <div
                      aria-hidden="true"
                      className="absolute bottom-5 left-[9px] top-5 w-[2px] rounded-full bg-[var(--cp-border)]"
                    />

                    {/* Origin Node */}
                    <div className="relative border-b border-[var(--cp-border)] pb-3 pt-1">
                      <span
                        aria-hidden="true"
                        className="absolute -left-[22px] top-2 h-3 w-3 rounded-full border-2 border-[var(--cp-panel)] bg-[var(--cp-accent)] ring-1 ring-[var(--cp-accent)]/35"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-[var(--cp-text)]">
                          {planData.origin.label ?? 'Origin'}
                        </span>
                        <span className="shrink-0 text-[11px] font-medium text-[var(--cp-text-muted)] tabular-nums">
                          {formatClockTime(s.departureTimeIso, 0)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] font-medium text-[var(--cp-ok)] tabular-nums">
                        Start at {s.initialSocPct}% battery
                      </div>
                    </div>

                    {/* Charging Stops along the vertical rail */}
                    {timeline.map(({ stop, legKm, legDriveMin, arrivalClock, arrivalDay, showDayDivider }) => (
                      <div key={stop.stationId} className="relative border-b border-[var(--cp-border)] py-3">
                        {showDayDivider && (
                          <div className="mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--cp-text-muted)]">
                            <span>Day {arrivalDay + 1}</span>
                            <span className="h-px flex-1 bg-[var(--cp-border)]" />
                          </div>
                        )}
                        <span
                          aria-hidden="true"
                          className="absolute -left-[25px] top-[34px] flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-[var(--cp-panel)] bg-[var(--cp-ok)] text-[9px] font-bold text-white"
                        >
                          <Zap className="h-2.5 w-2.5" />
                        </span>

                        <div className="mb-1 text-[11px] text-[var(--cp-text-subtle)] tabular-nums">
                          {formatDuration(legDriveMin)} · {formatDistance(legKm, s.units)}
                          {arrivalDay > 0 ? ` · Day ${arrivalDay + 1}` : ''}
                        </div>

                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            const match: MapCorridorStation =
                              combinedStations.find((c) => c.id === stop.stationId) ?? {
                                id: stop.stationId,
                                name: stop.stationName,
                                operatorName: stop.operatorName,
                                city: stop.city,
                                lat: stop.lat,
                                lng: stop.lng,
                                connectorCodes: [stop.connectorCode],
                                maxPowerKw: stop.effectivePowerKw,
                                pricePerKwhInr: null,
                                currentStatus: stop.stationStatus,
                                isSimulated: stop.isSimulated,
                              };
                            setSelectedStation(match);
                            setFocusCenter([stop.lng, stop.lat]);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.currentTarget.click();
                            }
                          }}
                          className="-mx-1.5 cursor-pointer rounded-xl px-1.5 py-1 transition hover:bg-[var(--cp-panel-subtle)]"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="inline-flex items-center gap-1 font-semibold text-[var(--cp-ok)] tabular-nums">
                              {stop.effectivePowerKw} kW
                              <span className="font-normal text-[var(--cp-text-subtle)]">
                                · {stop.connectorCode}
                              </span>
                            </span>
                            <span className="text-[var(--cp-text-muted)] tabular-nums">
                              {arrivalClock}
                            </span>
                          </div>

                          <div className="mt-0.5 text-[13px] font-semibold text-[var(--cp-text)]">
                            {stop.operatorName}
                          </div>
                          <div className="truncate text-[11.5px] text-[var(--cp-text-muted)]">
                            {stop.stationName}
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[12px] tabular-nums">
                            <span className="text-[var(--cp-text-muted)]">{formatSession(stop)}</span>
                            <strong className="shrink-0 text-[var(--cp-accent)]">{formatInr(stop.estimatedCostInr)}</strong>
                          </div>

                          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] tabular-nums">
                            <span className="text-[var(--cp-text-muted)]">
                              <strong className="font-semibold text-[var(--cp-text)]">
                                {Math.round(stop.predictedArrivalSocPct)}–{Math.round(stop.targetDepartureSocPct)}%
                              </strong>{' '}
                              · {formatDuration(stop.chargeDurationMin)}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerMissedStop(stop);
                              }}
                              className="rounded-full bg-[var(--cp-warn-soft)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--cp-warn)] transition hover:opacity-85"
                            >
                              Missed?
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}

                    {/* Destination Node */}
                    <div className="relative pt-3 pb-1">
                      <span
                        aria-hidden="true"
                        className="absolute -left-[22px] top-4 h-3 w-3 rounded-[3px] border-2 border-[var(--cp-panel)] bg-[var(--cp-text)]"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-[var(--cp-text)]">
                          {planData.destination.label ?? 'Destination'}
                        </span>
                        <span className="shrink-0 text-[11px] font-medium text-[var(--cp-text-muted)] tabular-nums">
                          {formatClockTime(s.departureTimeIso, activePlan.totalJourneyTimeMin)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] font-medium text-[var(--cp-ok)] tabular-nums">
                        Est. arrival battery: {Math.round(activePlan.predictedArrivalSocPct)}%
                      </div>
                    </div>

                    <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--cp-text-subtle)]">
                      {planData.stationSourceNote}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>

          {leftView === 'PLAN' && (
            <div className="flex items-center gap-2 border-t border-[var(--cp-border)] bg-[var(--cp-panel)] px-3 py-2.5">
              <button
                type="button"
                disabled={!activePlan?.feasible || planMutation.isPending}
                onClick={() => {
                  if (planData && activePlan) s.setLastPlan({ ...planData, selectedPlan: activePlan });
                  s.setActiveTripId(`trip-${Date.now()}`);
                  navigate('/live');
                }}
                className="cp-btn-primary inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-[13px] font-semibold transition hover:opacity-95 disabled:opacity-40"
              >
                <Navigation className="h-3.5 w-3.5" /> Drive
              </button>
              <button
                type="button"
                onClick={() => setChargersOpen(true)}
                title="Chargers along route"
                aria-label="Chargers along route"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)] hover:border-[var(--cp-accent-border)] hover:text-[var(--cp-accent)]"
              >
                <Zap className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setSavedOpen(true)}
                title="Save plan"
                aria-label="Save plan"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)] hover:border-[var(--cp-accent-border)] hover:text-[var(--cp-text)]"
              >
                <Heart className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleSharePlan}
                title="Share plan"
                aria-label="Share plan"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)] hover:border-[var(--cp-accent-border)] hover:text-[var(--cp-text)]"
              >
                {copiedShare ? (
                  <Check className="h-4 w-4 text-[var(--cp-ok)]" />
                ) : (
                  <Share2 className="h-4 w-4" />
                )}
              </button>
            </div>
          )}
        </aside>
      )}

      {/* CHARGERS ALONG ROUTE DRAWER */}
      <div className="pointer-events-auto">
      <ChargersAlongRouteDrawer
        open={chargersOpen}
        stations={combinedStations}
        plannedStationIds={plannedStationIds}
        forcedStationIds={forcedStationSet}
        onClose={() => setChargersOpen(false)}
        onSelectStation={(st) => {
          setSelectedStation(st);
          setFocusCenter([st.lng, st.lat]);
        }}
        onToggleAddToPlan={handleToggleAddToPlan}
      />

      {/* CHARGER DETAIL SHEET */}
      <ChargerDetailSheet
        station={selectedStation}
        plannedStop={activePlan?.stops.find((st) => st.stationId === selectedStation?.id)}
        inPlan={
          selectedStation
            ? plannedStationIds.has(selectedStation.id) || forcedStationSet.has(selectedStation.id)
            : false
        }
        onClose={() => {
          setSelectedStation(null);
        }}
        onAddOrRemoveFromPlan={handleToggleAddToPlan}
        onAvoidStation={handleAvoidStation}
        onMissStop={triggerMissedStop}
      />

      {/* BOTTOM BATTERY SOC + ELEVATION PROFILE STRIP */}
      {leftView === 'PLAN' && s.showBatteryProfile && activePlan && activePlan.feasible && !missedSim && !planTableOpen && (
        <RouteProfileStrip
          trajectory={activePlan.socTrajectory}
          elevationProfile={activePlan.route.elevationProfile}
          totalDistanceKm={activePlan.totalDistanceKm}
          enrouteMinSocPct={effectiveReservePct}
          leftOffsetClass={!collapsed || chargersOpen ? 'lg:left-[416px]' : 'lg:left-3'}
        />
      )}

      {/* ABRP TABULAR PLAN OVERLAY */}
      {leftView === 'PLAN' && planTableOpen && planData && activePlan && activePlan.feasible && (
        <PlanTableOverlay
          originLabel={planData.origin.label ?? 'Origin'}
          destinationLabel={planData.destination.label ?? 'Destination'}
          initialSocPct={s.initialSocPct}
          departureTimeIso={s.departureTimeIso}
          plan={activePlan}
          units={s.units}
          leftOffsetClass={!collapsed || chargersOpen ? 'lg:left-[416px]' : 'lg:left-3'}
          onClose={() => setPlanTableOpen(false)}
          onSelectStop={(id) => {
            const st = combinedStations.find((c) => c.id === id);
            if (st) {
              setSelectedStation(st);
              setFocusCenter([st.lng, st.lat]);
            }
          }}
        />
      )}

      {/* USER-DROPPED CHARGER MODAL */}
      {pendingPin && (
        <div className="pointer-events-auto cp-panel absolute right-4 top-16 z-40 w-72 rounded-2xl p-4 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-[var(--cp-text)]">Add Missing Charger</h3>
            <button type="button" onClick={() => setPendingPin(null)}>
              <X className="h-4 w-4 text-[var(--cp-text-muted)]" />
            </button>
          </div>
          <p className="mt-1 font-mono text-[10px] text-[var(--cp-text-muted)]">
            {pendingPin.lat.toFixed(4)}, {pendingPin.lng.toFixed(4)}
          </p>
          <input
            type="text"
            value={newPinName}
            onChange={(e) => setNewPinName(e.target.value)}
            placeholder="Station name (e.g. Amravati DC Hub)"
            className="mt-2.5 w-full rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-2 text-[var(--cp-text)]"
          />
          <select
            value={newPinKw}
            onChange={(e) => setNewPinKw(Number(e.target.value))}
            className="mt-2 w-full rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-2 text-[var(--cp-text)]"
          >
            <option value={30}>30 kW CCS2</option>
            <option value={60}>60 kW CCS2</option>
            <option value={120}>120 kW CCS2</option>
            <option value={180}>180 kW CCS2</option>
          </select>
          <button
            type="button"
            onClick={handleSaveCustomPin}
            className="cp-btn-primary mt-3 w-full rounded-lg py-2 font-semibold"
          >
            Save Charger Pin
          </button>
        </div>
      )}

      {missedSim && activePlan && planData && (
        <aside className="pointer-events-auto cp-panel cp-scroll absolute right-3 top-16 z-40 max-h-[80dvh] w-[min(390px,calc(100%-1.5rem))] overflow-y-auto rounded-2xl px-3 pb-3 md:right-16">
          <MissedStopPanel key={missedSim.stop.stationId} simulation stop={missedSim.stop} plan={activePlan} variantId={planData.vehicle.variantId}
            position={[missedSim.lng, missedSim.lat]} battery={missedSim.socPct}
            onClose={() => setMissedSim(null)} onPreview={setMissedPreview}
            onApply={() => {
              planMutation.reset();
              setMissedSim(null);
              setLeftView('PLAN');
            }} />
        </aside>
      )}

      {/* MODALS & DRAWERS */}
      <div className="pointer-events-auto">
      <PlanOptionsModal
        open={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        onApplyAndReplan={() => handlePlanClick()}
      />
      <SettingsDrawer
        open={settingsOpen}
        vehicles={vehiclesQuery.data?.vehicles ?? []}
        onClose={() => setSettingsOpen(false)}
        onApplyAndReplan={() => handlePlanClick()}
      />
      <SavedPlansModal
        open={savedOpen}
        canSaveCurrent={Boolean(planData && activePlan)}
        defaultName={
          s.origin && s.destination
            ? `${s.origin.label ?? 'Start'} → ${s.destination.label ?? 'End'}`
            : ''
        }
        onClose={() => setSavedOpen(false)}
        onLoadPlan={handleLoadSaved}
      />
      </div>
      </div>
    </div>
  );
}
