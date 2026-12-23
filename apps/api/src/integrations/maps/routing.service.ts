import type { ElevationSampleDTO, LatLngInput, RouteAlternativeDTO } from '@chargepilot/shared';
import { computeCumulativeDistancesKm, projectPointOntoPolyline } from '../../modules/charging-optimizer/geometry.js';
import { INDIA_FALLBACK_PLACES } from './geocoding.service.js';
import { getConfig } from '../../config/env.js';
import { CircuitBreaker, fetchWithRetry, haversineKm, TtlCache } from '../charging-providers/resilient-fetch.js';
import { fetchRouteElevationProfile } from '../elevation/elevation.service.js';

export interface RouteRequest {
  origin: LatLngInput;
  destination: LatLngInput;
  waypoints?: LatLngInput[];
  includeAlternatives?: boolean;
}

export interface MapRoutingProvider {
  readonly name: string;
  calculateRoutes(req: RouteRequest): Promise<RouteAlternativeDTO[]>;
}

/** Deterministic Samruddhi Mahamarg & NH53 polylines (Nagpur <-> Mumbai) with realistic Ghat elevation */
const SAMRUDDHI_WAYPOINTS: Array<[number, number, number]> = [
  // [lng, lat, elevationM]
  [79.0882, 21.1458, 310], // Nagpur
  [78.5964, 20.8245, 290], // Wardha
  [77.7815, 20.7312, 345], // Amravati
  [77.4933, 20.4839, 410], // Karanja
  [76.5784, 20.1456, 520], // Mehkar
  [75.8879, 19.8698, 505], // Jalna
  [75.3433, 19.9182, 575], // Chh. Sambhajinagar
  [74.7324, 19.9191, 515], // Vaijapur
  [73.9981, 19.8453, 645], // Sinnar / Nashik
  [73.5626, 19.6967, 586], // Igatpuri (Kasara Ghat top)
  [73.32, 19.48, 220],     // Mid Kasara Ghat descent
  [73.1128, 19.3016, 40],  // Thane / Amane
  [72.8777, 19.076, 14],   // Mumbai
];

const NH53_WAYPOINTS: Array<[number, number, number]> = [
  [79.0882, 21.1458, 310],
  [78.60, 20.74, 285],
  [77.75, 20.93, 343], // Amravati NH53
  [77.00, 20.70, 285], // Akola
  [76.19, 20.53, 260], // Malkapur
  [75.56, 21.00, 210], // Jalgaon
  [74.77, 20.90, 240], // Dhule
  [74.54, 20.55, 420], // Malegaon
  [73.79, 20.00, 585], // Nashik
  [73.56, 19.70, 586], // Igatpuri
  [73.32, 19.48, 220], // Kasara Ghat
  [72.98, 19.22, 18],  // Thane
  [72.8777, 19.076, 14],
];

function computeElevationStats(samples: ElevationSampleDTO[]): { gainM: number; lossM: number } {
  let gainM = 0;
  let lossM = 0;
  for (let i = 1; i < samples.length; i++) {
    const diff = samples[i]!.elevationM - samples[i - 1]!.elevationM;
    if (diff > 5) gainM += diff; // ignore tiny sensor noise
    else if (diff < -5) lossM += Math.abs(diff);
  }
  return { gainM: Math.round(gainM), lossM: Math.round(lossM) };
}

function buildRouteFromPoints(
  id: string,
  label: string,
  provider: RouteAlternativeDTO['provider'],
  points: Array<[number, number, number]>,
  avgSpeedKmh: number,
  roadFactor: number,
  tollEstimateInr: number | null,
  warnings: string[],
): RouteAlternativeDTO {
  const coordinates: Array<[number, number]> = points.map(([lng, lat]) => [lng, lat]);
  const elevationProfile: ElevationSampleDTO[] = [];
  let cumulativeKm = 0;
  elevationProfile.push({ distanceKm: 0, elevationM: points[0]![2] });

  for (let i = 1; i < points.length; i++) {
    const [lng1, lat1] = points[i - 1]!;
    const [lng2, lat2, ele2] = points[i]!;
    cumulativeKm += haversineKm(lat1, lng1, lat2, lng2) * roadFactor;
    elevationProfile.push({
      distanceKm: Math.round(cumulativeKm * 10) / 10,
      elevationM: ele2,
    });
  }

  const distanceKm = Math.round(cumulativeKm * 10) / 10;
  const durationMin = Math.round((distanceKm / avgSpeedKmh) * 60);
  const { gainM, lossM } = computeElevationStats(elevationProfile);

  return {
    id,
    label,
    provider,
    coordinates,
    distanceKm,
    durationMin,
    tollEstimateInr,
    tollIsApproximate: tollEstimateInr !== null,
    elevationGainM: gainM,
    elevationLossM: lossM,
    elevationProfile,
    warnings,
  };
}

