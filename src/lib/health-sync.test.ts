import {
  buildHealthBatch,
  changedEntries,
  chunkBatch,
  dateKeysBetween,
  dayWindow,
  dayWindows,
  HEALTH_AUTO_SYNC_INTERVAL_MS,
  healthPermissionLabel,
  healthUnavailableMessage,
  lastSyncLabel,
  nextLastSent,
  planSourceRemoval,
  shouldAutoSync,
  syncDateKeys,
} from '@/lib/health-sync';
import type { DailyMetricsDay } from '@/types/daily-metric';

const at = new Date(2026, 10, 24, 12);

describe('syncDateKeys', () => {
  it('covers today and the 6 days before, oldest first', () => {
    expect(syncDateKeys('2026-11-24', false)).toEqual([
      '2026-11-18',
      '2026-11-19',
      '2026-11-20',
      '2026-11-21',
      '2026-11-22',
      '2026-11-23',
      '2026-11-24',
    ]);
  });

  it('reaches back 31 days on the first sync, across a month boundary', () => {
    const keys = syncDateKeys('2026-12-05', true);
    expect(keys).toHaveLength(31);
    expect(keys[0]).toBe('2026-11-05');
    expect(keys.at(-1)).toBe('2026-12-05');
  });
});

describe('dateKeysBetween', () => {
  it('lists every day inclusive, across a month end', () => {
    expect(dateKeysBetween('2026-11-29', '2026-12-02')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
    expect(dateKeysBetween('2026-11-24', '2026-11-24')).toEqual(['2026-11-24']);
  });

  it('is empty when reversed or not a day', () => {
    expect(dateKeysBetween('2026-11-25', '2026-11-24')).toEqual([]);
    expect(dateKeysBetween('nope', '2026-11-24')).toEqual([]);
  });
});

describe('dayWindow', () => {
  it('runs from local midnight to the next local midnight', () => {
    const window = dayWindow('2026-11-24');
    expect(window?.start).toEqual(new Date(2026, 10, 24));
    expect(window?.end).toEqual(new Date(2026, 10, 25));
  });

  it('ends at the next calendar day across a month and year end', () => {
    expect(dayWindow('2026-12-31')?.end).toEqual(new Date(2027, 0, 1));
  });

  it('keeps calendar midnights on a daylight-saving day', () => {
    // Whatever zone the tests run in, the end is the next local midnight,
    // not start + 24 hours.
    const window = dayWindow('2026-03-08');
    expect(window?.end.getDate()).toBe(9);
    expect(window?.end.getHours()).toBe(0);
  });

  it('is null for a day that does not exist', () => {
    expect(dayWindow('2026-02-30')).toBeNull();
    expect(dayWindows(['2026-02-30', '2026-03-01']).map((w) => w.date)).toEqual(['2026-03-01']);
  });
});

describe('buildHealthBatch', () => {
  it('builds steps entries with the source key the web uses', () => {
    expect(
      buildHealthBatch([{ date: '2026-11-24', value: 8214 }], 'apple_health', '2026-11-24'),
    ).toEqual([{ date: '2026-11-24', metric: 'steps', value: 8214, source: 'apple_health' }]);
  });

  it('rounds, and drops zero, out-of-range, non-finite and future days', () => {
    const batch = buildHealthBatch(
      [
        { date: '2026-11-20', value: 4000.6 },
        { date: '2026-11-21', value: 0 },
        { date: '2026-11-22', value: 100_001 },
        { date: '2026-11-23', value: Number.NaN },
        { date: '2026-11-25', value: 5000 },
        { date: 'not-a-day', value: 5000 },
        { date: '2026-11-19', value: -3 },
      ],
      'health_connect',
      '2026-11-24',
    );
    expect(batch).toEqual([
      { date: '2026-11-20', metric: 'steps', value: 4001, source: 'health_connect' },
    ]);
  });

  it('accepts the upper bound and keeps one entry per day, sorted', () => {
    const batch = buildHealthBatch(
      [
        { date: '2026-11-24', value: 100_000 },
        { date: '2026-11-22', value: 10 },
        { date: '2026-11-22', value: 20 },
      ],
      'apple_health',
      '2026-11-24',
    );
    expect(batch.map((e) => [e.date, e.value])).toEqual([
      ['2026-11-22', 20],
      ['2026-11-24', 100_000],
    ]);
  });
});

describe('changedEntries and nextLastSent', () => {
  const entries = buildHealthBatch(
    [
      { date: '2026-11-23', value: 5000 },
      { date: '2026-11-24', value: 6000 },
    ],
    'apple_health',
    '2026-11-24',
  );

  it('skips days whose value was already sent', () => {
    expect(changedEntries(entries, { '2026-11-23': 5000, '2026-11-24': 5500 })).toEqual([
      entries[1],
    ]);
  });

  it('remembers what was sent and forgets days past the window', () => {
    expect(nextLastSent({ '2026-10-01': 1, '2026-11-20': 7 }, entries, '2026-11-24')).toEqual({
      '2026-11-20': 7,
      '2026-11-23': 5000,
      '2026-11-24': 6000,
    });
  });
});

describe('chunkBatch', () => {
  it('splits into calls of at most 31', () => {
    const chunks = chunkBatch(Array.from({ length: 40 }, (_, i) => i));
    expect(chunks.map((c) => c.length)).toEqual([31, 9]);
    expect(chunkBatch([])).toEqual([]);
  });
});

describe('shouldAutoSync', () => {
  it('syncs when never synced, or the last sync is old enough', () => {
    expect(shouldAutoSync(null, at)).toBe(true);
    const old = new Date(at.getTime() - HEALTH_AUTO_SYNC_INTERVAL_MS).toISOString();
    expect(shouldAutoSync(old, at)).toBe(true);
  });

  it('waits when the last sync was recent', () => {
    expect(shouldAutoSync(new Date(at.getTime() - 60_000).toISOString(), at)).toBe(false);
  });

  it('syncs when the stored time is garbage or in the future', () => {
    expect(shouldAutoSync('nope', at)).toBe(true);
    expect(shouldAutoSync(new Date(at.getTime() + 3_600_000).toISOString(), at)).toBe(true);
  });
});

describe('lastSyncLabel', () => {
  const ago = (ms: number) => new Date(at.getTime() - ms).toISOString();

  it('reads naturally', () => {
    expect(lastSyncLabel(null, at)).toBe('Not synced yet');
    expect(lastSyncLabel(ago(10_000), at)).toBe('Just now');
    expect(lastSyncLabel(ago(12 * 60_000), at)).toBe('12 min ago');
    expect(lastSyncLabel(new Date(2026, 10, 24, 9, 14).toISOString(), at)).toBe('Today at 9:14 AM');
    expect(lastSyncLabel(new Date(2026, 10, 23, 18, 2).toISOString(), at)).toBe(
      'Yesterday at 6:02 PM',
    );
    expect(lastSyncLabel(new Date(2026, 10, 20, 8).toISOString(), at)).toBe('Nov 20');
  });
});

describe('planSourceRemoval', () => {
  const day = (sources: Record<string, number>): DailyMetricsDay => ({
    dateKey: '2026-11-24',
    updatedAt: at,
    metrics: {
      steps: {
        value: null,
        resolvedFrom: null,
        sources: Object.fromEntries(
          Object.entries(sources).map(([k, v]) => [k, { value: v, updatedAt: at }]),
        ),
      },
    },
  });

  it('is null when the day has nothing from that source', () => {
    expect(planSourceRemoval(day({ manual: 9000 }), 'apple_health')).toBeNull();
    expect(
      planSourceRemoval({ dateKey: '2026-11-24', updatedAt: at, metrics: {} }, 'apple_health'),
    ).toBeNull();
  });

  it('keeps the typed number and the other synced sources', () => {
    expect(
      planSourceRemoval(
        day({ manual: 9000, apple_health: 8214, shortcut: 7730, mcp: 100 }),
        'apple_health',
      ),
    ).toEqual({
      dateKey: '2026-11-24',
      manual: 9000,
      restore: [
        { source: 'mcp', value: 100 },
        { source: 'shortcut', value: 7730 },
      ],
    });
  });

  it('clears a day that only had this source', () => {
    expect(planSourceRemoval(day({ health_connect: 5000 }), 'health_connect')).toEqual({
      dateKey: '2026-11-24',
      manual: null,
      restore: [],
    });
  });
});

describe('copy', () => {
  it('tells Expo Go users they need the installed app', () => {
    expect(healthUnavailableMessage('needs-dev-build')).toMatch(/Expo Go/);
    expect(healthUnavailableMessage('not-installed')).toMatch(/Install Health Connect/);
  });

  it('labels each permission state', () => {
    expect(healthPermissionLabel('granted')).toBe('Allowed');
    expect(healthPermissionLabel('denied')).toBe('Turned off');
  });
});
