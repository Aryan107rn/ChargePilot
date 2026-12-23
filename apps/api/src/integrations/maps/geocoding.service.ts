import { getConfig } from '../../config/env.js';
import { CircuitBreaker, fetchWithRetry, TtlCache } from '../charging-providers/resilient-fetch.js';

export interface GeocodeResult {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lng: number;
  source: 'NOMINATIM_OSM' | 'LOCAL_FALLBACK';
}

export const INDIA_FALLBACK_PLACES: Array<{ label: string; subtitle: string; lat: number; lng: number }> = [
  { label: 'Mumbai', subtitle: 'Maharashtra, India', lat: 19.076, lng: 72.8777 },
  { label: 'Delhi', subtitle: 'New Delhi, India', lat: 28.6139, lng: 77.209 },
  { label: 'Bengaluru', subtitle: 'Karnataka, India', lat: 12.9716, lng: 77.5946 },
  { label: 'Hyderabad', subtitle: 'Telangana, India', lat: 17.385, lng: 78.4867 },
  { label: 'Chennai', subtitle: 'Tamil Nadu, India', lat: 13.0827, lng: 80.2707 },
  { label: 'Kolkata', subtitle: 'West Bengal, India', lat: 22.5726, lng: 88.3639 },
  { label: 'Pune', subtitle: 'Maharashtra, India', lat: 18.5204, lng: 73.8567 },
  { label: 'Nagpur', subtitle: 'Maharashtra, India', lat: 21.1458, lng: 79.0882 },
  { label: 'Ahmedabad', subtitle: 'Gujarat, India', lat: 23.0225, lng: 72.5714 },
  { label: 'Jaipur', subtitle: 'Rajasthan, India', lat: 26.9124, lng: 75.7873 },
  { label: 'Surat', subtitle: 'Gujarat, India', lat: 21.1702, lng: 72.8311 },
  { label: 'Nashik', subtitle: 'Maharashtra, India', lat: 19.9975, lng: 73.7898 },
  { label: 'Chhatrapati Sambhajinagar', subtitle: 'Maharashtra, India', lat: 19.8762, lng: 75.3433 },
  { label: 'Aurangabad', subtitle: 'Maharashtra, India', lat: 19.8762, lng: 75.3433 },
  { label: 'Kochi', subtitle: 'Kerala, India', lat: 9.9312, lng: 76.2673 },
  { label: 'Goa (Panaji)', subtitle: 'Goa, India', lat: 15.4909, lng: 73.8278 },
  { label: 'Indore', subtitle: 'Madhya Pradesh, India', lat: 22.7196, lng: 75.8577 },
  { label: 'Bhopal', subtitle: 'Madhya Pradesh, India', lat: 23.2599, lng: 77.4126 },
  { label: 'Chandigarh', subtitle: 'Chandigarh, India', lat: 30.7333, lng: 76.7794 },
  { label: 'Lucknow', subtitle: 'Uttar Pradesh, India', lat: 26.8467, lng: 80.9462 },
  { label: 'Agra', subtitle: 'Uttar Pradesh, India', lat: 27.1767, lng: 78.0081 },
  { label: 'Mysuru', subtitle: 'Karnataka, India', lat: 12.2958, lng: 76.6394 },
  { label: 'Coimbatore', subtitle: 'Tamil Nadu, India', lat: 11.0168, lng: 76.9558 },
  { label: 'Vijayawada', subtitle: 'Andhra Pradesh, India', lat: 16.5062, lng: 80.648 },
  { label: 'Visakhapatnam', subtitle: 'Andhra Pradesh, India', lat: 17.6868, lng: 83.2185 },
  { label: 'Vadodara', subtitle: 'Gujarat, India', lat: 22.3072, lng: 73.1812 },
  { label: 'Thane', subtitle: 'Maharashtra, India', lat: 19.2183, lng: 72.9781 },
  { label: 'Kolhapur', subtitle: 'Maharashtra, India', lat: 16.705, lng: 74.2433 },
  { label: 'Amravati', subtitle: 'Maharashtra, India', lat: 20.932, lng: 77.7523 },
  { label: 'Wardha', subtitle: 'Maharashtra, India', lat: 20.7453, lng: 78.6022 },
  { label: 'Igatpuri', subtitle: 'Maharashtra, India', lat: 19.6967, lng: 73.5626 },
  { label: 'Lonavala', subtitle: 'Maharashtra, India', lat: 18.7557, lng: 73.4091 },
  { label: 'Thiruvananthapuram', subtitle: 'Kerala, India', lat: 8.5241, lng: 76.9366 },
  { label: 'Madurai', subtitle: 'Tamil Nadu, India', lat: 9.9252, lng: 78.1198 },
  { label: 'Mangaluru', subtitle: 'Karnataka, India', lat: 12.9141, lng: 74.856 },
  { label: 'Udaipur', subtitle: 'Rajasthan, India', lat: 24.5854, lng: 73.7125 },
  { label: 'Jodhpur', subtitle: 'Rajasthan, India', lat: 26.2389, lng: 73.0243 },
  { label: 'Dehradun', subtitle: 'Uttarakhand, India', lat: 30.3165, lng: 78.0322 },
  { label: 'Shimla', subtitle: 'Himachal Pradesh, India', lat: 31.1048, lng: 77.1734 },
  { label: 'Guwahati', subtitle: 'Assam, India', lat: 26.1445, lng: 91.7362 },
  { label: 'Bhubaneswar', subtitle: 'Odisha, India', lat: 20.2961, lng: 85.8245 },
  { label: 'Patna', subtitle: 'Bihar, India', lat: 25.5941, lng: 85.1376 },
  { label: 'Ranchi', subtitle: 'Jharkhand, India', lat: 23.3441, lng: 85.3096 },
  { label: 'Raipur', subtitle: 'Chhattisgarh, India', lat: 21.2514, lng: 81.6296 },
  { label: 'Solapur', subtitle: 'Maharashtra, India', lat: 17.6599, lng: 75.9064 },
  { label: 'Jalna', subtitle: 'Maharashtra, India', lat: 19.8347, lng: 75.8816 },
  { label: 'Jalgaon', subtitle: 'Maharashtra, India', lat: 21.0077, lng: 75.5626 },
  { label: 'Akola', subtitle: 'Maharashtra, India', lat: 20.7002, lng: 77.0082 },
  { label: 'Shirdi', subtitle: 'Maharashtra, India', lat: 19.7645, lng: 74.4762 },
  { label: 'Mahabaleshwar', subtitle: 'Maharashtra, India', lat: 17.9237, lng: 73.6586 },
  { label: 'Ooty', subtitle: 'Tamil Nadu, India', lat: 11.4102, lng: 76.695 },
  { label: 'Noida', subtitle: 'Uttar Pradesh, India', lat: 28.5355, lng: 77.391 },
  { label: 'Alwar', subtitle: 'Rajasthan, India', lat: 27.553, lng: 76.6346 },
  { label: 'Rewari', subtitle: 'Haryana, India', lat: 28.192, lng: 76.619 },
  { label: 'Karjat', subtitle: 'Maharashtra, India', lat: 18.91, lng: 73.32 },
  { label: 'Tindivanam', subtitle: 'Tamil Nadu, India', lat: 12.234, lng: 79.655 },
  { label: 'Puducherry', subtitle: 'Puducherry, India', lat: 11.942, lng: 79.808 },
  { label: 'Tiruvannamalai', subtitle: 'Tamil Nadu, India', lat: 12.225, lng: 79.074 },
  { label: 'Khammam', subtitle: 'Telangana, India', lat: 17.247, lng: 80.151 },
  { label: 'Gurugram', subtitle: 'Haryana, India', lat: 28.4595, lng: 77.0266 },
];

