import {
  deleteDailyMetricsDay,
  listDailyMetricsWithSource,
  setManualDailyMetric,
} from '@/services/firestore/challenge-repository';
import * as store from '@/services/health/connection-store';
import {
  connectHealth,
  disconnectHealth,
  getHealthStatus,
  syncHealth,
} from '@/services/health/health-sync';
import {
  createIngestToken,
  IngestTokenRejectedError,
  postDailyTotals,
  revokeIngestToken,
} from '@/services/health/ingest-api';
import { platformHealthProvider } from '@/services/health/platform-provider';
import type { DailyMetricsDay } from '@/types/daily-metric';
import type { HealthConnection } from '@/types/health';

jest.mock('@/services/firestore/challenge-repository');
jest.mock('@/services/health/connection-store');
jest.mock('@/services/health/ingest-api', () => {
  const actual = jest.requireActual('@/services/health/ingest-api');
  return {
    IngestTokenRejectedError: actual.IngestTokenRejectedError,
    createIngestToken: jest.fn(),
    postDailyTotals: jest.fn(),
    revokeIngestToken: jest.fn(),
  };
});
jest.mock('@/services/health/platform-provider', () => ({
  platformHealthProvider: {
    source: 'apple_health',
    isAvailable: jest.fn(),
    requestPermission: jest.fn(),
    getPermissionStatus: jest.fn(),
    readDailyStepTotals: jest.fn(),
    openSettings: jest.fn(),
  },
}));

const provider = jest.mocked(platformHealthProvider);
const UID = 'user-1';
const now = new Date(2026, 10, 24, 12);

// In-memory stand-ins for the device storage.
let connection: HealthConnection | null;
let token: string | null;

beforeEach(() => {
  connection = null;
  token = null;
  jest.mocked(store.getConnection).mockImplementation(async () => connection);
  jest.mocked(store.saveConnection).mockImplementation(async (_uid, next) => {
    connection = next;
  });
  jest.mocked(store.clearConnection).mockImplementation(async () => {
    connection = null;
  });
  jest.mocked(store.getIngestToken).mockImplementation(async () => token);
  jest.mocked(store.saveIngestToken).mockImplementation(async (_uid, next) => {
    token = next;
  });
  jest.mocked(store.deleteIngestToken).mockImplementation(async () => {
    token = null;
  });

  (provider as { source: string | null }).source = 'apple_health';
  provider.isAvailable.mockResolvedValue({ available: true });
  provider.requestPermission.mockResolvedValue('requested');
  provider.getPermissionStatus.mockResolvedValue('requested');
  provider.readDailyStepTotals.mockResolvedValue([
    { date: '2026-11-23', value: 5000 },
    { date: '2026-11-24', value: 6100.4 },
  ]);
  jest.mocked(createIngestToken).mockResolvedValue('bd_live_new');
  jest.mocked(postDailyTotals).mockResolvedValue();
  jest.mocked(revokeIngestToken).mockResolvedValue();
  jest.mocked(listDailyMetricsWithSource).mockResolvedValue([]);
});

afterEach(() => jest.clearAllMocks());

const connected = (over: Partial<HealthConnection> = {}): HealthConnection => ({
  source: 'apple_health',
  connectedAt: '2026-11-01T00:00:00.000Z',
  lastSyncAt: '2026-11-24T08:00:00.000Z',
  lastSent: {},
  ...over,
});

describe('connectHealth', () => {
  it('asks for permission, makes a token, and backfills a month', async () => {
    const result = await connectHealth(UID, now);

    expect(provider.requestPermission).toHaveBeenCalled();
    expect(createIngestToken).toHaveBeenCalledWith('Built Daily app: Apple Health sync');
    expect(provider.readDailyStepTotals).toHaveBeenCalledWith('2026-10-25', '2026-11-24');
    expect(postDailyTotals).toHaveBeenCalledWith('bd_live_new', [
      { date: '2026-11-23', metric: 'steps', value: 5000, source: 'apple_health' },
      { date: '2026-11-24', metric: 'steps', value: 6100, source: 'apple_health' },
    ]);
    expect(result).toEqual({
      ok: true,
      permission: 'requested',
      sync: { status: 'synced', sent: 2, lastSyncAt: now.toISOString() },
    });
    expect(connection?.lastSent).toEqual({ '2026-11-23': 5000, '2026-11-24': 6100 });
  });

  it('stops when Health Connect permission is refused', async () => {
    (provider as { source: string | null }).source = 'health_connect';
    provider.requestPermission.mockResolvedValue('denied');

    expect(await connectHealth(UID, now)).toEqual({ ok: false, reason: 'denied' });
    expect(connection).toBeNull();
    expect(postDailyTotals).not.toHaveBeenCalled();
  });

  it('does nothing without a health store (Expo Go, web)', async () => {
    provider.isAvailable.mockResolvedValue({ available: false, reason: 'needs-dev-build' });

    expect(await connectHealth(UID, now)).toEqual({ ok: false, reason: 'unavailable' });
    expect(provider.requestPermission).not.toHaveBeenCalled();
  });
});

