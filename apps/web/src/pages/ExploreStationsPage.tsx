import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Info,
  MapPin,
  Navigation,
  Search,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { CorridorMap } from '../components/CorridorMap';
import type { ChargingStationSummaryDTO } from '@chargepilot/shared';

interface UnifiedStation {
  id: string;
  name: string;
  operatorName: string;
  networkName: string | null;
  fullAddress: string | null;
  state: string | null;
  district: string | null;
  city: string | null;
  postcode: string | null;
  lat: number;
  lng: number;
  connectorCodes: string[];
  currentTypes: Array<'AC' | 'DC'>;
  totalConnectors: number;
  maxPowerKw: number | null;
  pricingText: string | null;
  pricePerKwhInr: number | null;
  operationalStatus: string;
  liveAvailability: string;
  hasLiveStatus: boolean;
  openingHours: string | null;
  vehicleScope: string;
  dataFreshnessTier: string;
  dataConfidence: string;
  sourceNames: string[];
  sourceCount: number;
  sourceRecords: Array<{
    sourceName: string;
    sourceStationId: string;
    sourceLicense: string;
    sourceUpdatedAt: string | null;
  }>;
  lastUpdatedAt: string | null;
  lastVerifiedAt: string | null;
  distanceKm?: number;
}

interface FilterOptions {
  totalStations: number;
  generatedAt: string | null;
  states: Array<{ name: string; count: number }>;
  operators: Array<{ name: string; count: number }>;
  connectors: Array<{ code: string; count: number }>;
  powerTiersKw: number[];
  liveStatusStations: number;
  freshnessSummary: string;
}

const CITY_PRESETS = [
  { label: 'Nagpur', lat: 21.1458, lng: 79.0882, zoom: 10 },
  { label: 'Mumbai', lat: 19.076, lng: 72.8777, zoom: 10 },
  { label: 'Pune', lat: 18.5204, lng: 73.8567, zoom: 10 },
  { label: 'Delhi', lat: 28.6139, lng: 77.209, zoom: 10 },
  { label: 'Bengaluru', lat: 12.9716, lng: 77.5946, zoom: 10 },
  { label: 'Hyderabad', lat: 17.385, lng: 78.4867, zoom: 10 },
  { label: 'Chennai', lat: 13.0827, lng: 80.2707, zoom: 10 },
  { label: 'Jaipur', lat: 26.9124, lng: 75.7873, zoom: 10 },
  { label: 'Kochi', lat: 9.9312, lng: 76.2673, zoom: 10 },
  { label: 'Kolkata', lat: 22.5726, lng: 88.3639, zoom: 10 },
] as const;

function toMapSummary(s: UnifiedStation): ChargingStationSummaryDTO {
  return {
    id: s.id,
    name: s.name,
    operatorName: s.operatorName,
    networkId: null,
    networkName: s.networkName,
    networkCode: null,
    lat: s.lat,
    lng: s.lng,
    address: s.fullAddress ?? `${s.city ?? ''}, ${s.state ?? 'India'}`,
    city: s.city ?? s.district ?? 'India',
    state: s.state ?? 'India',
    highwayCode: null,
    carriagewayDirection: 'UNKNOWN',
    isWaysideAmenity: false,
    tollExitRequired: false,
    accessType: 'PUBLIC',
    is24x7: false,
    operatingHoursText: s.openingHours,
    currentStatus: s.operationalStatus as ChargingStationSummaryDTO['currentStatus'],
    lastStatusAt: null,
    lastVerifiedAt: s.lastVerifiedAt,
    isSimulated: false,
    distanceKm: s.distanceKm ?? null,
    maxPowerKw: s.maxPowerKw,
    primaryCurrentTypes: s.currentTypes,
    connectorCodes: s.connectorCodes.filter((c) => c !== 'LEV_AC') as ChargingStationSummaryDTO['connectorCodes'],
    lowestPricePerKwhInr: s.pricePerKwhInr,
    reliability: {
      score: s.sourceCount >= 2 ? 82 : null,
      confidenceLevel: s.sourceCount >= 2 ? 'MEDIUM' : 'INSUFFICIENT_DATA',
      observationCount: s.sourceCount,
      outageReportCount: 0,
      avgUptime30dPct: null,
      dataFreshnessHours: null,
      computedAt: s.lastUpdatedAt,
    },
    amenities: [],
    sourceName: s.sourceNames.join(', '),
    sourceType: s.sourceNames.some((n) => n.includes('Open Charge Map')) ? 'COMMUNITY' : 'OSM',
  };
}

