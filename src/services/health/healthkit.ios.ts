import { Linking } from 'react-native';

import { dateKeysBetween, dayWindows } from '@/lib/health-sync';
import { loadNativeModule } from '@/services/health/native-module';
import type { HealthProvider } from '@/services/health/provider';
import type { DailyStepTotal, HealthPermissionStatus } from '@/types/health';

// Apple Health through @kingstinct/react-native-healthkit. Read-only: the app
// asks to read the step count and never asks to write.

type HealthKit = typeof import('@kingstinct/react-native-healthkit');

const STEPS = 'HKQuantityTypeIdentifierStepCount' as const;
const READ = { toRead: [STEPS] } as const;

// AuthorizationRequestStatus from @react-native-healthkit/core.
const UNNECESSARY = 2;

let healthKit: HealthKit | null | undefined;
function load(): HealthKit | null {
  if (healthKit === undefined) {
    healthKit = loadNativeModule(
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      () => require('@kingstinct/react-native-healthkit') as HealthKit,
    );
  }
  return healthKit;
}

async function required(): Promise<HealthKit> {
  const module = load();
  if (!module) throw new Error('HealthKit is not available in this build');
  return module;
}

export const healthKitProvider: HealthProvider = {
  source: 'apple_health',

  async isAvailable() {
    const module = load();
    if (!module) return { available: false, reason: 'needs-dev-build' };
    return module.isHealthDataAvailable()
      ? { available: true }
      : { available: false, reason: 'device-unsupported' };
  },

  async requestPermission(): Promise<HealthPermissionStatus> {
    await (await required()).requestAuthorization(READ);
    // HealthKit never tells an app whether reading was allowed; an empty
    // result is all a denied read looks like.
    return 'requested';
  },

  async getPermissionStatus(): Promise<HealthPermissionStatus> {
    const module = load();
    if (!module) return 'not-requested';
    const status = Number(await module.getRequestStatusForAuthorization(READ));
    // `unnecessary` means the sheet was already shown; `shouldRequest` and
    // `unknown` mean it hasn't been.
    return status === UNNECESSARY ? 'requested' : 'not-requested';
  },

  async readDailyStepTotals(fromDateKey, toDateKey) {
    const module = await required();
    const totals: DailyStepTotal[] = [];
    for (const window of dayWindows(dateKeysBetween(fromDateKey, toDateKey))) {
      const stats = await module.queryStatisticsForQuantity(STEPS, ['cumulativeSum'], {
        unit: 'count',
        filter: { date: { startDate: window.start, endDate: window.end } },
      });
      const value = stats.sumQuantity?.quantity;
      if (value != null) totals.push({ date: window.date, value });
    }
    return totals;
  },

  async openSettings() {
    // Apps can't open Health's own access screen; the app's Settings page is
    // the closest, and Health › Sharing › Apps lists Built Daily.
    await Linking.openSettings();
  },
};