describe('syncHealth', () => {
  it('reads the last 7 days and sends only days that changed', async () => {
    connection = connected({ lastSent: { '2026-11-23': 5000 } });
    token = 'bd_live_saved';

    const result = await syncHealth(UID, { force: true, now });

    expect(provider.readDailyStepTotals).toHaveBeenCalledWith('2026-11-18', '2026-11-24');
    expect(postDailyTotals).toHaveBeenCalledWith('bd_live_saved', [
      { date: '2026-11-24', metric: 'steps', value: 6100, source: 'apple_health' },
    ]);
    expect(result).toMatchObject({ status: 'synced', sent: 1 });
    expect(createIngestToken).not.toHaveBeenCalled();
  });

  it('skips a foreground sync right after the last one, but not "Sync now"', async () => {
    connection = connected({ lastSyncAt: new Date(now.getTime() - 60_000).toISOString() });

    expect(await syncHealth(UID, { now })).toEqual({ status: 'skipped', reason: 'recent' });
    expect(await syncHealth(UID, { force: true, now })).toMatchObject({ status: 'synced' });
  });

  it('skips when not connected', async () => {
    expect(await syncHealth(UID, { force: true, now })).toEqual({
      status: 'skipped',
      reason: 'not-connected',
    });
  });

  it('replaces a rejected token once and retries', async () => {
    connection = connected();
    token = 'bd_live_revoked';
    jest.mocked(postDailyTotals).mockRejectedValueOnce(new IngestTokenRejectedError());

    await syncHealth(UID, { force: true, now });

    expect(postDailyTotals).toHaveBeenCalledTimes(2);
    expect(jest.mocked(postDailyTotals).mock.calls[1][0]).toBe('bd_live_new');
  });

  it('keeps the last sync time when the server can’t be reached', async () => {
    connection = connected();
    token = 'bd_live_saved';
    jest.mocked(postDailyTotals).mockRejectedValue(new Error('offline'));

    await expect(syncHealth(UID, { force: true, now })).rejects.toThrow('offline');
    expect(connection?.lastSyncAt).toBe('2026-11-24T08:00:00.000Z');
  });

  it('shares one run between overlapping calls', async () => {
    connection = connected();
    token = 'bd_live_saved';

    await Promise.all([
      syncHealth(UID, { force: true, now }),
      syncHealth(UID, { force: true, now }),
    ]);

    expect(provider.readDailyStepTotals).toHaveBeenCalledTimes(1);
  });
});

describe('getHealthStatus', () => {
  it('reports a missing Health Connect grant as denied once connected', async () => {
    (provider as { source: string | null }).source = 'health_connect';
    provider.getPermissionStatus.mockResolvedValue('not-requested');
    connection = connected({ source: 'health_connect' });

    expect((await getHealthStatus(UID)).permission).toBe('denied');
  });
});

describe('disconnectHealth', () => {
  const day = (dateKey: string, sources: Record<string, number>): DailyMetricsDay => ({
    dateKey,
    updatedAt: now,
    metrics: {
      steps: {
        value: null,
        resolvedFrom: null,
        sources: Object.fromEntries(
          Object.entries(sources).map(([k, v]) => [k, { value: v, updatedAt: now }]),
        ),
      },
    },
  });

  it('deletes the source’s numbers, keeps the rest, and revokes the token', async () => {
    connection = connected();
    token = 'bd_live_saved';
    jest
      .mocked(listDailyMetricsWithSource)
      .mockResolvedValue([
        day('2026-11-22', { apple_health: 4000 }),
        day('2026-11-23', { apple_health: 5000, manual: 9000 }),
        day('2026-11-24', { apple_health: 6000, shortcut: 5800 }),
      ]);

    expect(await disconnectHealth(UID)).toEqual({ daysCleared: 3 });

    expect(listDailyMetricsWithSource).toHaveBeenCalledWith(UID, 'apple_health');
    expect(jest.mocked(deleteDailyMetricsDay).mock.calls.map((c) => c[1])).toEqual([
      '2026-11-22',
      '2026-11-23',
      '2026-11-24',
    ]);
    expect(setManualDailyMetric).toHaveBeenCalledTimes(1);
    expect(setManualDailyMetric).toHaveBeenCalledWith(UID, '2026-11-23', 'steps', 9000);
    expect(postDailyTotals).toHaveBeenCalledWith('bd_live_saved', [
      { date: '2026-11-24', metric: 'steps', value: 5800, source: 'shortcut' },
    ]);
    expect(revokeIngestToken).toHaveBeenCalledWith('bd_live_saved');
    expect(token).toBeNull();
    expect(connection).toBeNull();
  });

  it('keeps the connection when clearing fails, so it can be tried again', async () => {
    connection = connected();
    jest.mocked(listDailyMetricsWithSource).mockRejectedValue(new Error('offline'));

    await expect(disconnectHealth(UID)).rejects.toThrow('offline');
    expect(connection).not.toBeNull();
  });
});
