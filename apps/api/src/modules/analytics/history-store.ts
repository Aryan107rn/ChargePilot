import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JourneyAnalyticsReportDTO } from '@chargepilot/shared';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HISTORY_STORE_PATH = resolve(__dirname, '../../../data/local-history.json');

export function loadPersistedReports(): JourneyAnalyticsReportDTO[] {
  if (!existsSync(HISTORY_STORE_PATH)) return [];
  try {
    const parsed = JSON.parse(readFileSync(HISTORY_STORE_PATH, 'utf8')) as {
      reports?: JourneyAnalyticsReportDTO[];
    };
    return Array.isArray(parsed.reports) ? parsed.reports : [];
  } catch {
    return [];
  }
}

export function savePersistedReports(reports: JourneyAnalyticsReportDTO[]): void {
  mkdirSync(dirname(HISTORY_STORE_PATH), { recursive: true });
  writeFileSync(
    HISTORY_STORE_PATH,
    JSON.stringify({ updatedAt: new Date().toISOString(), reports }, null, 2),
    'utf8',
  );
}
