import { haversineKm } from '../../integrations/charging-providers/resilient-fetch.js';

export interface RouteProjection {
  distanceFromOriginKm: number;
  lateralKm: number;
  segmentIndex: number;
  projectedLng: number;
  projectedLat: number;
}

type Coordinates = Array<[number, number]>;
const boundsByRoute = new WeakMap<Coordinates, number[][]>();
const blockSize = 32;

function segmentBounds(coords: Coordinates) {
  let blocks = boundsByRoute.get(coords);
  if (blocks) return blocks;
  blocks = [];
  for (let start = 0; start < coords.length - 1; start += blockSize) {
    const points = coords.slice(start, start + blockSize + 1);
    const x = points.map(p => p[0]);
    const y = points.map(p => p[1]);
    blocks.push([Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]);
  }
  boundsByRoute.set(coords, blocks);
  return blocks;
}

/**
 * Computes cumulative road distances along a polyline in km.
 * Never scales naively across sparse vertices; works accurately on both full OSRM
 * polylines and multi-segment fallback routes.
 */
export function computeCumulativeDistancesKm(coords: Array<[number, number]>): number[] {
  const cum: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(
      cum[i - 1]! + haversineKm(coords[i - 1]![1], coords[i - 1]![0], coords[i]![1], coords[i]![0]),
    );
  }
  return cum;
}

/**
 * True point-to-segment projection along a route polyline (local equirectangular projection).
 * Fixes the vertex-only bug where highway chargers situated between distant vertices
 * were erroneously measured as 30-50 km off-route and dropped.
 */
export function projectPointOntoPolyline(
  lat: number,
  lng: number,
  coords: Array<[number, number]>,
  cumKm?: number[],
): RouteProjection {
  if (coords.length === 0) {
    return { distanceFromOriginKm: 0, lateralKm: Number.POSITIVE_INFINITY, segmentIndex: 0, projectedLng: lng, projectedLat: lat };
  }
  if (coords.length === 1) {
    const [pLng, pLat] = coords[0]!;
    return {
      distanceFromOriginKm: 0,
      lateralKm: haversineKm(lat, lng, pLat, pLng),
      segmentIndex: 0,
      projectedLng: pLng,
      projectedLat: pLat,
    };
  }

  const cumulative = cumKm ?? computeCumulativeDistancesKm(coords);
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * cosLat;

  let bestLateralKm = Number.POSITIVE_INFINITY;
  let bestAlongKm = 0;
  let bestSegIdx = 0;
  let bestLng = coords[0]![0];
  let bestLat = coords[0]![1];

  const blocks = segmentBounds(coords);
  for (let i = 0; i < coords.length - 1; i++) {
    if (i % blockSize === 0) {
      const box = blocks[i / blockSize]!;
      const dx = Math.max(0, box[0]! - lng, lng - box[1]!) * kmPerDegLng;
      const dy = Math.max(0, box[2]! - lat, lat - box[3]!) * kmPerDegLat;
      if (dx * dx + dy * dy > bestLateralKm * bestLateralKm) {
        i += blockSize - 1;
        continue;
      }
    }
    const [lngA, latA] = coords[i]!;
    const [lngB, latB] = coords[i + 1]!;

    const ax = (lngA - lng) * kmPerDegLng;
    const ay = (latA - lat) * kmPerDegLat;
    const bx = (lngB - lng) * kmPerDegLng;
    const by = (latB - lat) * kmPerDegLat;

    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;

    let t = 0;
    if (abLenSq > 1e-10) {
      t = -(ax * abx + ay * aby) / abLenSq;
      t = Math.max(0, Math.min(1, t));
    }

    const px = ax + t * abx;
    const py = ay + t * aby;
    const distKm = Math.sqrt(px * px + py * py);

    if (distKm < bestLateralKm) {
      bestLateralKm = distKm;
      const segLenKm = (cumulative[i + 1] ?? 0) - (cumulative[i] ?? 0);
      bestAlongKm = (cumulative[i] ?? 0) + t * segLenKm;
      bestSegIdx = i;
      bestLng = lngA + t * (lngB - lngA);
      bestLat = latA + t * (latB - latA);
    }
  }

  return {
    distanceFromOriginKm: Math.round(bestAlongKm * 10) / 10,
    lateralKm: Math.round(bestLateralKm * 10) / 10,
    segmentIndex: bestSegIdx,
    projectedLng: bestLng,
    projectedLat: bestLat,
  };
}

/** Slices exact polyline sub-route between two linear distances along the route */
export function slicePolylineBetweenKm(
  coords: Array<[number, number]>,
  fromKm: number,
  toKm: number,
): Array<[number, number]> {
  if (coords.length < 2) return coords;
  const startKm = Math.min(fromKm, toKm);
  const endKm = Math.max(fromKm, toKm);
  const cum = computeCumulativeDistancesKm(coords);
  const slice: Array<[number, number]> = [];
  for (let i = 0; i < coords.length; i++) {
    const d = cum[i] ?? 0;
    if (d >= startKm && d <= endKm) {
      slice.push(coords[i]!);
    }
  }
  if (slice.length < 2) {
    // Fallback to nearest start & end vertices
    let si = 0;
    let ei = coords.length - 1;
    for (let i = 0; i < cum.length; i++) {
      if ((cum[i] ?? 0) <= startKm) si = i;
      if ((cum[i] ?? 0) <= endKm) ei = i;
    }
    const pts = [coords[si]!, coords[Math.max(si, ei)]!];
    return fromKm > toKm ? pts.reverse() : pts;
  }
  return fromKm > toKm ? slice.reverse() : slice;
}
