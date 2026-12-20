import {
  currentDayStreak,
  pruneActivityByDay,
  publicProfileFromHistory,
  publicProfileUrl,
} from '@/lib/public-profile';
import { fromPublicProfile, toPublicProfile } from '@/services/firestore/public-profile-repository';

jest.mock('@/services/firebase', () => ({ getDb: jest.fn() }));

// Sat 19 Dec 2026, local noon.
const NOW = new Date(2026, 11, 19, 12);

function session(workoutDate: string, status = 'completed') {
  return {
    status: status as 'completed' | 'in_progress',
    workoutDate,
    startedAt: NOW,
    endedAt: status === 'completed' ? NOW : null,
  };
}

describe('currentDayStreak', () => {
  it('counts days in a row ending today, and is zero without a workout today', () => {
    const byDay = new Map([
      ['2026-12-19', 1],
      ['2026-12-18', 2],
      ['2026-12-16', 1],
    ]);
    expect(currentDayStreak(byDay, '2026-12-19')).toBe(2);
    expect(currentDayStreak(byDay, '2026-12-20')).toBe(0);
  });
});

describe('pruneActivityByDay', () => {
  it('keeps about 26 weeks up to today and drops bad keys and empty days', () => {
    const pruned = pruneActivityByDay(
      { '2026-12-19': 1, '2026-06-01': 1, '2027-01-01': 1, 'not-a-day': 3, '2026-12-01': 0 },
      '2026-12-19',
    );
    expect(pruned).toEqual({ '2026-12-19': 1 });
  });
});

describe('publicProfileFromHistory', () => {
  it('works out the streak, this week and the chart from workouts and activities', () => {
    const profile = publicProfileFromHistory(
      [session('2026-12-19'), session('2026-12-18'), session('2026-12-17', 'in_progress')],
      [{ activityDate: '2026-12-17', at: NOW }],
      '  Sam  ',
      true,
      NOW,
    );
    expect(profile).toMatchObject({
      displayName: 'Sam',
      profilePublic: true,
      currentStreak: 3,
      workoutsThisWeek: 3,
      lastWorkoutDateKey: '2026-12-19',
      activityByDay: { '2026-12-17': 1, '2026-12-18': 1, '2026-12-19': 1 },
    });
  });

  it('is empty with no history', () => {
    expect(publicProfileFromHistory([], [], 'Sam', false, NOW)).toMatchObject({
      currentStreak: 0,
      workoutsThisWeek: 0,
      lastWorkoutDateKey: null,
      activityByDay: {},
    });
  });
});

describe('public profile documents', () => {
  it('round-trips, and rejects a doc with no name or visibility', () => {
    const profile = publicProfileFromHistory([session('2026-12-19')], [], 'Sam', true, NOW);
    const data = fromPublicProfile(profile);
    expect(Object.keys(data).sort()).toEqual([
      'activityByDay',
      'currentStreak',
      'displayName',
      'lastWorkoutDateKey',
      'profilePublic',
      'updatedAt',
      'workoutsThisWeek',
    ]);
    expect(toPublicProfile(data)).toMatchObject({ displayName: 'Sam', currentStreak: 1 });
    expect(toPublicProfile({ ...data, displayName: '' })).toBeNull();
    expect(toPublicProfile({ ...data, profilePublic: 'yes' })).toBeNull();
  });
});

describe('publicProfileUrl', () => {
  it('points at the web profile page', () => {
    expect(publicProfileUrl('https://builtdaily.devcorestudios.com/', 'u 1')).toBe(
      'https://builtdaily.devcorestudios.com/u/u%201',
    );
  });
});
