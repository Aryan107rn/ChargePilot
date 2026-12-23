import type { OptimizedPlanDTO, TripEventInput } from '@chargepilot/shared';
import { apiFetch } from './api';

const BUNDLE_KEY = 'chargepilot-offline-bundle';
const QUEUE_KEY = 'chargepilot-offline-events';

export interface OfflineJourneyBundle {
  tripId: string;
  savedAt: string;
  vehicleLabel: string;
  variantId: string;
  plan: OptimizedPlanDTO;
  emergencyNumbers: { national: string; highway: string };
}

export function saveOfflineBundle(bundle: OfflineJourneyBundle): void {
  try {
    localStorage.setItem(BUNDLE_KEY, JSON.stringify(bundle));
  } catch {
    // ignore quota errors
  }
}

export function loadOfflineBundle(): OfflineJourneyBundle | null {
  try {
    const raw = localStorage.getItem(BUNDLE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as OfflineJourneyBundle;
  } catch {
    return null;
  }
}

export function enqueueOfflineEvent(tripId: string, event: TripEventInput): number {
  const queue = listOfflineEvents();
  queue.push({ tripId, event });
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // ignore
  }
  return queue.length;
}

export function listOfflineEvents(): Array<{ tripId: string; event: TripEventInput }> {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as Array<{ tripId: string; event: TripEventInput }>;
  } catch {
    return [];
  }
}

export async function flushOfflineEvents(): Promise<{ synced: number; remaining: number }> {
  const queue = listOfflineEvents();
  if (queue.length === 0) return { synced: 0, remaining: 0 };

  const remaining: Array<{ tripId: string; event: TripEventInput }> = [];
  let synced = 0;

  for (const item of queue) {
    try {
      await apiFetch(`/trips/${item.tripId}/events`, {
        method: 'POST',
        body: JSON.stringify(item.event),
      });
      synced += 1;
    } catch {
      remaining.push(item);
    }
  }

  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  } catch {
    // ignore
  }
  return { synced, remaining: remaining.length };
}