export function ExploreStationsPage() {
  const [mode, setMode] = useState<'search' | 'nearby'>('nearby');
  const [queryText, setQueryText] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [operatorFilter, setOperatorFilter] = useState('');
  const [connectorFilter, setConnectorFilter] = useState('');
  const [currentType, setCurrentType] = useState<'' | 'AC' | 'DC'>('');
  const [minKw, setMinKw] = useState(0);
  const [exclude2W, setExclude2W] = useState(true);

  const [center, setCenter] = useState({ lat: 21.1458, lng: 79.0882, label: 'Nagpur' });
  const [radiusKm, setRadiusKm] = useState(50);
  const [focusCenter, setFocusCenter] = useState<{ lat: number; lng: number; zoom: number } | null>({
    lat: 21.1458,
    lng: 79.0882,
    zoom: 9.5,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDataInfo, setShowDataInfo] = useState(false);

  const filtersQuery = useQuery({
    queryKey: ['unified-station-filters'],
    queryFn: async () => {
      const res = await fetch('/api/stations/filters');
      if (!res.ok) throw new Error('Unable to load station filters');
      return (await res.json()) as FilterOptions;
    },
  });

  const stationsQuery = useQuery({
    queryKey: [
      'unified-stations',
      mode,
      queryText,
      stateFilter,
      operatorFilter,
      connectorFilter,
      currentType,
      minKw,
      exclude2W,
      center.lat,
      center.lng,
      radiusKm,
    ],
    queryFn: async () => {
      const p = new URLSearchParams({ limit: '200' });
      if (queryText.trim()) p.set('q', queryText.trim());
      if (stateFilter) p.set('state', stateFilter);
      if (operatorFilter) p.set('operator', operatorFilter);
      if (connectorFilter) p.set('connector', connectorFilter);
      if (currentType) p.set('currentType', currentType);
      if (minKw > 0) p.set('minKw', String(minKw));
      if (exclude2W) p.set('excludeTwoWheelers', 'true');

      const url =
        mode === 'nearby'
          ? `/api/stations/nearby?lat=${center.lat.toFixed(4)}&lng=${center.lng.toFixed(4)}&radius=${radiusKm}&${p.toString()}`
          : `/api/stations/search?${p.toString()}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('Unable to fetch stations');
      return (await res.json()) as { stations: UnifiedStation[]; total: number; generatedAt?: string };
    },
  });

  const detailQuery = useQuery({
    queryKey: ['unified-station-detail', selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => {
      const res = await fetch(`/api/stations/${encodeURIComponent(selectedId!)}`);
      if (!res.ok) throw new Error('Station not found');
      return (await res.json()) as { station: UnifiedStation };
    },
  });

  const stations = stationsQuery.data?.stations ?? [];
  const mapStations = useMemo(() => stations.map(toMapSummary), [stations]);
  const selected = detailQuery.data?.station ?? stations.find((s) => s.id === selectedId) ?? null;

  function locateMe() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      const next = { lat: pos.coords.latitude, lng: pos.coords.longitude, label: 'My location' };
      setCenter(next);
      setFocusCenter({ lat: next.lat, lng: next.lng, zoom: 11 });
      setMode('nearby');
    });
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 px-4 py-5 pr-16 sm:px-6 sm:pr-20">
      {/* Clean Header with compact count badge + (i) attribution tooltip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex flex-wrap items-center gap-2.5">
          <Link
            to="/"
            title="Back to map planner"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--cp-border)] bg-[var(--cp-panel)] text-[var(--cp-text-muted)] transition hover:text-[var(--cp-text)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--cp-text)]">
            Charging Stations
          </h1>
          {filtersQuery.data && (
            <span className="rounded-full border border-[var(--cp-border)] bg-[var(--cp-panel-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--cp-text-muted)] tabular-nums">
              {filtersQuery.data.totalStations.toLocaleString('en-IN')}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowDataInfo((v) => !v)}
            aria-label="Data source information"
            title="Data sources & live availability note"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--cp-text-muted)] transition hover:bg-[var(--cp-panel-subtle)] hover:text-[var(--cp-accent)]"
          >
            <Info className="h-4 w-4" />
          </button>

          {showDataInfo && (
            <div className="cp-panel absolute left-0 top-10 z-30 w-[min(360px,calc(100vw-3rem))] rounded-xl p-3 text-xs text-[var(--cp-text-muted)]">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-[var(--cp-text)]">Data Sources &amp; Status</p>
                <button
                  type="button"
                  onClick={() => setShowDataInfo(false)}
                  aria-label="Close info"
                  className="text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1 leading-relaxed">
                Merged from official BEE registry, reclaimchennai (ODbL v1.0), and Open Charge Map
                (CC BY 4.0). Live plug occupancy is marked <strong>UNKNOWN</strong> until a
                network OCPI feed is connected.
              </p>
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode('nearby')}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              mode === 'nearby'
                ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                : 'border-[var(--cp-border)] bg-[var(--cp-panel)] text-[var(--cp-text-muted)]'
            }`}
          >
            Nearby ({radiusKm} km)
          </button>
          <button
            type="button"
            onClick={() => setMode('search')}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              mode === 'search'
                ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                : 'border-[var(--cp-border)] bg-[var(--cp-panel)] text-[var(--cp-text-muted)]'
            }`}
          >
            All India Search
          </button>
          <button
            type="button"
            onClick={locateMe}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-panel)] px-3 py-2 text-xs font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
          >
            <Navigation className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
            Near me
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="cp-panel grid gap-2.5 rounded-2xl p-3.5 md:grid-cols-6">
        <div className="relative md:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--cp-text-subtle)]" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => {
              setQueryText(e.target.value);
              if (e.target.value.trim().length >= 2) setMode('search');
            }}
            placeholder="Search city, station, address, operator..."
            className="w-full rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] py-2 pl-9 pr-3 text-xs text-[var(--cp-text)] outline-none focus:border-[var(--cp-accent)]"
          />
        </div>

        <select
          value={stateFilter}
          onChange={(e) => {
            setStateFilter(e.target.value);
            if (e.target.value) setMode('search');
          }}
          className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-2 text-xs text-[var(--cp-text)]"
        >
          <option value="">All States / UTs</option>
          {(filtersQuery.data?.states ?? []).map((st) => (
            <option key={st.name} value={st.name}>
              {st.name} ({st.count})
            </option>
          ))}
        </select>

        <select
          value={operatorFilter}
          onChange={(e) => {
            setOperatorFilter(e.target.value);
            if (e.target.value) setMode('search');
          }}
          className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-2 text-xs text-[var(--cp-text)]"
        >
          <option value="">All Operators</option>
          {(filtersQuery.data?.operators ?? []).map((op) => (
            <option key={op.name} value={op.name}>
              {op.name} ({op.count})
            </option>
          ))}
        </select>

        <select
          value={connectorFilter}
          onChange={(e) => setConnectorFilter(e.target.value)}
          className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-2 text-xs text-[var(--cp-text)]"
        >
          <option value="">All Connectors</option>
          {(filtersQuery.data?.connectors ?? []).map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} ({c.count})
            </option>
          ))}
        </select>

        <select
          value={minKw}
          onChange={(e) => setMinKw(Number(e.target.value))}
          className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-2 text-xs text-[var(--cp-text)]"
        >
          <option value={0}>Any Power (kW)</option>
          <option value={7}>7+ kW</option>
          <option value={22}>22+ kW</option>
          <option value={30}>30+ kW (DC Fast)</option>
          <option value={60}>60+ kW</option>
          <option value={120}>120+ kW</option>
        </select>

        <div className="flex flex-wrap items-center gap-2 md:col-span-6">
          {(['', 'DC', 'AC'] as const).map((ct) => (
            <button
              key={ct || 'ALL'}
              type="button"
              onClick={() => setCurrentType(ct)}
              className={`rounded-full border px-3 py-1 text-[11px] font-medium ${
                currentType === ct
                  ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                  : 'border-[var(--cp-border)] bg-[var(--cp-canvas)] text-[var(--cp-text-muted)]'
              }`}
            >
              {ct || 'AC + DC'}
            </button>
          ))}

          <label className="ml-1 inline-flex items-center gap-1.5 text-[11px] text-[var(--cp-text-muted)]">
            <input
              type="checkbox"
              checked={exclude2W}
              onChange={(e) => setExclude2W(e.target.checked)}
              className="accent-[var(--cp-accent)]"
            />
            Hide 2W/3W-only
          </label>

          {mode === 'nearby' && (
            <select
              value={radiusKm}
              onChange={(e) => setRadiusKm(Number(e.target.value))}
              className="rounded-full border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-1 text-[11px] text-[var(--cp-text)]"
            >
              {[10, 25, 50, 100, 200].map((r) => (
                <option key={r} value={r}>
                  Radius: {r} km
                </option>
              ))}
            </select>
          )}

          <div className="ml-auto flex flex-wrap gap-1.5">
            {CITY_PRESETS.slice(0, 7).map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => {
                  setCenter({ lat: c.lat, lng: c.lng, label: c.label });
                  setFocusCenter({ lat: c.lat, lng: c.lng, zoom: c.zoom });
                  setMode('nearby');
                }}
                className="rounded-full border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-2.5 py-1 text-[10px] font-medium text-[var(--cp-text)] hover:border-[var(--cp-accent-border)]"
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split: List + Map + Detail Panel */}
      <div className="grid gap-4 lg:grid-cols-[380px_1fr]">
        {/* Station List */}
        <div className="cp-panel flex h-[600px] flex-col overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-[var(--cp-border)] px-4 py-2.5 text-xs">
            <span className="font-semibold text-[var(--cp-text)]">
              {stationsQuery.isLoading
                ? 'Loading stations...'
                : `${(stationsQuery.data?.total ?? 0).toLocaleString('en-IN')} matching (showing ${stations.length})`}
            </span>
            {mode === 'nearby' && (
              <span className="text-[10px] text-[var(--cp-text-subtle)]">Near {center.label}</span>
            )}
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {stations.map((s) => {
              const active = selectedId === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(s.id);
                    setFocusCenter({ lat: s.lat, lng: s.lng, zoom: 13 });
                  }}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    active
                      ? 'border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)]'
                      : 'border-[var(--cp-border)] bg-[var(--cp-canvas)]/70 hover:border-[var(--cp-accent-border)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--cp-text)]">{s.name}</span>
                    {s.distanceKm !== undefined && (
                      <span className="shrink-0 font-mono text-[10px] text-[var(--cp-accent)]">
                        {s.distanceKm} km
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[var(--cp-text-muted)]">
                    {s.operatorName} · {s.city ?? s.district ?? s.state ?? 'India'}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums">
                    <span className="font-medium text-[var(--cp-accent)]">
                      <Zap className="mr-0.5 inline h-3 w-3" />
                      {s.maxPowerKw ? `${s.maxPowerKw} kW` : 'Power N/A'}
                    </span>
                    <span className="text-[var(--cp-text-muted)]">
                      {s.connectorCodes.join(', ') || 'Unknown'}
                    </span>
                    {s.pricePerKwhInr !== null && (
                      <span className="font-medium text-[var(--cp-ok)]">₹{s.pricePerKwhInr}/kWh</span>
                    )}
                  </div>
                </button>
              );
            })}
            {!stationsQuery.isLoading && stations.length === 0 && (
              <div className="py-12 text-center text-xs text-[var(--cp-text-muted)]">
                No charging stations match these filters.
              </div>
            )}
          </div>
        </div>

        {/* Map + Overlay Detail Panel */}
        <div className="relative h-[600px] overflow-hidden rounded-2xl border border-[var(--cp-border)]">
          <CorridorMap
            stations={mapStations}
            selectedStationId={selectedId}
            onSelectStation={(st) => setSelectedId(st.id)}
            focusCenter={focusCenter}
          />

          {selected && (
            <div className="cp-panel absolute bottom-3 right-3 top-3 z-20 flex w-[min(340px,calc(100%-1.5rem))] flex-col overflow-hidden rounded-2xl">
              <div className="flex items-start justify-between gap-2 border-b border-[var(--cp-border)] p-4">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--cp-accent)]">
                    {selected.operatorName}
                  </div>
                  <h2 className="mt-0.5 text-sm font-bold text-[var(--cp-text)]">{selected.name}</h2>
                  <p className="mt-0.5 text-[11px] text-[var(--cp-text-muted)]">
                    {[selected.city, selected.district, selected.state].filter(Boolean).join(', ')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="rounded-lg p-1 text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
                <div className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)]/80 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--cp-text)]">Availability & Freshness</span>
                    <span className="rounded-full border border-[var(--cp-border)] px-2 py-0.5 font-mono text-[10px] text-[var(--cp-warn)]">
                      {selected.liveAvailability}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-[10px] text-[var(--cp-text-muted)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
                    Tier: <strong>{selected.dataFreshnessTier}</strong> · Confidence:{' '}
                    <strong>{selected.dataConfidence}</strong>
                  </div>
                  {selected.lastUpdatedAt && (
                    <div className="mt-1 text-[10px] text-[var(--cp-text-subtle)]">
                      Updated: {new Date(selected.lastUpdatedAt).toLocaleDateString('en-IN')}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)]/60 p-3">
                  <div className="font-semibold text-[var(--cp-text)]">Technical details</div>
                  <div className="font-mono text-[11px] text-[var(--cp-accent)]">
                    {selected.maxPowerKw ? `${selected.maxPowerKw} kW max` : 'Power unknown'} ·{' '}
                    {selected.totalConnectors} connector(s)
                  </div>
                  <div className="text-[11px] text-[var(--cp-text-muted)]">
                    Plugs: {selected.connectorCodes.join(', ') || 'Unknown'} ({selected.currentTypes.join('/') || 'N/A'})
                  </div>
                  <div className="text-[11px] text-[var(--cp-text-muted)]">
                    Pricing: {selected.pricingText ?? (selected.pricePerKwhInr ? `₹${selected.pricePerKwhInr}/kWh` : 'Unknown')}
                  </div>
                  {selected.fullAddress && (
                    <div className="flex items-start gap-1.5 pt-1 text-[11px] text-[var(--cp-text-muted)]">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{selected.fullAddress}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)]/60 p-3">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--cp-text)]">
                    <Info className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
                    Source Provenance ({selected.sourceRecords.length})
                  </div>
                  {selected.sourceRecords.map((sr, i) => (
                    <div
                      key={`${sr.sourceName}-${sr.sourceStationId}-${i}`}
                      className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-panel)] p-2 text-[10px]"
                    >
                      <div className="font-semibold text-[var(--cp-text)]">{sr.sourceName}</div>
                      <div className="text-[var(--cp-text-muted)]">{sr.sourceLicense}</div>
                      <div className="font-mono text-[var(--cp-text-subtle)]">
                        ID: {sr.sourceStationId}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