export function isNagpurMumbaiCorridor(origin: LatLngInput, dest: LatLngInput): 'WESTBOUND' | 'EASTBOUND' | null {
  const nearNagpur = (p: LatLngInput) => haversineKm(p.lat, p.lng, 21.1458, 79.0882) < 60;
  const nearMumbai = (p: LatLngInput) => haversineKm(p.lat, p.lng, 19.076, 72.8777) < 60;
  if (nearNagpur(origin) && nearMumbai(dest)) return 'WESTBOUND';
  if (nearMumbai(origin) && nearNagpur(dest)) return 'EASTBOUND';
  return null;
}

export function buildFallbackRoutes(req: RouteRequest): RouteAlternativeDTO[] {
  const corridorDir = isNagpurMumbaiCorridor(req.origin, req.destination);
  if (corridorDir && !req.waypoints?.length) {
    const mainPts =
      corridorDir === 'WESTBOUND' ? SAMRUDDHI_WAYPOINTS : [...SAMRUDDHI_WAYPOINTS].reverse();
    const altPts =
      corridorDir === 'WESTBOUND' ? NH53_WAYPOINTS : [...NH53_WAYPOINTS].reverse();

    const routes: RouteAlternativeDTO[] = [
      buildRouteFromPoints(
        'samruddhi-mahamarg',
        'Samruddhi Mahamarg (Expressway)',
        'CORRIDOR_FIXTURE',
        mainPts,
        92,
        1.13,
        1350,
        [
          'Using built-in Nagpur–Mumbai corridor fixture (connect OSRM/Mappls for live traffic).',
          corridorDir === 'EASTBOUND'
            ? 'Steep uphill climb at Kasara Ghat (Igatpuri) significantly increases energy demand.'
            : 'Kasara Ghat descent recovers partial energy via capped regenerative braking.',
        ],
      ),
    ];

    if (req.includeAlternatives !== false) {
      routes.push(
        buildRouteFromPoints(
          'nh53-alt',
          'Old NH53 / Nashik Highway (Alt)',
          'CORRIDOR_FIXTURE',
          altPts,
          68,
          1.17,
          820,
          [
            'Slower average speed lowers aerodynamic drag vs expressway.',
            'More frequent town amenities and off-highway chargers.',
          ],
        ),
      );
    }
    return routes;
  }

  // Generic India city-pair fallback using geodesic interpolation with highway factor
  const allPts: LatLngInput[] = [req.origin, ...(req.waypoints ?? []), req.destination];
  const interpolated: Array<[number, number, number]> = [];
  for (let i = 0; i < allPts.length - 1; i++) {
    const a = allPts[i]!;
    const b = allPts[i + 1]!;
    const steps = 8;
    for (let s = 0; s <= steps; s++) {
      if (i > 0 && s === 0) continue;
      const t = s / steps;
      interpolated.push([a.lng + (b.lng - a.lng) * t, a.lat + (b.lat - a.lat) * t, 300]);
    }
  }

  return [
    buildRouteFromPoints(
      'estimated-direct',
      'Estimated Highway Route',
      'ESTIMATED_FALLBACK',
      interpolated,
      78,
      1.18,
      null,
      [
        'Fallback route estimate used because live OSRM routing was unreachable.',
        'Elevation profile unavailable in offline fallback; assume ±10% uncertainty.',
      ],
    ),
  ];
}

