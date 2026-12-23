import { create } from 'zustand';
import type {
  AlternativeRoutePlanSummaryDTO,
  PlannedStopDTO,
  RouteAlternativeDTO,
} from '@chargepilot/shared';
import type { MapCorridorStation } from './journey-store';

export interface MapSurfaceState {
  coordinates: Array<[number, number]>;
  alternativeRoutes: RouteAlternativeDTO[];
  alternativeRoutePlans: AlternativeRoutePlanSummaryDTO[];
  selectedRouteId: string | null;
  stops: PlannedStopDTO[];
  allStations: MapCorridorStation[];
  startSocPct: number | null;
  arrivalSocPct: number | null;
  showChargersLayer: boolean;
  livePosition: [number, number] | null;
  followVehicle: boolean;
  goBackRoute: Array<[number, number]> | null;
  moveForwardRoute: Array<[number, number]> | null;
  goBackSafe: boolean;
  moveForwardSafe: boolean;
  addPinMode: boolean;
  panelOpen: boolean;
  bottomInsetPx: number;
  focusCenter: [number, number] | null;
  onSelectStation?: (station: MapCorridorStation, plannedStop?: PlannedStopDTO | null) => void;
  onSelectRoute?: (routeId: string) => void;
  onMapClickAddPin?: (lat: number, lng: number) => void;

  setSurface: (patch: Partial<Omit<MapSurfaceState, 'setSurface' | 'resetLiveOverlays'>>) => void;
  resetLiveOverlays: () => void;
}

export const useMapSurfaceStore = create<MapSurfaceState>((set) => ({
  coordinates: [],
  alternativeRoutes: [],
  alternativeRoutePlans: [],
  selectedRouteId: null,
  stops: [],
  allStations: [],
  startSocPct: null,
  arrivalSocPct: null,
  showChargersLayer: false,
  livePosition: null,
  followVehicle: false,
  goBackRoute: null,
  moveForwardRoute: null,
  goBackSafe: true,
  moveForwardSafe: true,
  addPinMode: false,
  panelOpen: true,
  bottomInsetPx: 84,
  focusCenter: null,
  onSelectStation: undefined,
  onSelectRoute: undefined,
  onMapClickAddPin: undefined,

  setSurface: (patch) => set(patch),
  resetLiveOverlays: () =>
    set({
      livePosition: null,
      followVehicle: false,
      goBackRoute: null,
      moveForwardRoute: null,
      goBackSafe: true,
      moveForwardSafe: true,
    }),
}));
