// Reading daily step totals from the phone's health store: Apple Health
// (HealthKit) on iOS, Health Connect on Android. See docs/HEALTH_SYNC.md.
//
// Only daily totals the health store computed itself are read. Built Daily
// never reads or stores raw samples (the web's docs/STEP_CHALLENGE.md, §3).

import type { DailyMetricSource } from '@/types/daily-metric';

/** The synced sources a phone can provide. Same keys the web and the Firestore rules use. */
export type HealthSource = Extract<DailyMetricSource, 'apple_health' | 'health_connect'>;

/**
 * Why health sync can't run here, so the UI can say something useful.
 * - `unsupported-platform`: web, or a platform with no health store.
 * - `needs-dev-build`: the native module isn't in this binary (Expo Go).
 * - `not-installed`: Android without the Health Connect app.
 * - `needs-update`: Health Connect is installed but too old.
 * - `device-unsupported`: e.g. an iPad without the Health app.
 */
export type HealthUnavailableReason =
  | 'unsupported-platform'
  | 'needs-dev-build'
  | 'not-installed'
  | 'needs-update'
  | 'device-unsupported';

export type HealthAvailability =
  | { available: true }
  | { available: false; reason: HealthUnavailableReason };

/**
 * What we know about the read-steps permission.
 * - `granted`: Health Connect confirmed it.
 * - `requested`: we asked. HealthKit never says whether reading was allowed
 *   (Apple hides it for privacy), so on iOS this is the best we can know.
 * - `not-requested`: never asked yet.
 * - `denied`: Health Connect says it isn't granted.
 */
export type HealthPermissionStatus = 'granted' | 'requested' | 'not-requested' | 'denied';

/** One local calendar day's total, as the health store reports it. */
export type DailyStepTotal = {
  /** The user's local day, `YYYY-MM-DD`. */
  date: string;
  value: number;
};

/** One local calendar day as an instant range: [start, end). */
export type DayWindow = {
  date: string;
  start: Date;
  end: Date;
};

/** Any source other than a typed number: the ones the ingest API accepts. */
export type SyncedSource = Exclude<DailyMetricSource, 'manual'>;

/** One item of the web's `POST /api/health/daily` batch. */
export type HealthDailyEntry = {
  date: string;
  metric: 'steps';
  value: number;
  source: SyncedSource;
};

/** What the app remembers on this device about a user's connection. */
export type HealthConnection = {
  source: HealthSource;
  connectedAt: string;
  /** ISO time of the last sync that reached the server, or null before the first. */
  lastSyncAt: string | null;
  /** Values last sent per day, so unchanged days aren't sent again. */
  lastSent: Record<string, number>;
};
