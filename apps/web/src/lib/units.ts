export type DistanceUnits = 'METRIC' | 'IMPERIAL';

export const KM_TO_MI = 0.621371;

export function formatDistance(km: number, units: DistanceUnits): string {
  if (units === 'IMPERIAL') {
    const mi = km * KM_TO_MI;
    return `${mi >= 100 ? Math.round(mi) : Math.round(mi * 10) / 10} mi`;
  }
  return `${km >= 100 ? Math.round(km) : Math.round(km * 10) / 10} km`;
}

export function formatSpeed(kmh: number, units: DistanceUnits): string {
  if (units === 'IMPERIAL') {
    return `${Math.round(kmh * KM_TO_MI)} mph`;
  }
  return `${Math.round(kmh)} km/h`;
}

export function formatDuration(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} min`;
  if (rem === 0) return `${h} h`;
  return `${h} h ${rem} min`;
}

export function formatDeltaDuration(deltaMinutes: number): string {
  const m = Math.round(deltaMinutes);
  if (m <= 0) return 'Fastest';
  return `+${formatDuration(m)}`;
}

export function formatEnergyRate(whPerKm: number, units: DistanceUnits): string {
  if (units === 'IMPERIAL') {
    return `${Math.round(whPerKm / KM_TO_MI)} Wh/mi`;
  }
  return `${Math.round(whPerKm)} Wh/km`;
}

export function addMinutesToIso(baseIso: string, offsetMin: number): Date {
  const parsed = Date.parse(baseIso);
  const baseMs = Number.isFinite(parsed) ? parsed : Date.now();
  return new Date(baseMs + offsetMin * 60_000);
}

export function formatClockTime(baseIso: string, offsetMin: number): string {
  const d = addMinutesToIso(baseIso, offsetMin);
  return d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function getDayOffset(baseIso: string, offsetMin: number): number {
  const parsed = Date.parse(baseIso);
  const baseDate = new Date(Number.isFinite(parsed) ? parsed : Date.now());
  const target = addMinutesToIso(baseIso, offsetMin);
  const startOfBase = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate()).getTime();
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  return Math.max(0, Math.round((startOfTarget - startOfBase) / 86_400_000));
}

export const INDIA_CPO_NETWORKS = [
  'Tata Power',
  'Statiq',
  'ChargeZone',
  'Jio-bp',
  'Zeon',
  'BPCL',
  'HPCL',
  'IndianOil',
  'Relux',
  'Kazam',
  'Bolt.Earth',
  'Magenta',
] as const;

export const AMENITY_OPTIONS = [
  'Restroom',
  'Dining',
  'Coffee',
  'Wi-Fi',
  '24/7 Open',
  'Highway plaza',
] as const;
