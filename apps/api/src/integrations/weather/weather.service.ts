import { getConfig } from '../../config/env.js';
import { CircuitBreaker, fetchWithRetry, TtlCache } from '../charging-providers/resilient-fetch.js';

export interface RouteWeatherSummary {
  source: string;
  ambientTempC: number;
  rainIntensity: 'NONE' | 'LIGHT' | 'HEAVY';
  headwindKmh: number;
  windSpeedKmh: number;
  isFallback: boolean;
}

const weatherBreaker = new CircuitBreaker({ failureThreshold: 3, openDurationMs: 60_000 });
const weatherCache = new TtlCache<RouteWeatherSummary>();

export function seasonalIndiaFallback(monthIndex: number): RouteWeatherSummary {
  // Honest seasonal Maharashtra baseline when Open-Meteo is unreachable
  if (monthIndex >= 2 && monthIndex <= 4) {
    return {
      source: 'Seasonal India fallback (Summer)',
      ambientTempC: 39,
      rainIntensity: 'NONE',
      headwindKmh: 8,
      windSpeedKmh: 12,
      isFallback: true,
    };
  }
  if (monthIndex >= 5 && monthIndex <= 8) {
    return {
      source: 'Seasonal India fallback (Monsoon)',
      ambientTempC: 28,
      rainIntensity: 'LIGHT',
      headwindKmh: 12,
      windSpeedKmh: 18,
      isFallback: true,
    };
  }
  return {
    source: 'Seasonal India fallback (Post-monsoon/Winter)',
    ambientTempC: 27,
    rainIntensity: 'NONE',
    headwindKmh: 5,
    windSpeedKmh: 9,
    isFallback: true,
  };
}

export async function getWeatherAtPoint(lat: number, lng: number): Promise<RouteWeatherSummary> {
  const key = `${lat.toFixed(1)}:${lng.toFixed(1)}`;
  const cached = weatherCache.get(key);
  if (cached) return cached;

  if (!weatherBreaker.canExecute()) {
    return seasonalIndiaFallback(new Date().getMonth());
  }

  try {
    const cfg = getConfig();
    const url = `${cfg.OPEN_METEO_BASE_URL}/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=temperature_2m,precipitation,wind_speed_10m`;
    const res = await fetchWithRetry(url, {}, { timeoutMs: 5_000, retries: 0 });
    if (!res.ok) {
      weatherBreaker.recordFailure();
      return seasonalIndiaFallback(new Date().getMonth());
    }
    const json = (await res.json()) as {
      current?: { temperature_2m?: number; precipitation?: number; wind_speed_10m?: number };
    };
    const temp = json.current?.temperature_2m;
    const precip = json.current?.precipitation ?? 0;
    const wind = json.current?.wind_speed_10m ?? 0;
    if (typeof temp !== 'number') {
      weatherBreaker.recordFailure();
      return seasonalIndiaFallback(new Date().getMonth());
    }

    const summary: RouteWeatherSummary = {
      source: 'Open-Meteo Live Weather',
      ambientTempC: Math.round(temp * 10) / 10,
      rainIntensity: precip >= 5 ? 'HEAVY' : precip >= 0.4 ? 'LIGHT' : 'NONE',
      windSpeedKmh: Math.round(wind),
      headwindKmh: Math.round(wind * 0.4), // conservative partial headwind component
      isFallback: false,
    };
    weatherBreaker.recordSuccess();
    weatherCache.set(key, summary, 15 * 60_000);
    return summary;
  } catch {
    weatherBreaker.recordFailure();
    return seasonalIndiaFallback(new Date().getMonth());
  }
}
