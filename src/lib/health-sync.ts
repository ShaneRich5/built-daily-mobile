import { normalizeDailyMetricValue } from '@/lib/daily-metrics';
import {
  addDays,
  clockLabel,
  dateFromKey,
  dateKey,
  daysBetween,
  monthDayLabel,
} from '@/lib/date-keys';
import type { DailyMetricsDay } from '@/types/daily-metric';
import type {
  DailyStepTotal,
  DayWindow,
  HealthDailyEntry,
  HealthPermissionStatus,
  HealthSource,
  HealthUnavailableReason,
  SyncedSource,
} from '@/types/health';

// Pure rules for reading steps from Apple Health / Health Connect and sending
// them to Built Daily. No I/O and no React, so all of it is unit tested.

/** Days covered by a normal sync: today and the 6 before, so a missed night backfills. */
export const HEALTH_SYNC_DAYS = 7;

/**
 * Days covered by the first sync after connecting. The web's ingest API takes
 * at most 31 entries per call, and 31 days covers any monthly challenge.
 */
export const HEALTH_FIRST_SYNC_DAYS = 31;

/** The web's `DAILY_METRIC_MAX_BATCH`. */
export const HEALTH_API_MAX_BATCH = 31;

/** Foreground syncs are skipped when the last one is this recent. "Sync now" ignores it. */
export const HEALTH_AUTO_SYNC_INTERVAL_MS = 15 * 60 * 1000;

/** How long per-day "last sent" values are remembered. */
const LAST_SENT_KEEP_DAYS = HEALTH_FIRST_SYNC_DAYS;

/**
 * The days to read, oldest first, ending today. The first sync after
 * connecting reaches further back.
 */
export function syncDateKeys(todayKey: string, isFirstSync: boolean): string[] {
  const count = isFirstSync ? HEALTH_FIRST_SYNC_DAYS : HEALTH_SYNC_DAYS;
  const keys: string[] = [];
  for (let back = count - 1; back >= 0; back--) keys.push(addDays(todayKey, -back));
  return keys;
}

/** Every day from `fromKey` to `toKey` inclusive, oldest first; empty when reversed. */
export function dateKeysBetween(fromKey: string, toKey: string): string[] {
  const count = daysBetween(fromKey, toKey) + 1;
  if (!dateFromKey(fromKey) || !dateFromKey(toKey) || count < 1) return [];
  return Array.from({ length: count }, (_, i) => addDays(fromKey, i));
}

/**
 * The instants a local calendar day covers: local midnight to the next local
 * midnight. Built from calendar fields, so a 23- or 25-hour DST day is right.
 * Null for a key that isn't a real day.
 */
export function dayWindow(key: string): DayWindow | null {
  const start = dateFromKey(key);
  if (!start) return null;
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  return { date: key, start, end };
}

/** Windows for a list of days, skipping anything that isn't a real day. */
export function dayWindows(keys: readonly string[]): DayWindow[] {
  return keys.map(dayWindow).filter((window): window is DayWindow => window !== null);
}

/**
 * Turns the health store's daily totals into an ingest batch for `source`.
 *
 * - Values are rounded and bounds-checked with the same rule as the web and
 *   the Firestore rules (0–100,000 steps); anything outside is dropped.
 * - A day with 0 steps is dropped: it means the phone recorded nothing (often
 *   a day before the user had it), and a 0 would only add an empty day.
 * - Days after `todayKey` are dropped (a clock or time zone glitch).
 * - One entry per day; if a day repeats, the last one wins.
 */
export function buildHealthBatch(
  totals: readonly DailyStepTotal[],
  source: HealthSource,
  todayKey: string,
): HealthDailyEntry[] {
  const byDate = new Map<string, HealthDailyEntry>();
  for (const total of totals) {
    if (!dateFromKey(total.date) || total.date > todayKey) continue;
    const value = normalizeDailyMetricValue('steps', total.value);
    if (value == null || value === 0) continue;
    byDate.set(total.date, { date: total.date, metric: 'steps', value, source });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Entries whose value differs from what this device last sent for that day. */
export function changedEntries(
  entries: readonly HealthDailyEntry[],
  lastSent: Readonly<Record<string, number>>,
): HealthDailyEntry[] {
  return entries.filter((entry) => lastSent[entry.date] !== entry.value);
}

/** Splits a batch into calls the ingest API accepts. */
export function chunkBatch<T>(entries: readonly T[], size = HEALTH_API_MAX_BATCH): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < entries.length; i += size) chunks.push(entries.slice(i, i + size));
  return chunks;
}

