import { dateKeysBetween, dayWindows } from '@/lib/health-sync';
import { loadNativeModule } from '@/services/health/native-module';
import type { HealthProvider } from '@/services/health/provider';
import type { DailyStepTotal, HealthPermissionStatus } from '@/types/health';

// Health Connect through react-native-health-connect. Read-only: the app asks
// for READ_STEPS (declared in app.json) and nothing else.

type HealthConnect = typeof import('react-native-health-connect');

const READ_STEPS = { accessType: 'read', recordType: 'Steps' } as const;

// SdkAvailabilityStatus from react-native-health-connect.
const SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED = 2;
const SDK_AVAILABLE = 3;

let healthConnect: HealthConnect | null | undefined;
function load(): HealthConnect | null {
  if (healthConnect === undefined) {
    healthConnect = loadNativeModule(
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      () => require('react-native-health-connect') as HealthConnect,
    );
  }
  return healthConnect;
}

/** The client must be initialized once before any other call. */
let initialized: Promise<boolean> | null = null;
async function ready(): Promise<HealthConnect> {
  const module = load();
  if (!module) throw new Error('Health Connect is not available in this build');
  initialized ??= module.initialize().catch(() => {
    initialized = null;
    return false;
  });
  if (!(await initialized)) throw new Error('Health Connect did not initialize');
  return module;
}

function hasReadSteps(permissions: readonly unknown[]): boolean {
  return permissions.some((permission) => {
    const p = permission as { accessType?: string; recordType?: string };
    return p.accessType === 'read' && p.recordType === 'Steps';
  });
}

export const healthConnectProvider: HealthProvider = {
  source: 'health_connect',

  async isAvailable() {
    const module = load();
    if (!module) return { available: false, reason: 'needs-dev-build' };
    try {
      const status = await module.getSdkStatus();
      if (status === SDK_AVAILABLE) return { available: true };
      if (status === SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
        return { available: false, reason: 'needs-update' };
      }
      return { available: false, reason: 'not-installed' };
    } catch {
      return { available: false, reason: 'not-installed' };
    }
  },

  async requestPermission(): Promise<HealthPermissionStatus> {
    const granted = await (await ready()).requestPermission([READ_STEPS]);
    return hasReadSteps(granted) ? 'granted' : 'denied';
  },

  async getPermissionStatus(): Promise<HealthPermissionStatus> {
    try {
      const granted = await (await ready()).getGrantedPermissions();
      // Health Connect doesn't say whether it asked before; the sync service
      // knows whether the user connected and reports `denied` from there.
      return hasReadSteps(granted) ? 'granted' : 'not-requested';
    } catch {
      return 'not-requested';
    }
  },

  async readDailyStepTotals(fromDateKey, toDateKey) {
    const module = await ready();
    const totals: DailyStepTotal[] = [];
    for (const window of dayWindows(dateKeysBetween(fromDateKey, toDateKey))) {
      // Health Connect's own aggregate removes duplicates between apps and
      // devices; the app never adds up records itself.
      const result = await module.aggregateRecord({
        recordType: 'Steps',
        timeRangeFilter: {
          operator: 'between',
          startTime: window.start.toISOString(),
          endTime: window.end.toISOString(),
        },
      });
      totals.push({ date: window.date, value: result.COUNT_TOTAL });
    }
    return totals;
  },

  async openSettings() {
    (await ready()).openHealthConnectSettings();
  },
};
