import { healthConnectProvider } from '@/services/health/health-connect.android';

const mockHealthConnect = {
  getSdkStatus: jest.fn(async () => 3),
  initialize: jest.fn(async () => true),
  requestPermission: jest.fn(),
  getGrantedPermissions: jest.fn(),
  aggregateRecord: jest.fn(),
  openHealthConnectSettings: jest.fn(),
};

jest.mock('react-native-health-connect', () => mockHealthConnect);
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { executionEnvironment: 'bare' },
  ExecutionEnvironment: { StoreClient: 'storeClient' },
}));

afterEach(() => jest.clearAllMocks());

describe('Health Connect provider', () => {
  it('writes as health_connect', () => {
    expect(healthConnectProvider.source).toBe('health_connect');
  });

  it('maps the SDK status to a reason', async () => {
    expect(await healthConnectProvider.isAvailable()).toEqual({ available: true });
    mockHealthConnect.getSdkStatus.mockResolvedValueOnce(2);
    expect(await healthConnectProvider.isAvailable()).toEqual({
      available: false,
      reason: 'needs-update',
    });
    mockHealthConnect.getSdkStatus.mockResolvedValueOnce(1);
    expect(await healthConnectProvider.isAvailable()).toEqual({
      available: false,
      reason: 'not-installed',
    });
  });

  it('asks to read steps, and knows whether it was granted', async () => {
    mockHealthConnect.requestPermission.mockResolvedValueOnce([
      { accessType: 'read', recordType: 'Steps' },
    ]);
    expect(await healthConnectProvider.requestPermission()).toBe('granted');
    expect(mockHealthConnect.requestPermission).toHaveBeenCalledWith([
      { accessType: 'read', recordType: 'Steps' },
    ]);

    mockHealthConnect.requestPermission.mockResolvedValueOnce([]);
    expect(await healthConnectProvider.requestPermission()).toBe('denied');
  });

  it('uses Health Connect’s own daily aggregate for each local day', async () => {
    mockHealthConnect.aggregateRecord
      .mockResolvedValueOnce({ COUNT_TOTAL: 7000, dataOrigins: [] })
      .mockResolvedValueOnce({ COUNT_TOTAL: 0, dataOrigins: [] });

    const totals = await healthConnectProvider.readDailyStepTotals('2026-11-23', '2026-11-24');

    expect(totals).toEqual([
      { date: '2026-11-23', value: 7000 },
      { date: '2026-11-24', value: 0 },
    ]);
    expect(mockHealthConnect.aggregateRecord).toHaveBeenNthCalledWith(1, {
      recordType: 'Steps',
      timeRangeFilter: {
        operator: 'between',
        startTime: new Date(2026, 10, 23).toISOString(),
        endTime: new Date(2026, 10, 24).toISOString(),
      },
    });
  });
});
