import { randomUUID } from 'node:crypto';
import type {
  NotificationDTO,
  NotificationKind,
  NotificationSeverity,
} from '@chargepilot/shared';

export interface NotificationDraft {
  tripId: string | null;
  kind: NotificationKind;
  severity: NotificationSeverity;
  title: string;
  body: string;
  dedupKey: string;
}

const DEFAULT_DEDUP_WINDOW_MS = 10 * 60_000; // 10 minutes

/**
 * Pure deduplicated notification emitter.
 * Prevents alert spam during rapid GPS updates or repeated recalculation cycles.
 */
export class NotificationDeduplicator {
  private readonly history: NotificationDTO[] = [];
  private readonly lastSentByKey = new Map<string, number>();

  emit(draft: NotificationDraft, nowMs = Date.now(), windowMs = DEFAULT_DEDUP_WINDOW_MS): NotificationDTO | null {
    const prev = this.lastSentByKey.get(draft.dedupKey);
    if (prev !== undefined && nowMs - prev < windowMs) {
      return null;
    }

    const notification: NotificationDTO = {
      id: randomUUID(),
      tripId: draft.tripId,
      kind: draft.kind,
      severity: draft.severity,
      title: draft.title,
      body: draft.body,
      dedupKey: draft.dedupKey,
      readAt: null,
      createdAt: new Date(nowMs).toISOString(),
    };
    this.lastSentByKey.set(draft.dedupKey, nowMs);
    this.history.unshift(notification);
    if (this.history.length > 200) this.history.pop();
    return notification;
  }

  list(): NotificationDTO[] {
    return this.history;
  }

  markRead(id: string): NotificationDTO | null {
    const item = this.history.find((n) => n.id === id);
    if (!item) return null;
    item.readAt = new Date().toISOString();
    return item;
  }

  markAllRead(): number {
    const now = new Date().toISOString();
    let count = 0;
    for (const item of this.history) {
      if (!item.readAt) {
        item.readAt = now;
        count++;
      }
    }
    return count;
  }
}
