import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import type { ChargingStationSummaryDTO } from '@chargepilot/shared';
import { useThemeStore } from '../lib/theme-store';

const DARK_STYLE =
  (import.meta.env.VITE_MAP_STYLE_URL as string | undefined) ??
  'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const LIGHT_STYLE = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';

const SOURCE_ID = 'cp-explore-stations';
const CLUSTER_ID = 'cp-explore-clusters';
const COUNT_ID = 'cp-explore-cluster-count';
const POINT_ID = 'cp-explore-points';

interface CorridorMapProps {
  stations: ChargingStationSummaryDTO[];
  selectedStationId: string | null;
  onSelectStation: (station: ChargingStationSummaryDTO) => void;
  focusCenter?: { lat: number; lng: number; zoom?: number } | null;
  onMoveEnd?: (center: { lat: number; lng: number }) => void;
}

export function CorridorMap({
  stations,
  selectedStationId,
  onSelectStation,
  focusCenter,
  onMoveEnd,
}: CorridorMapProps) {
  const mode = useThemeStore((s) => s.mode);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const stationByIdRef = useRef<Map<string, ChargingStationSummaryDTO>>(new Map());
  const onSelectRef = useRef(onSelectStation);
  onSelectRef.current = onSelectStation;
  const onMoveEndRef = useRef(onMoveEnd);
  onMoveEndRef.current = onMoveEnd;
  const stationsRef = useRef(stations);
  stationsRef.current = stations;
  const selectedIdRef = useRef(selectedStationId);
  selectedIdRef.current = selectedStationId;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const upsertStationsLayer = (map: maplibregl.Map) => {
    const curStations = stationsRef.current;
    const curSelectedId = selectedIdRef.current;
    const curMode = modeRef.current;
    stationByIdRef.current = new Map(curStations.map((s) => [s.id, s]));
    const fc = {
      type: 'FeatureCollection' as const,
      features: curStations.map((s) => ({
        type: 'Feature' as const,
        properties: {
          id: s.id,
          selected: s.id === curSelectedId ? 1 : 0,
          isFast: (s.maxPowerKw ?? 0) >= 50 ? 1 : 0,
          available: s.currentStatus === 'AVAILABLE' ? 1 : 0,
        },
        geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] },
      })),
    };

    const existing = map.getSource(SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (existing) {
      existing.setData(fc);
      return;
    }

    map.addSource(SOURCE_ID, {
      type: 'geojson',
      data: fc,
      cluster: true,
      clusterMaxZoom: 12,
      clusterRadius: 48,
    });

    map.addLayer({
      id: CLUSTER_ID,
      type: 'circle',
      source: SOURCE_ID,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': curMode === 'dark' ? '#0f1d16' : '#ffffff',
        'circle-stroke-color': curMode === 'dark' ? 'rgba(52,211,153,0.65)' : 'rgba(5,150,105,0.48)',
        'circle-stroke-width': 1.5,
        'circle-radius': ['step', ['get', 'point_count'], 13, 15, 16, 50, 20],
        'circle-opacity': 0.94,
      },
    });

    map.addLayer({
      id: COUNT_ID,
      type: 'symbol',
      source: SOURCE_ID,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': 10,
      },
      paint: {
        'text-color': curMode === 'dark' ? '#f9fafb' : '#111827',
      },
    });

    map.addLayer({
      id: POINT_ID,
      type: 'circle',
      source: SOURCE_ID,
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': [
          'case',
          ['==', ['get', 'selected'], 1],
          '#059669',
          ['==', ['get', 'available'], 1],
          '#059669',
          ['==', ['get', 'isFast'], 1],
          curMode === 'dark' ? '#2dd4bf' : '#0d9488',
          curMode === 'dark' ? '#64748b' : '#6b7280',
        ],
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          5,
          ['case', ['==', ['get', 'selected'], 1], 8, 4],
          11,
          ['case', ['==', ['get', 'selected'], 1], 10, 6],
          14,
          ['case', ['==', ['get', 'selected'], 1], 12, 8],
        ],
        'circle-stroke-color': mode === 'dark' ? '#111110' : '#ffffff',
        'circle-stroke-width': ['case', ['==', ['get', 'selected'], 1], 2.5, 1.3],
      },
    });

    map.on('click', CLUSTER_ID, (e) => {
      const feat = map.queryRenderedFeatures(e.point, { layers: [CLUSTER_ID] })[0];
      const clusterId = feat?.properties?.cluster_id as number | undefined;
      const src = map.getSource(SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (clusterId === undefined || !src || feat?.geometry.type !== 'Point') return;
      src
        .getClusterExpansionZoom(clusterId)
        .then((zoom) => {
          map.easeTo({
            center: feat.geometry.type === 'Point' ? (feat.geometry.coordinates as [number, number]) : undefined,
            zoom,
            duration: 360,
          });
        })
        .catch(() => {});
    });

    map.on('click', POINT_ID, (e) => {
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (!id) return;
      const st = stationByIdRef.current.get(id);
      if (st) {
        onSelectRef.current(st);
        map.flyTo({ center: [st.lng, st.lat], zoom: Math.max(map.getZoom(), 11), duration: 400 });
      }
    });

    map.on('mouseenter', CLUSTER_ID, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', CLUSTER_ID, () => {
      map.getCanvas().style.cursor = '';
    });
    map.on('mouseenter', POINT_ID, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', POINT_ID, () => {
      map.getCanvas().style.cursor = '';
    });
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: mode === 'dark' ? DARK_STYLE : LIGHT_STYLE,
      center: [78.9629, 20.5937],
      zoom: 4.8,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
    map.on('load', () => upsertStationsLayer(map));
    map.on('moveend', () => {
      const c = map.getCenter();
      onMoveEndRef.current?.({ lat: c.lat, lng: c.lng });
    });
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusCenter) return;
    map.flyTo({
      center: [focusCenter.lng, focusCenter.lat],
      zoom: focusCenter.zoom ?? 10.5,
      essential: true,
    });
  }, [focusCenter]);

  const prevModeRef = useRef(mode);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || prevModeRef.current === mode) return;
    prevModeRef.current = mode;
    map.setStyle(mode === 'dark' ? DARK_STYLE : LIGHT_STYLE);
    map.once('style.load', () => upsertStationsLayer(map));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) {
      upsertStationsLayer(map);
    } else {
      const onIdle = () => upsertStationsLayer(map);
      map.once('load', onIdle);
      return () => {
        map.off('load', onIdle);
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stations, selectedStationId]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--cp-panel-subtle)]">
      <div ref={containerRef} className="h-full w-full" />
      <div className="cp-panel pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-3 rounded-lg px-3 py-1.5 text-[10px] text-[var(--cp-text-muted)]">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#0d9488]" />
          Fast DC (50+ kW)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#6b7280]" />
          Standard / Unknown kW
        </span>
      </div>
    </div>
  );
}
