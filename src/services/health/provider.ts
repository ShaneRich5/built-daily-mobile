import type {
  DailyStepTotal,
  HealthAvailability,
  HealthPermissionStatus,
  HealthSource,
  HealthUnavailableReason,
} from '@/types/health';

/**
 * The phone's health store, behind one platform-agnostic shape. Apple Health
 * (`healthkit.ios.ts`) and Health Connect (`health-connect.android.ts`) are
 * the only files that import a native health library; everything else talks
 * to this interface.
 */
export type HealthProvider = {
  /** The `sources.<key>` this provider writes. Null when there's no health store here. */
  source: HealthSource | null;
  /** Whether the health store can be used in this build, on this device. */
  isAvailable(): Promise<HealthAvailability>;
  /** Shows the system permission sheet for reading steps. */
  requestPermission(): Promise<HealthPermissionStatus>;
  getPermissionStatus(): Promise<HealthPermissionStatus>;
  /**
   * Each local day's step total from `fromDateKey` to `toDateKey` (inclusive),
   * as the health store totals it (it already merges phone and watch). Days
   * with no data may be left out.
   */
  readDailyStepTotals(fromDateKey: string, toDateKey: string): Promise<DailyStepTotal[]>;
  /** Opens the health store's own settings, where access can be changed or revoked. */
  openSettings(): Promise<void>;
};

/** A provider for builds and platforms without a health store: web, Expo Go. */
export function unavailableHealthProvider(reason: HealthUnavailableReason): HealthProvider {
  return {
    source: null,
    isAvailable: async () => ({ available: false, reason }),
    requestPermission: async () => 'not-requested',
    getPermissionStatus: async () => 'not-requested',
    readDailyStepTotals: async () => [],
    openSettings: async () => {},
  };
}
