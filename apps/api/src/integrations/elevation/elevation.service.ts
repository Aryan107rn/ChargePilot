import type { ElevationSampleDTO } from '@chargepilot/shared';
import { getConfig } from '../../config/env.js';
import { CircuitBreaker, fetchWithRetry, haversineKm } from '../charging-providers/resilient-fetch.js';

const elevationBreaker = new CircuitBreaker({ failureThreshold: 3, openDurationMs: 60_000 });

export interface ElevationProfileResult {
  samples: ElevationSampleDTO[];
  gainM: number;
  lossM: number;
  source: 'OPEN_METEO_DEM' | 'UNAVAILABLE';
}

function downsampleCoordinates(
  coords: Array<[number, number]>,
  maxSamples: number,
): Array<{ lng: number; lat: number; distanceKm: number }> {
  if (coords.length === 0) return [];
  const cum: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(
      cum[i - 1]! + haversineKm(coords[i - 1]![1], coords[i - 1]![0], coords[i]![1], coords[i]![0]),
    );
  }
  const total = cum[cum.length - 1] ?? 0;
  if (coords.length <= maxSamples) {
    return coords.map(([lng, lat], i) => ({ lng, lat, distanceKm: Math.round(cum[i]! * 10) / 10 }));
  }

  const out: Array<{ lng: number; lat: number; distanceKm: number }> = [];
  for (let s = 0; s < maxSamples; s++) {
    const idx = Math.min(coords.length - 1, Math.round((s / (maxSamples - 1)) * (coords.length - 1)));
    const [lng, lat] = coords[idx]!;
    out.push({
      lng,
      lat,
      distanceKm: Math.round(((total * idx) / Math.max(1, coords.length - 1)) * 10) / 10,
    });
  }
  return out;
}

/**
 * Fetches real DEM terrain elevations along ANY route polyline via Open-Meteo Elevation API.
 * Returns source='UNAVAILABLE' honestly if unreachable — never invents fake hills.
 */
export async function fetchRouteElevationProfile(
  coords: Array<[number, number]>,
  totalDistanceKm: number,
): Promise<ElevationProfileResult> {
  if (coords.length < 2 || !elevationBreaker.canExecute()) {
    return {
      samples: [
        { distanceKm: 0, elevationM: 0 },
        { distanceKm: totalDistanceKm, elevationM: 0 },
      ],
      gainM: 0,
      lossM: 0,
      source: 'UNAVAILABLE',
    };
  }

  const pts = downsampleCoordinates(coords, 28);
  const lats = pts.map((p) => p.lat.toFixed(4)).join(',');
  const lngs = pts.map((p) => p.lng.toFixed(4)).join(',');

  try {
    const cfg = getConfig();
    const res = await fetchWithRetry(
      `${cfg.OPEN_METEO_BASE_URL}/v1/elevation?latitude=${lats}&longitude=${lngs}`,
      {},
      { timeoutMs: 4500, retries: 0 },
    );
    if (!res.ok) {
      elevationBreaker.recordFailure();
      return { samples: [], gainM: 0, lossM: 0, source: 'UNAVAILABLE' };
    }
    const json = (await res.json()) as { elevation?: number[] };
    const elevs = json.elevation;
    if (!Array.isArray(elevs) || elevs.length !== pts.length) {
      elevationBreaker.recordFailure();
      return { samples: [], gainM: 0, lossM: 0, source: 'UNAVAILABLE' };
    }

    const samples: ElevationSampleDTO[] = pts.map((p, idx) => ({
      distanceKm: Math.round((p.distanceKm / Math.max(1, pts[pts.length - 1]!.distanceKm)) * totalDistanceKm * 10) / 10,
      elevationM: Math.round(elevs[idx] ?? 0),
    }));

    let gainM = 0;
    let lossM = 0;
    for (let i = 1; i < samples.length; i++) {
      const diff = samples[i]!.elevationM - samples[i - 1]!.elevationM;
      if (diff > 6) gainM += diff;
      else if (diff < -6) lossM += Math.abs(diff);
    }

    elevationBreaker.recordSuccess();
    return { samples, gainM: Math.round(gainM), lossM: Math.round(lossM), source: 'OPEN_METEO_DEM' };
  } catch {
    elevationBreaker.recordFailure();
    return { samples: [], gainM: 0, lossM: 0, source: 'UNAVAILABLE' };
  }
}
