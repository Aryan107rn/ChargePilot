import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  AlternativeRoutePlanSummaryDTO,
  LatLngInput,
  OptimizationMode,
  OptimizedPlanDTO,
  RouteAlternativeDTO,
  StopPreference,
} from '@chargepilot/shared';
import type { DistanceUnits } from './units';

export interface MapCorridorStation {
  id: string;
  name: string;
  operatorName: string;
  city: string;
  lat: number;
  lng: number;
  connectorCodes: string[];
  maxPowerKw: number | null;
  pricePerKwhInr: number | null;
  currentStatus: string;
  isSimulated: boolean;
}

export interface PlanResponseCache {
  recovered?: boolean;
  origin: LatLngInput;
  destination: LatLngInput;
  waypoints?: LatLngInput[];
  vehicle: { variantId: string; label: string; connectorCodes: string[] };
  selectedRouteId?: string;
  selectedPlan: OptimizedPlanDTO;
  strategies: {
    fastest: OptimizedPlanDTO;
    cheapest: OptimizedPlanDTO;
    balanced: OptimizedPlanDTO;
  };
  alternativeRoutes: RouteAlternativeDTO[];
  alternativeRoutePlans?: AlternativeRoutePlanSummaryDTO[];
  allCorridorStations?: MapCorridorStation[];
  stationSourceNote?: string;
  usedReferenceHubs?: boolean;
  hasCorridorGapFillOption?: boolean;
}

export interface SavedPlan {
  id: string;
  name: string;
  savedAt: string;
  origin: LatLngInput;
  destination: LatLngInput;
  waypoints: LatLngInput[];
  variantId: string;
  variantLabel: string;
  initialSocPct: number;
  optimizationMode: OptimizationMode;
  stopPreference: StopPreference;
  totalDistanceKm: number;
  totalJourneyTimeMin: number;
  stopsCount: number;
}

interface JourneySettings {
  initialSocPct: number;
  enrouteMinSocPct: number;
  destinationMinSocPct: number;
  maxChargeLimitPct: number;
  minPowerKw: number;
  minStalls: number;
  cruisingSpeedKmh: number;
  relativeSpeedPct: number;
  batteryDegradationPct: number;
  adjustSpeedToReach: boolean;
  acOn: boolean;
  ambientTempC: number;
  trafficFactor: number;
  headwindKmh: number;
  rainIntensity: 'NONE' | 'LIGHT' | 'HEAVY';
  weatherMode: 'AUTO' | 'MANUAL';
  optimizationMode: OptimizationMode;
  stopPreference: StopPreference;
  avoidTolls: boolean;
  avoidHighways: boolean;
  avoidFerries: boolean;
  holidayMode: boolean;
  useLiveIndiaStations: boolean;
  units: DistanceUnits;
  departureTimeIso: string;
  showChargersLayer: boolean;
  showBatteryProfile: boolean;
  preferredNetworks: string[];
  avoidedNetworks: string[];
  chargeCards: string[];
  amenityFilter: string[];
  blockedStationIds: string[];
  forcedStationIds: string[];
  bookmarkedStationIds: string[];
  showSpeedLimitOverlay: boolean;
  showGpsSpeedOverlay: boolean;
  showChargerStatusOverlay: boolean;
  homeLocation: LatLngInput | null;
  workLocation: LatLngInput | null;
}

interface JourneyState extends JourneySettings {
  selectedVariantId: string;
  selectedVariantLabel: string;
  origin: LatLngInput | null;
  destination: LatLngInput | null;
  waypoints: LatLngInput[];
  recentLocations: LatLngInput[];
  savedPlans: SavedPlan[];
  lastPlan: PlanResponseCache | null;
  activeTripId: string | null;

  setVehicle: (variantId: string, label: string) => void;
  setOrigin: (origin: LatLngInput | null) => void;
  setDestination: (destination: LatLngInput | null) => void;
  swapEndpoints: () => void;
  reverseFullPlan: () => void;
  addWaypoint: (wp: LatLngInput) => void;
  updateWaypoint: (idx: number, wp: LatLngInput) => void;
  removeWaypoint: (idx: number) => void;
  moveWaypoint: (idx: number, direction: -1 | 1) => void;
  pushRecentLocation: (loc: LatLngInput) => void;
  saveCurrentPlan: (name: string) => void;
  deleteSavedPlan: (id: string) => void;
  loadSavedPlan: (plan: SavedPlan) => void;
  togglePreferredNetwork: (net: string) => void;
  toggleAvoidedNetwork: (net: string) => void;
  toggleChargeCard: (card: string) => void;
  toggleAmenityFilter: (amenity: string) => void;
  toggleForcedStation: (id: string) => void;
  toggleBlockedStation: (id: string) => void;
  toggleBookmarkStation: (id: string) => void;
  setSetting: <K extends keyof JourneySettings>(key: K, value: JourneySettings[K]) => void;
  setLastPlan: (plan: PlanResponseCache | null) => void;
  setActiveTripId: (id: string | null) => void;
}

