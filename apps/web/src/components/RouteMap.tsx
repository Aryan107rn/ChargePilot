import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import type {
  AlternativeRoutePlanSummaryDTO,
  PlannedStopDTO,
  RouteAlternativeDTO,
} from '@chargepilot/shared';
import type { MapCorridorStation } from '../lib/journey-store';
import { useLangStore } from '../lib/lang-store';
import { useThemeStore } from '../lib/theme-store';
import { formatInr } from '../lib/trip-cost';
import { formatDuration } from '../lib/units';

const DARK_STYLE =
  (import.meta.env.VITE_MAP_STYLE_URL as string | undefined) ??
  'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const LIGHT_STYLE = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';

const STATION_SOURCE_ID = 'cp-stations-clustered';
const CLUSTER_LAYER_ID = 'cp-station-clusters';
const CLUSTER_COUNT_ID = 'cp-station-cluster-count';
const POINT_LAYER_ID = 'cp-station-points';

interface RouteMapProps {
  coordinates: Array<[number, number]>;
  alternativeRoutes?: RouteAlternativeDTO[];
  alternativeRoutePlans?: AlternativeRoutePlanSummaryDTO[];
  selectedRouteId?: string | null;
  stops?: PlannedStopDTO[];
  allStations?: MapCorridorStation[];
  startSocPct?: number | null;
  arrivalSocPct?: number | null;
  showChargersLayer?: boolean;
  livePosition?: [number, number] | null;
  followVehicle?: boolean;
  goBackRoute?: Array<[number, number]> | null;
  moveForwardRoute?: Array<[number, number]> | null;
  goBackSafe?: boolean;
  moveForwardSafe?: boolean;
  addPinMode?: boolean;
  panelOpen?: boolean;
  bottomInsetPx?: number;
  heightClass?: string;
  onSelectStation?: (station: MapCorridorStation, plannedStop?: PlannedStopDTO | null) => void;
  onSelectRoute?: (routeId: string) => void;
  onMapClickAddPin?: (lat: number, lng: number) => void;
  focusCenter?: [number, number] | null;
}