/** Records what was just sent, forgetting days older than the sync window. */
export function nextLastSent(
  lastSent: Readonly<Record<string, number>>,
  sent: readonly HealthDailyEntry[],
  todayKey: string,
): Record<string, number> {
  const oldest = addDays(todayKey, -(LAST_SENT_KEEP_DAYS - 1));
  const next: Record<string, number> = {};
  for (const [date, value] of Object.entries(lastSent)) {
    if (date >= oldest) next[date] = value;
  }
  for (const entry of sent) next[entry.date] = entry.value;
  return next;
}

/** Whether a foreground sync should run, given when the last one did. */
export function shouldAutoSync(
  lastSyncAt: string | null,
  now: Date,
  minIntervalMs = HEALTH_AUTO_SYNC_INTERVAL_MS,
): boolean {
  if (!lastSyncAt) return true;
  const last = Date.parse(lastSyncAt);
  if (!Number.isFinite(last)) return true;
  // A clock moved backwards also syncs, rather than waiting it out.
  return now.getTime() - last >= minIntervalMs || last > now.getTime();
}

/** "Just now", "12 min ago", "Today at 9:14 AM", "Yesterday at 6:02 PM", or "Nov 24". */
export function lastSyncLabel(lastSyncAt: string | null, now: Date): string {
  if (!lastSyncAt) return 'Not synced yet';
  const at = new Date(lastSyncAt);
  if (!Number.isFinite(at.getTime())) return 'Not synced yet';

  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;

  const days = daysBetween(dateKey(at), dateKey(now));
  if (days === 0) return `Today at ${clockLabel(at)}`;
  if (days === 1) return `Yesterday at ${clockLabel(at)}`;
  return monthDayLabel(dateKey(at));
}

/**
 * What disconnecting `source` has to do to one day so the source's number is
 * gone and the day re-resolves (docs/STEP_CHALLENGE.md, Privacy).
 *
 * The Firestore rules let the app change only `sources.manual`, so the app
 * can't remove a synced key in place. Instead the day doc is deleted, the
 * typed number (if any) is written back by the app, and any other synced
 * sources are sent back through the ingest API. Nothing else is lost.
 *
 * Null when the day has nothing from `source`.
 */
export type SourceRemovalPlan = {
  dateKey: string;
  /** The typed number to write back, or null. */
  manual: number | null;
  /** Other synced sources to send back through the ingest API. */
  restore: { source: SyncedSource; value: number }[];
};

export function planSourceRemoval(
  day: DailyMetricsDay,
  source: HealthSource,
): SourceRemovalPlan | null {
  const sources = day.metrics.steps?.sources;
  if (!sources?.[source]) return null;

  const restore: SourceRemovalPlan['restore'] = [];
  for (const [key, stored] of Object.entries(sources)) {
    if (key === 'manual' || key === source || !stored) continue;
    restore.push({ source: key as SyncedSource, value: stored.value });
  }
  restore.sort((a, b) => a.source.localeCompare(b.source));

  return { dateKey: day.dateKey, manual: sources.manual?.value ?? null, restore };
}

/** The health store's name for each platform's source. */
export const HEALTH_SOURCE_NAMES: Record<HealthSource, string> = {
  apple_health: 'Apple Health',
  health_connect: 'Health Connect',
};

/** Why sync can't run here, in a sentence the user can act on. */
export function healthUnavailableMessage(reason: HealthUnavailableReason): string {
  switch (reason) {
    case 'needs-dev-build':
      return 'Step syncing needs the installed Built Daily app. It doesn’t work in Expo Go. You can still type your steps on Home.';
    case 'not-installed':
      return 'Install Health Connect from the Play Store to sync your steps. You can still type them on Home.';
    case 'needs-update':
      return 'Update Health Connect from the Play Store, then come back to connect.';
    case 'device-unsupported':
      return 'This device doesn’t have Apple Health. You can still type your steps on Home.';
    case 'unsupported-platform':
      return 'Steps sync from Apple Health on iPhone and from Health Connect on Android. Here you can type them on Home.';
  }
}

/** A short status for the permission, for the Settings card. */
export function healthPermissionLabel(status: HealthPermissionStatus): string {
  switch (status) {
    case 'granted':
      return 'Allowed';
    case 'requested':
      return 'Asked';
    case 'denied':
      return 'Turned off';
    case 'not-requested':
      return 'Not asked yet';
  }
}