function dedupeLocs(items: LatLngInput[], next: LatLngInput): LatLngInput[] {
  const key = (l: LatLngInput) => `${l.lat.toFixed(3)},${l.lng.toFixed(3)}`;
  const filtered = items.filter((i) => key(i) !== key(next));
  return [next, ...filtered].slice(0, 8);
}

export const useJourneyStore = create<JourneyState>()(
  persist(
    (set, get) => ({
      selectedVariantId: '',
      selectedVariantLabel: '',
      origin: null,
      destination: null,
      waypoints: [],
      recentLocations: [],
      savedPlans: [],
      initialSocPct: 85,
      enrouteMinSocPct: 12,
      destinationMinSocPct: 18,
      maxChargeLimitPct: 100,
      minPowerKw: 0,
      minStalls: 1,
      cruisingSpeedKmh: 85,
      relativeSpeedPct: 100,
      batteryDegradationPct: 0,
      adjustSpeedToReach: false,
      acOn: true,
      ambientTempC: 32,
      trafficFactor: 1.05,
      headwindKmh: 0,
      rainIntensity: 'NONE',
      weatherMode: 'AUTO',
      optimizationMode: 'BALANCED',
      stopPreference: 'OPTIMAL',
      avoidTolls: false,
      avoidHighways: false,
      avoidFerries: false,
      holidayMode: false,
      useLiveIndiaStations: true,
      units: 'METRIC',
      departureTimeIso: new Date().toISOString(),
      showChargersLayer: false,
      showBatteryProfile: true,
      preferredNetworks: [],
      avoidedNetworks: [],
      chargeCards: [],
      amenityFilter: [],
      blockedStationIds: [],
      forcedStationIds: [],
      bookmarkedStationIds: [],
      showSpeedLimitOverlay: true,
      showGpsSpeedOverlay: true,
      showChargerStatusOverlay: true,
      homeLocation: null,
      workLocation: null,
      lastPlan: null,
      activeTripId: null,

      setVehicle: (variantId, label) =>
        set({ selectedVariantId: variantId, selectedVariantLabel: label }),
      setOrigin: (origin) =>
        set((s) => ({
          origin,
          recentLocations: origin ? dedupeLocs(s.recentLocations, origin) : s.recentLocations,
        })),
      setDestination: (destination) =>
        set((s) => ({
          destination,
          recentLocations: destination
            ? dedupeLocs(s.recentLocations, destination)
            : s.recentLocations,
        })),
      swapEndpoints: () => {
        const { origin, destination } = get();
        set({ origin: destination, destination: origin });
      },
      reverseFullPlan: () => {
        const { origin, destination, waypoints } = get();
        set({
          origin: destination,
          destination: origin,
          waypoints: [...waypoints].reverse(),
        });
      },
      addWaypoint: (wp) => set((s) => ({ waypoints: [...s.waypoints, wp].slice(0, 6) })),
      updateWaypoint: (idx, wp) =>
        set((s) => ({
          waypoints: s.waypoints.map((item, i) => (i === idx ? wp : item)),
        })),
      removeWaypoint: (idx) =>
        set((s) => ({ waypoints: s.waypoints.filter((_, i) => i !== idx) })),
      moveWaypoint: (idx, direction) =>
        set((s) => {
          const next = [...s.waypoints];
          const targetIdx = idx + direction;
          if (targetIdx < 0 || targetIdx >= next.length) return s;
          const [moved] = next.splice(idx, 1);
          if (moved) next.splice(targetIdx, 0, moved);
          return { waypoints: next };
        }),
      pushRecentLocation: (loc) =>
        set((s) => ({ recentLocations: dedupeLocs(s.recentLocations, loc) })),
      saveCurrentPlan: (name) => {
        const s = get();
        if (!s.origin || !s.destination || !s.lastPlan) return;
        const plan = s.lastPlan.selectedPlan;
        const entry: SavedPlan = {
          id: `saved-${Date.now()}`,
          name: name.trim() || `${s.origin.label ?? 'Start'} → ${s.destination.label ?? 'End'}`,
          savedAt: new Date().toISOString(),
          origin: s.origin,
          destination: s.destination,
          waypoints: s.waypoints,
          variantId: s.selectedVariantId,
          variantLabel: s.selectedVariantLabel,
          initialSocPct: s.initialSocPct,
          optimizationMode: s.optimizationMode,
          stopPreference: s.stopPreference,
          totalDistanceKm: plan.totalDistanceKm,
          totalJourneyTimeMin: plan.totalJourneyTimeMin,
          stopsCount: plan.stops.length,
        };
        set({ savedPlans: [entry, ...s.savedPlans].slice(0, 25) });
      },
      deleteSavedPlan: (id) =>
        set((s) => ({ savedPlans: s.savedPlans.filter((p) => p.id !== id) })),
      loadSavedPlan: (p) =>
        set({
          origin: p.origin,
          destination: p.destination,
          waypoints: p.waypoints,
          selectedVariantId: p.variantId,
          selectedVariantLabel: p.variantLabel,
          initialSocPct: p.initialSocPct,
          optimizationMode: p.optimizationMode,
          stopPreference: p.stopPreference,
        }),
      togglePreferredNetwork: (net) =>
        set((s) => {
          const exists = s.preferredNetworks.includes(net);
          return {
            preferredNetworks: exists
              ? s.preferredNetworks.filter((n) => n !== net)
              : [...s.preferredNetworks, net],
            avoidedNetworks: s.avoidedNetworks.filter((n) => n !== net),
          };
        }),
      toggleAvoidedNetwork: (net) =>
        set((s) => {
          const exists = s.avoidedNetworks.includes(net);
          return {
            avoidedNetworks: exists
              ? s.avoidedNetworks.filter((n) => n !== net)
              : [...s.avoidedNetworks, net],
            preferredNetworks: s.preferredNetworks.filter((n) => n !== net),
          };
        }),
      toggleChargeCard: (card) =>
        set((s) => ({
          chargeCards: s.chargeCards.includes(card)
            ? s.chargeCards.filter((c) => c !== card)
            : [...s.chargeCards, card],
        })),
      toggleAmenityFilter: (amenity) =>
        set((s) => ({
          amenityFilter: s.amenityFilter.includes(amenity)
            ? s.amenityFilter.filter((a) => a !== amenity)
            : [...s.amenityFilter, amenity],
        })),
      toggleForcedStation: (id) =>
        set((s) => ({
          forcedStationIds: s.forcedStationIds.includes(id)
            ? s.forcedStationIds.filter((x) => x !== id)
            : [...s.forcedStationIds, id],
          blockedStationIds: s.blockedStationIds.filter((x) => x !== id),
        })),
      toggleBlockedStation: (id) =>
        set((s) => ({
          blockedStationIds: s.blockedStationIds.includes(id)
            ? s.blockedStationIds.filter((x) => x !== id)
            : [...s.blockedStationIds, id],
          forcedStationIds: s.forcedStationIds.filter((x) => x !== id),
        })),
      toggleBookmarkStation: (id) =>
        set((s) => ({
          bookmarkedStationIds: s.bookmarkedStationIds.includes(id)
            ? s.bookmarkedStationIds.filter((x) => x !== id)
            : [...s.bookmarkedStationIds, id],
        })),
      setSetting: (key, value) => set({ [key]: value } as Partial<JourneyState>),
      setLastPlan: (lastPlan) => set({ lastPlan }),
      setActiveTripId: (activeTripId) => set({ activeTripId }),
    }),
    {
      name: 'chargepilot-journey-state',
      merge: (saved, current) => ({
        ...current, ...(saved as Partial<JourneyState>),
        origin: null, destination: null, waypoints: [],
      }),
      partialize: (s) => ({
        selectedVariantId: s.selectedVariantId,
        selectedVariantLabel: s.selectedVariantLabel,
        origin: s.origin,
        destination: s.destination,
        waypoints: s.waypoints,
        recentLocations: s.recentLocations,
        savedPlans: s.savedPlans,
        initialSocPct: s.initialSocPct,
        enrouteMinSocPct: s.enrouteMinSocPct,
        destinationMinSocPct: s.destinationMinSocPct,
        maxChargeLimitPct: s.maxChargeLimitPct,
        minPowerKw: s.minPowerKw,
        minStalls: s.minStalls,
        cruisingSpeedKmh: s.cruisingSpeedKmh,
        relativeSpeedPct: s.relativeSpeedPct,
        batteryDegradationPct: s.batteryDegradationPct,
        adjustSpeedToReach: s.adjustSpeedToReach,
        acOn: s.acOn,
        ambientTempC: s.ambientTempC,
        trafficFactor: s.trafficFactor,
        headwindKmh: s.headwindKmh,
        rainIntensity: s.rainIntensity,
        weatherMode: s.weatherMode,
        optimizationMode: s.optimizationMode,
        stopPreference: s.stopPreference,
        avoidTolls: s.avoidTolls,
        avoidHighways: s.avoidHighways,
        avoidFerries: s.avoidFerries,
        holidayMode: s.holidayMode,
        useLiveIndiaStations: s.useLiveIndiaStations,
        units: s.units,
        showChargersLayer: s.showChargersLayer,
        showBatteryProfile: s.showBatteryProfile,
        preferredNetworks: s.preferredNetworks,
        avoidedNetworks: s.avoidedNetworks,
        chargeCards: s.chargeCards,
        amenityFilter: s.amenityFilter,
        blockedStationIds: s.blockedStationIds,
        forcedStationIds: s.forcedStationIds,
        bookmarkedStationIds: s.bookmarkedStationIds,
        showSpeedLimitOverlay: s.showSpeedLimitOverlay,
        showGpsSpeedOverlay: s.showGpsSpeedOverlay,
        showChargerStatusOverlay: s.showChargerStatusOverlay,
        homeLocation: s.homeLocation,
        workLocation: s.workLocation,
        lastPlan: s.lastPlan,
        activeTripId: s.activeTripId,
      }),
    },
  ),
);