export function RouteMap({
  coordinates,
  alternativeRoutes = [],
  alternativeRoutePlans = [],
  selectedRouteId = null,
  stops = [],
  allStations = [],
  startSocPct = null,
  arrivalSocPct = null,
  showChargersLayer = false,
  livePosition = null,
  followVehicle = false,
  goBackRoute = null,
  moveForwardRoute = null,
  goBackSafe = true,
  moveForwardSafe = true,
  addPinMode = false,
  panelOpen = true,
  bottomInsetPx = 84,
  heightClass = 'h-full',
  onSelectStation,
  onSelectRoute,
  onMapClickAddPin,
  focusCenter = null,
}: RouteMapProps) {
  const mode = useThemeStore((s) => s.mode);
  const lang = useLangStore((s) => s.lang);
  const langRef = useRef(lang);
  langRef.current = lang;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const vehicleMarker = useRef<maplibregl.Marker | null>(null);
  const altLayerIdsRef = useRef<string[]>([]);
  const stationByIdRef = useRef<Map<string, MapCorridorStation>>(new Map());

  const onSelectStationRef = useRef(onSelectStation);
  onSelectStationRef.current = onSelectStation;
  const onSelectRouteRef = useRef(onSelectRoute);
  onSelectRouteRef.current = onSelectRoute;
  const addPinModeRef = useRef(addPinMode);
  addPinModeRef.current = addPinMode;
  const onMapClickRef = useRef(onMapClickAddPin);
  onMapClickRef.current = onMapClickAddPin;

  const upsertLineLayer = (
    map: maplibregl.Map,
    id: string,
    coords: Array<[number, number]>,
    paint: Record<string, unknown>,
  ) => {
    const data = {
      type: 'Feature' as const,
      properties: id === 'cp-route-main' ? { routeId: selectedRouteId } : {},
      geometry: {
        type: 'LineString' as const,
        coordinates: coords.length >= 2 ? coords : [],
      },
    };
    const existing = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
    if (existing) {
      existing.setData(data);
      if (map.getLayer(id)) {
        for (const [k, v] of Object.entries(paint)) {
          map.setPaintProperty(id, k, v);
        }
      }
      return;
    }
    if (coords.length < 2) return;
    map.addSource(id, { type: 'geojson', data });
    map.addLayer({
      id,
      type: 'line',
      source: id,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint,
    });
  };

  const upsertClusteredStations = (map: maplibregl.Map, recommendedIds: Set<string>) => {
    const features = showChargersLayer
      ? allStations
          .filter((st) => !recommendedIds.has(st.id))
          .map((st) => ({
            type: 'Feature' as const,
            properties: {
              id: st.id,
              isFast: (st.maxPowerKw ?? 0) >= 50 ? 1 : 0,
            },
            geometry: {
              type: 'Point' as const,
              coordinates: [st.lng, st.lat],
            },
          }))
      : [];

    stationByIdRef.current = new Map(allStations.map((st) => [st.id, st]));

    const fc = { type: 'FeatureCollection' as const, features };
    const existing = map.getSource(STATION_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (existing) {
      existing.setData(fc);
      return;
    }

    map.addSource(STATION_SOURCE_ID, {
      type: 'geojson',
      data: fc,
      cluster: true,
      clusterMaxZoom: 11,
      clusterRadius: 52,
    });

    map.addLayer({
      id: CLUSTER_LAYER_ID,
      type: 'circle',
      source: STATION_SOURCE_ID,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': mode === 'dark' ? '#1e293b' : '#e2e8f0',
        'circle-stroke-color': mode === 'dark' ? 'rgba(148,163,184,0.45)' : 'rgba(71,85,105,0.4)',
        'circle-stroke-width': 1.25,
        'circle-opacity': 0.85,
        'circle-radius': ['step', ['get', 'point_count'], 11, 10, 14, 40, 17],
      },
    });

    map.addLayer({
      id: CLUSTER_COUNT_ID,
      type: 'symbol',
      source: STATION_SOURCE_ID,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': 10,
      },
      paint: {
        'text-color': mode === 'dark' ? '#e2e8f0' : '#0f172a',
      },
    });

    map.addLayer({
      id: POINT_LAYER_ID,
      type: 'circle',
      source: STATION_SOURCE_ID,
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': [
          'case',
          ['==', ['get', 'isFast'], 1],
          '#22c55e',
          mode === 'dark' ? '#64748b' : '#475569',
        ],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3.2, 11, 5.2, 14, 7.2],
        'circle-stroke-color': mode === 'dark' ? '#0f172a' : '#ffffff',
        'circle-stroke-width': 1.4,
        'circle-opacity': 0.9,
      },
    });

    map.on('click', CLUSTER_LAYER_ID, (e) => {
      const feat = map.queryRenderedFeatures(e.point, { layers: [CLUSTER_LAYER_ID] })[0];
      const clusterId = feat?.properties?.cluster_id as number | undefined;
      const src = map.getSource(STATION_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (clusterId === undefined || !src || feat?.geometry.type !== 'Point') return;
      src
        .getClusterExpansionZoom(clusterId)
        .then((zoom) => {
          map.easeTo({
            center:
              feat.geometry.type === 'Point'
                ? (feat.geometry.coordinates as [number, number])
                : undefined,
            zoom,
            duration: 360,
          });
        })
        .catch(() => {});
    });

    map.on('click', POINT_LAYER_ID, (e) => {
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (!id) return;
      const st = stationByIdRef.current.get(id);
      if (st && onSelectStationRef.current) {
        onSelectStationRef.current(st, null);
      }
    });

    for (const layer of [CLUSTER_LAYER_ID, POINT_LAYER_ID]) {
      map.on('mouseenter', layer, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layer, () => {
        map.getCanvas().style.cursor = addPinModeRef.current ? 'crosshair' : '';
      });
    }
  };

  const clearOldAltLayers = (map: maplibregl.Map) => {
    for (const id of altLayerIdsRef.current) {
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    }
    altLayerIdsRef.current = [];
  };

  const drawEverything = (map: maplibregl.Map) => {
    clearOldAltLayers(map);
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const recommendedIds = new Set(stops.map((s) => s.stationId));
    const stationLookup = new Map(allStations.map((st) => [st.id, st]));

    // 1. Optional nearby clustered stations (off by default so route stays calm & clean like ABRP)
    upsertClusteredStations(map, recommendedIds);

    // 2. Dimmed alternative routes underneath with single crisp ABRP-style "+time" pill
    const planSummaryById = new Map(alternativeRoutePlans.map((p) => [p.routeId, p]));
    const occupied = stops.map((s) => [s.lng, s.lat] as [number, number]);
    const unselected = alternativeRoutes.filter(
      (r) => r.id !== selectedRouteId && r.coordinates.length >= 2,
    );

    unselected.forEach((alt, idx) => {
      const layerId = `cp-alt-route-${idx}`;
      altLayerIdsRef.current.push(layerId);
      map.addSource(layerId, {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: { routeId: alt.id },
          geometry: { type: 'LineString', coordinates: alt.coordinates },
        },
      });
      map.addLayer({
        id: layerId,
        type: 'line',
        source: layerId,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': mode === 'dark' ? '#334155' : '#94a3b8',
          'line-width': 6,
          'line-opacity': 0.86,
        },
      });
      const summary = planSummaryById.get(alt.id);
      for (const stop of summary?.stops ?? []) {
        if (stop.lng == null || stop.lat == null || recommendedIds.has(stop.stationId)) continue;
        const marker = document.createElement('button');
        marker.type = 'button';
        marker.className = 'grid h-6 w-6 place-items-center rounded-full border-2 border-white bg-slate-600 text-xs text-white shadow';
        marker.textContent = '⚡';
        marker.title = `${alt.label} · ${stop.stationName} · ${formatDuration(stop.chargeDurationMin)}`;
        marker.setAttribute('aria-label', marker.title);
        marker.onclick = () => onSelectRouteRef.current?.(alt.id);
        occupied.push([stop.lng, stop.lat]);
        markersRef.current.push(new maplibregl.Marker({ element: marker }).setLngLat([stop.lng, stop.lat]).addTo(map));
      }

      // Place single compact delta pill furthest from active stop pills
      let bestMid = alt.coordinates[Math.floor(alt.coordinates.length * (idx === 0 ? 0.58 : 0.4))];
      let bestSep = -1;
      const sampleStep = Math.max(1, Math.floor(alt.coordinates.length / 22));
      for (
        let i = Math.floor(alt.coordinates.length * 0.22);
        i < alt.coordinates.length * 0.78;
        i += sampleStep
      ) {
        const pt = alt.coordinates[i]!;
        let minDist = Infinity;
        for (const [lng, lat] of occupied) {
          const d = Math.hypot(pt[0] - lng, pt[1] - lat);
          if (d < minDist) minDist = d;
        }
        if (minDist > bestSep) {
          bestSep = minDist;
          bestMid = pt;
        }
      }

      if (bestMid) {
        const sum = planSummaryById.get(alt.id);
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.style.zIndex = '4';
        pill.className =
          'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold shadow-md transition hover:scale-105 whitespace-nowrap';
        pill.style.backgroundColor = mode === 'dark' ? '#1e293b' : '#ffffff';
        pill.style.borderColor = mode === 'dark' ? 'rgba(148,163,184,0.3)' : 'rgba(15,23,42,0.18)';
        occupied.push(bestMid);
        const number = alternativeRoutes.findIndex((r) => r.id === alt.id) + 1;
        pill.style.color = mode === 'dark' ? '#e2e8f0' : '#0f172a';
        pill.textContent = sum?.feasible
          ? `${number} · ${formatDuration(sum.totalJourneyTimeMin)} · ${sum.stopsCount} stop${sum.stopsCount === 1 ? '' : 's'}`
          : `${number} · Route gap`;
        pill.title = alt.label;
        pill.onclick = () => onSelectRouteRef.current?.(alt.id);
        markersRef.current.push(
          new maplibregl.Marker({ element: pill }).setLngLat(bestMid).addTo(map),
        );
      }
    });

    // 3. Selected route brightly lit in sustainable EV emerald (subtle halo casing)
    upsertLineLayer(map, 'cp-route-casing', coordinates, {
      'line-color': mode === 'dark' ? '#064e3b' : '#ffffff',
      'line-width': 9,
      'line-opacity': 0.88,
    });
    upsertLineLayer(map, 'cp-route-main', coordinates, {
      'line-color': mode === 'dark' ? '#34d399' : '#059669',
      'line-width': 4.8,
      'line-opacity': 1,
    });

    for (const id of ['cp-route-casing', 'cp-route-main']) {
      if (map.getLayer(id)) map.moveLayer(id);
    }

    // Dynamic missed-stop recovery paths (Move Forward green, Go Back amber/red dashed)
    upsertLineLayer(map, 'cp-decision-back', goBackRoute ?? [], {
      'line-color': goBackSafe ? '#f59e0b' : '#ef4444',
      'line-width': 4.5,
      'line-dasharray': [2, 1.5],
      'line-opacity': 0.96,
    });
    upsertLineLayer(map, 'cp-decision-forward', moveForwardRoute ?? [], {
      'line-color': moveForwardSafe ? '#22c55e' : '#ef4444',
      'line-width': 4.5,
      'line-opacity': 0.96,
    });

    // 4. Clean minimal endpoint dots matching modern navigation UI (blue ring Start, solid dark Dest)
    if (coordinates.length >= 2) {
      const aEl = document.createElement('div');
      aEl.style.zIndex = '5';
      aEl.className =
        'grid h-6 w-6 place-items-center rounded-full border-2 border-white bg-emerald-700 text-xs font-bold text-white shadow-md';
      aEl.textContent = 'A';
      aEl.title = startSocPct !== null ? `Start (${Math.round(startSocPct)}%)` : 'Start';
      markersRef.current.push(
        new maplibregl.Marker({ element: aEl, anchor: 'center' })
          .setLngLat(coordinates[0]!)
          .addTo(map),
      );

      const bEl = document.createElement('div');
      bEl.style.zIndex = '5';
      bEl.className =
        'grid h-6 w-6 place-items-center rounded-full border-2 border-white bg-slate-900 text-xs font-bold text-white shadow-md';
      bEl.textContent = 'B';
      bEl.title = arrivalSocPct !== null ? `Destination (${Math.round(arrivalSocPct)}%)` : 'Destination';
      markersRef.current.push(
        new maplibregl.Marker({ element: bEl, anchor: 'center' })
          .setLngLat(coordinates[coordinates.length - 1]!)
          .addTo(map),
      );
    }

    // 5. Ultra-clean charging duration pills (emerald dot + compact duration, crisp 1px border)
    for (const s of stops) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.style.zIndex = '6';
      pill.setAttribute('aria-label', `${s.stationName}, ${formatDuration(s.chargeDurationMin)}, ${formatInr(s.estimatedCostInr)}`);
      pill.className =
        mode === 'dark'
          ? 'flex items-center gap-1.5 rounded-full bg-[#111827] px-2 py-0.5 text-[11px] font-semibold text-[#f9fafb] border border-white/20 shadow-sm transition-transform hover:scale-105 whitespace-nowrap tabular-nums'
          : 'flex items-center gap-1.5 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111827] border border-[#e5e7eb] shadow-sm transition-transform hover:scale-105 whitespace-nowrap tabular-nums';
      const dot = document.createElement('span');
      dot.style.cssText =
        'display:inline-block;width:6px;height:6px;border-radius:999px;background:#059669;flex-shrink:0;';
      const label = document.createElement('span');
      label.textContent = `${formatDuration(s.chargeDurationMin)} · ${formatInr(s.estimatedCostInr)}`;
      pill.appendChild(dot);
      pill.appendChild(label);
      pill.onclick = (ev) => {
        ev.stopPropagation();
        const full: MapCorridorStation = stationLookup.get(s.stationId) ?? {
          id: s.stationId,
          name: s.stationName,
          operatorName: s.operatorName,
          city: s.city,
          lat: s.lat,
          lng: s.lng,
          connectorCodes: [s.connectorCode],
          maxPowerKw: s.effectivePowerKw,
          pricePerKwhInr: null,
          currentStatus: s.stationStatus,
          isSimulated: s.isSimulated,
        };
        onSelectStationRef.current?.(full, s);
      };

      markersRef.current.push(
        new maplibregl.Marker({ element: pill }).setLngLat([s.lng, s.lat]).addTo(map),
      );
    }

    const fitCoords =
      (goBackRoute?.length ?? 0) >= 2 || (moveForwardRoute?.length ?? 0) >= 2
        ? [...(goBackRoute ?? []), ...(moveForwardRoute ?? [])]
        : [...coordinates, ...unselected.flatMap((r) => r.coordinates)];

    if (fitCoords.length >= 2 && !followVehicle) {
      const bounds = new maplibregl.LngLatBounds();
      for (const c of fitCoords) bounds.extend(c);
      const compact = map.getContainer().clientWidth < 768;
      map.fitBounds(bounds, {
        padding: {
          top: 64,
          bottom: compact && panelOpen ? Math.round(map.getContainer().clientHeight * 0.66) : Math.min(bottomInsetPx, map.getContainer().clientHeight * 0.5),
          left: compact ? 30 : panelOpen ? 436 : 56,
          right: 76,
        },
        maxZoom: 11,
        duration: 460,
      });
    }
  };

  const applyMapLabelLang = (m: maplibregl.Map, targetLang: 'en' | 'hi') => {
    try {
      const style = m.getStyle();
      if (!style?.layers) return;
      const expr =
        targetLang === 'hi'
          ? [
              'coalesce',
              ['get', 'name:hi'],
              ['get', 'name_hi'],
              ['get', 'name:en'],
              ['get', 'name_en'],
              ['get', 'name'],
            ]
          : ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']];

      for (const layer of style.layers) {
        if (layer.type !== 'symbol' || layer.id === CLUSTER_COUNT_ID) continue;
        const layout = layer.layout as Record<string, unknown> | undefined;
        if (!layout || !('text-field' in layout)) continue;
        const srcLayer = (layer as { 'source-layer'?: string })['source-layer'] ?? '';
        if (
          srcLayer.includes('place') ||
          srcLayer.includes('boundary') ||
          layer.id.includes('place') ||
          layer.id.includes('label')
        ) {
          m.setLayoutProperty(layer.id, 'text-field', expr);
        }
      }
    } catch {
      // Ignore if tile style schema doesn't expose mutable text-field layers
    }
  };

  const drawRef = useRef<(m: maplibregl.Map) => void>(() => {});
  drawRef.current = drawEverything;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: mode === 'dark' ? DARK_STYLE : LIGHT_STYLE,
      center: [78.9629, 20.5937],
      zoom: 4.5,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.on('load', () => {
      applyMapLabelLang(map, langRef.current);
      drawRef.current(map);
    });
    map.on('click', (e) => {
      if (addPinModeRef.current && onMapClickRef.current) {
        onMapClickRef.current(e.lngLat.lat, e.lngLat.lng);
        return;
      }
      if ((e.originalEvent.target as Element)?.closest('.maplibregl-marker')) return;
      const layers = ['cp-route-main', ...altLayerIdsRef.current].filter((id) => map.getLayer(id));
      if (layers.length) {
        const road = map.queryRenderedFeatures(e.point, { layers })[0];
        if (road?.properties?.routeId) onSelectRouteRef.current?.(road.properties.routeId);
      }
    });
    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      vehicleMarker.current?.remove();
      vehicleMarker.current = null;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !livePosition) {
      vehicleMarker.current?.remove();
      vehicleMarker.current = null;
      return;
    }
    if (!vehicleMarker.current) {
      const car = document.createElement('div');
      car.className = 'grid h-10 w-10 place-items-center rounded-full border-2 border-white bg-emerald-700 text-xl shadow-lg';
      car.style.zIndex = '8';
      car.textContent = '🚙';
      car.setAttribute('role', 'img');
      car.setAttribute('aria-label', 'Vehicle position');
      vehicleMarker.current = new maplibregl.Marker({ element: car }).setLngLat(livePosition).addTo(map);
    } else {
      vehicleMarker.current.setLngLat(livePosition);
    }
    if (followVehicle) {
      const { clientWidth, clientHeight } = map.getContainer();
      map.easeTo({ center: livePosition, zoom: Math.max(14, map.getZoom()), duration: 350,
        padding: { top: 50, right: 12, bottom: clientWidth < 768 ? Math.round(clientHeight * 0.62) : 16,
          left: clientWidth < 768 ? 12 : 390 } });
    }
  }, [livePosition, followVehicle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = addPinMode ? 'crosshair' : '';
  }, [addPinMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusCenter) return;
    map.flyTo({ center: focusCenter, zoom: Math.max(map.getZoom(), 9.5), duration: 550 });
  }, [focusCenter]);

  const prevModeRef = useRef(mode);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || prevModeRef.current === mode) return;
    prevModeRef.current = mode;
    map.setStyle(mode === 'dark' ? DARK_STYLE : LIGHT_STYLE);
    map.once('style.load', () => {
      applyMapLabelLang(map, langRef.current);
      drawRef.current(map);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    applyMapLabelLang(map, lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) {
      drawRef.current(map);
    } else {
      const onReady = () => drawRef.current(map);
      map.once('load', onReady);
      return () => {
        map.off('load', onReady);
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    coordinates,
    alternativeRoutes,
    alternativeRoutePlans,
    selectedRouteId,
    stops,
    allStations,
    startSocPct,
    arrivalSocPct,
    showChargersLayer,
    followVehicle,
    goBackRoute,
    moveForwardRoute,
    goBackSafe,
    moveForwardSafe,
    panelOpen,
    bottomInsetPx,
  ]);

  return (
    <div className={`relative w-full overflow-hidden ${heightClass}`}>
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
