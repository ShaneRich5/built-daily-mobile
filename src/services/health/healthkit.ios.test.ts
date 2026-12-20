import { healthKitProvider } from '@/services/health/healthkit.ios';

const mockHealthKit = {
  isHealthDataAvailable: jest.fn(() => true),
  requestAuthorization: jest.fn(async () => true),
  getRequestStatusForAuthorization: jest.fn(async () => 2),
  queryStatisticsForQuantity: jest.fn(),
};

jest.mock('@kingstinct/react-native-healthkit', () => mockHealthKit);
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { executionEnvironment: 'bare' },
  ExecutionEnvironment: { StoreClient: 'storeClient' },
}));

afterEach(() => jest.clearAllMocks());

describe('Apple Health provider', () => {
  it('writes as apple_health', () => {
    expect(healthKitProvider.source).toBe('apple_health');
  });

  it('asks to read steps only, never to write', async () => {
    expect(await healthKitProvider.requestPermission()).toBe('requested');
    expect(mockHealthKit.requestAuthorization).toHaveBeenCalledWith({
      toRead: ['HKQuantityTypeIdentifierStepCount'],
    });
  });

  it('reads one cumulative sum per local day, from midnight to midnight', async () => {
    mockHealthKit.queryStatisticsForQuantity
      .mockResolvedValueOnce({ sumQuantity: { quantity: 4200, unit: 'count' }, sources: [] })
      .mockResolvedValueOnce({ sources: [] });

    const totals = await healthKitProvider.readDailyStepTotals('2026-11-23', '2026-11-24');

    expect(totals).toEqual([{ date: '2026-11-23', value: 4200 }]);
    expect(mockHealthKit.queryStatisticsForQuantity).toHaveBeenCalledWith(
      'HKQuantityTypeIdentifierStepCount',
      ['cumulativeSum'],
      {
        unit: 'count',
        filter: { date: { startDate: new Date(2026, 10, 23), endDate: new Date(2026, 10, 24) } },
      },
    );
  });

  it('reports the sheet as already shown, or not', async () => {
    expect(await healthKitProvider.getPermissionStatus()).toBe('requested');
    mockHealthKit.getRequestStatusForAuthorization.mockResolvedValueOnce(1);
    expect(await healthKitProvider.getPermissionStatus()).toBe('not-requested');
  });

  it('is unavailable on a device without Health', async () => {
    mockHealthKit.isHealthDataAvailable.mockReturnValueOnce(false);
    expect(await healthKitProvider.isAvailable()).toEqual({
      available: false,
      reason: 'device-unsupported',
    });
  });
});