const geoCache = new TtlCache<GeocodeResult[]>();
const geoBreaker = new CircuitBreaker({ failureThreshold: 3, openDurationMs: 45_000 });

export function searchLocalIndiaPlaces(query: string, limit = 8): GeocodeResult[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return INDIA_FALLBACK_PLACES.slice(0, limit).map((p, idx) => ({
      id: `local-${idx}-${p.label.toLowerCase()}`,
      label: p.label,
      subtitle: p.subtitle,
      lat: p.lat,
      lng: p.lng,
      source: 'LOCAL_FALLBACK',
    }));
  }
  return INDIA_FALLBACK_PLACES.filter(
    (p) => p.label.toLowerCase().includes(q) || p.subtitle.toLowerCase().includes(q),
  )
    .slice(0, limit)
    .map((p, idx) => ({
      id: `local-${idx}-${p.label.toLowerCase()}`,
      label: p.label,
      subtitle: p.subtitle,
      lat: p.lat,
      lng: p.lng,
      source: 'LOCAL_FALLBACK',
    }));
}

interface NominatimItem {
  place_id: number;
  name?: string;
  display_name: string;
  lat: string;
  lon: string;
}

export async function geocodeLocation(
  query: string,
  limit = 6,
  lang: 'en' | 'hi' = 'en',
): Promise<{
  results: GeocodeResult[];
  source: 'NOMINATIM_OSM' | 'LOCAL_FALLBACK';
  fromCache: boolean;
}> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return { results: searchLocalIndiaPlaces('', limit), source: 'LOCAL_FALLBACK', fromCache: false };
  }

  const cacheKey = `${lang}:${trimmed.toLowerCase()}`;
  const cached = geoCache.get(cacheKey);
  if (cached) {
    return { results: cached.slice(0, limit), source: cached[0]?.source ?? 'LOCAL_FALLBACK', fromCache: true };
  }

  if (!geoBreaker.canExecute()) {
    return { results: searchLocalIndiaPlaces(trimmed, limit), source: 'LOCAL_FALLBACK', fromCache: false };
  }

  try {
    const _cfg = getConfig();
    void _cfg;
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&limit=${limit}&q=${encodeURIComponent(trimmed)}`;
    const res = await fetchWithRetry(
      url,
      {
        headers: {
          'User-Agent': 'ChargePilot-India-EV/0.2 (location-autocomplete)',
          'Accept-Language': lang === 'hi' ? 'hi,en' : 'en',
        },
      },
      { timeoutMs: 4500, retries: 0 },
    );
    if (!res.ok) {
      geoBreaker.recordFailure();
      return { results: searchLocalIndiaPlaces(trimmed, limit), source: 'LOCAL_FALLBACK', fromCache: false };
    }

    const data = (await res.json()) as NominatimItem[];
    if (!Array.isArray(data) || data.length === 0) {
      return { results: searchLocalIndiaPlaces(trimmed, limit), source: 'LOCAL_FALLBACK', fromCache: false };
    }

    const results: GeocodeResult[] = data.map((item) => {
      const parts = item.display_name.split(',').map((s) => s.trim());
      const primary = item.name && item.name.length > 0 ? item.name : parts[0] ?? trimmed;
      const subtitle = parts.slice(1, 4).join(', ');
      return {
        id: `osm-place-${item.place_id}`,
        label: primary,
        subtitle: subtitle || 'India',
        lat: Number(item.lat),
        lng: Number(item.lon),
        source: 'NOMINATIM_OSM',
      };
    });

    geoBreaker.recordSuccess();
    geoCache.set(cacheKey, results, 10 * 60_000);
    return { results, source: 'NOMINATIM_OSM', fromCache: false };
  } catch {
    geoBreaker.recordFailure();
    return { results: searchLocalIndiaPlaces(trimmed, limit), source: 'LOCAL_FALLBACK', fromCache: false };
  }
}