interface Road {
  distance: number;
  duration: number;
  geometry: { coordinates: Array<[number, number]> };
  via?: string;
  legs?: Array<{
    distance: number;
    duration: number;
    summary?: string;
    steps?: Array<{ distance: number; name?: string; ref?: string }>;
  }>;
  snaps?: number[];
}

// Rank the roads by distance travelled, not the number of turn instructions.
export function roadLabels(roads: Road[]): string[] {
  const ranked = roads.map((road) => {
    const lengths = new Map<string, number>();
    for (const leg of road.legs ?? []) {
      for (const step of leg.steps ?? []) {
        const ref = step.ref?.trim().replace(/^(NH|SH|NE)(?=\d)/i, '$1 ');
        const name = step.name?.trim();
        const label = name && /expressway|mahamarg/i.test(name) ? name : ref || name;
        if (label && step.distance > 0) lengths.set(label, (lengths.get(label) ?? 0) + step.distance);
      }
    }
    const names = [...lengths].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    if (!names.length && road.legs?.[0]?.summary) names.push(road.legs[0].summary);
    return names;
  });
  return roads.map((road, index) => {
    const names = ranked[index]!;
    const main = road.via ?? names[0];
    if (!main) return `Route ${index + 1}`;
    const same = ranked.filter((other, i) => i !== index && other[0] === main);
    const branch = same.length && names.find((name) => same.every((other) => !other.includes(name)));
    return branch ? `Via ${main} and ${branch}` : `Via ${main}`;
  });
}

// When the router only returns one road, look for a different corridor via a
// known town. Only the router supplies road geometry, never the via point itself.
function viaTowns(road: Road) {
  const points = road.geometry.coordinates;
  const cum = computeCumulativeDistancesKm(points);
  const length = cum.at(-1)!;
  if (length < 50) return [];
  return INDIA_FALLBACK_PLACES.map((town) => {
    const projection = projectPointOntoPolyline(town.lat, town.lng, points, cum);
    return { town, offset: projection.lateralKm / length, fraction: projection.distanceFromOriginKm / length };
  }).filter(({ fraction, offset }) =>
    fraction > 0.18 && fraction < 0.82 && offset > 0.055 && offset < 0.26,
  ).sort((a, b) =>
    Math.abs(a.offset - 0.12) + 0.2 * Math.abs(a.fraction - 0.5)
    - Math.abs(b.offset - 0.12) - 0.2 * Math.abs(b.fraction - 0.5),
  ).filter((entry, i, all) =>
    all.findIndex(({ town }) => town.lat === entry.town.lat && town.lng === entry.town.lng) === i,
  ).slice(0, 2);
}

function distinctCorridor(road: Road, prior: Road) {
  const coords = road.geometry.coordinates;
  const existing = prior.geometry.coordinates;
  const cum = computeCumulativeDistancesKm(existing);
  const threshold = Math.max(0.1, Math.min(4, prior.distance / 100000));
  // Compare by road distance so dense geometry in cities does not dominate.
  const lengths = computeCumulativeDistancesKm(coords);
  let different = 0;
  let index = 0;
  for (let i = 1; i < 40; i++) {
    const target = lengths.at(-1)! * i / 40;
    while (index < coords.length - 2 && lengths[index + 1]! < target) index++;
    const a = coords[index]!;
    const b = coords[index + 1]!;
    const t = (target - lengths[index]!) / Math.max(1e-8, lengths[index + 1]! - lengths[index]!);
    const lat = a[1] + (b[1] - a[1]) * t;
    const lng = a[0] + (b[0] - a[0]) * t;
    if (projectPointOntoPolyline(lat, lng, existing, cum).lateralKm > threshold) different++;
  }
  return different >= 4;
}

export class OsrmRoutingProvider implements MapRoutingProvider {
  private readonly roads = new TtlCache<RouteAlternativeDTO[]>();
  public readonly name = 'OSRM (OpenStreetMap)';
  private readonly breaker = new CircuitBreaker({ failureThreshold: 3, openDurationMs: 45_000 });

  async calculateRoutes(req: RouteRequest): Promise<RouteAlternativeDTO[]> {
    const key = JSON.stringify([req.includeAlternatives !== false, ...[req.origin, ...(req.waypoints ?? []), req.destination].map(p => [p.lng, p.lat])]);
    const cached = this.roads.get(key);
    if (cached) return cached;
    if (!this.breaker.canExecute()) {
      return buildFallbackRoutes(req);
    }
    const cfg = getConfig();
    const alternatives = req.includeAlternatives !== false;
    const requestRoads = async (via: LatLngInput[], extra = false): Promise<Road[]> => {
      const coords = [req.origin, ...via, req.destination]
        .map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
      const url = `${cfg.OSRM_BASE_URL}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=${alternatives}&alternatives=${alternatives && !extra ? 'true' : 'false'}`;
      const res = await fetchWithRetry(
        url,
        { headers: { 'User-Agent': 'ChargePilot-India-EV/0.1' } },
        extra ? { timeoutMs: 3500, retries: 0 } : { timeoutMs: 8000, retries: 1 },
      );
      if (!res.ok) return [];
      const data = await res.json() as { code?: string; routes?: Road[]; waypoints?: Array<{distance: number}> };
      if (data.code !== 'Ok') return [];
      for (const r of data.routes ?? []) r.snaps = data.waypoints?.map((w) => w.distance);
      return (data.routes ?? []).filter((r) =>
        r.distance > 0 && r.duration > 0 && (r.geometry?.coordinates?.length ?? 0) >= 2,
      );
    };

    try {
      const roads = await requestRoads(req.waypoints ?? []);
      const primary = roads[0];
      if (!primary) {
        this.breaker.recordFailure();
        return buildFallbackRoutes(req);
      }
      this.breaker.recordSuccess();
      const choices = [primary];
      if (alternatives) {
        for (const road of roads.slice(1)) {
          const duplicate = choices.some((prior) => prior.geometry.coordinates.length === road.geometry.coordinates.length
            && prior.geometry.coordinates.every(([x, y], i) => road.geometry.coordinates[i]![0] === x && road.geometry.coordinates[i]![1] === y));
          if (!duplicate) choices.push(road);
        }
        if (choices.length === 1 && !req.waypoints?.length) {
          // One supplemental corridor is enough for a useful alternative. The
          // previous loop queried every town and could add 10–20s to planning.
          for (const { town } of viaTowns(primary).slice(0, 1)) {
            const [road] = await requestRoads([town], true).catch(() => []);
            if (road && road.distance <= primary.distance * 1.35 && road.duration <= primary.duration * 1.5
              && choices.every((prior) => distinctCorridor(road, prior))) {
              choices.push({ ...road, via: town.label });
            }
          }
        }
      }
      const labels = roadLabels(choices);
      const routes = await Promise.all(
        choices.map(async (r, idx) => {
          const distanceKm = Math.round(r.distance / 100) / 10;
          const coordinates = r.geometry.coordinates;
          const elev = await fetchRouteElevationProfile(coordinates, distanceKm);
          const warnings = [
            'Live traffic and toll fees are not included in open OSRM routing.',
          ];
          if (elev.source === 'UNAVAILABLE') {
            warnings.push('Elevation data unavailable from Open-Meteo; flat-terrain fallback used.');
          }
          return {
            id: r.via ? `osrm-via-${r.via}` : `osrm-route-${idx + 1}`,
            label: labels[idx]!,
            provider: 'OSRM_OSM' as const,
            coordinates,
            distanceKm,
            durationMin: Math.round(r.duration / 60),
            legs: r.legs?.map((leg, i) => ({
              distanceKm: leg.distance / 1000, durationMin: leg.duration / 60, snapDistanceM: r.snaps?.[i + 1],
            })),
            tollEstimateInr: null,
            tollIsApproximate: false,
            elevationGainM: elev.gainM,
            elevationLossM: elev.lossM,
            elevationProfile: elev.samples,
            warnings,
          };
        }),
      );
      this.roads.set(key, routes, 15 * 60_000);
      return routes;
    } catch {
      this.breaker.recordFailure();
      return buildFallbackRoutes(req);
    }
  }
}
