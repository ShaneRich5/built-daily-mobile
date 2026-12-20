import { addDays, dateKey, startOfWeek } from '@/lib/date-keys';
import { workoutsByDay, workoutsInWeek } from '@/lib/workout-days';
import type { WorkoutSession } from '@/types/workout';

/**
 * The opt-in public profile, `publicProfiles/{uid}` — ported from the web's
 * `lib/public-profile-*.ts` and `lib/workout-activity.ts`. Both apps write the
 * same document, so the numbers here are worked out exactly as the web does:
 * the streak is consecutive days (not the groups' goal-week streak), and the
 * consistency chart keeps about 26 weeks of days.
 *
 * Only these fields are ever public: never workout details or body weight.
 */

export const PUBLIC_PROFILE_LIMITS = {
  displayName: 80,
  /** Max day keys kept for the consistency chart (~26 weeks). */
  activityByDayEntries: 200,
  /** How far back the chart reaches, in days. */
  windowDays: 26 * 7,
} as const;

/** `YYYY-MM-DD` → completed workouts (and logged activities) that day. */
export type ActivityByDay = Record<string, number>;

export type PublicProfile = {
  displayName: string;
  /** When false, only the owner may read the doc (firestore.rules). */
  profilePublic: boolean;
  /** Consecutive local days, ending today, with a workout or activity. */
  currentStreak: number;
  /** Workouts in the Sun–Sat week of `lastWorkoutDateKey`. */
  workoutsThisWeek: number;
  lastWorkoutDateKey: string | null;
  activityByDay: ActivityByDay;
  updatedAt: Date;
};

/** An activity (a walk, a ride) counts as showing up, as it does on the web. */
export type ActivityDayInput = { activityDate: string; at: Date };

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Days inside the chart window ending `todayKey`, oldest dropped past the cap. */
export function pruneActivityByDay(record: ActivityByDay, todayKey: string): ActivityByDay {
  const cutoff = addDays(todayKey, -PUBLIC_PROFILE_LIMITS.windowDays);
  const entries = Object.entries(record)
    .filter(([key, count]) => DATE_KEY.test(key) && count > 0 && key >= cutoff && key <= todayKey)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(-PUBLIC_PROFILE_LIMITS.activityByDayEntries);
  return Object.fromEntries(entries.map(([key, count]) => [key, Math.round(count)]));
}

/** Days in a row, ending today, with at least one workout. Zero if none today. */
export function currentDayStreak(byDay: ReadonlyMap<string, number>, todayKey: string): number {
  let streak = 0;
  let cursor = todayKey;
  while ((byDay.get(cursor) ?? 0) > 0) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/**
 * The public profile's numbers, recomputed from the owner's history — never
 * incremented, so a deleted or moved workout heals on the next write.
 */
export function publicProfileFromHistory(
  sessions: readonly Pick<WorkoutSession, 'status' | 'workoutDate' | 'endedAt' | 'startedAt'>[],
  activities: readonly ActivityDayInput[],
  displayName: string,
  profilePublic: boolean,
  now: Date,
): PublicProfile {
  const todayKey = dateKey(now);
  // workoutsByDay counts completed workouts only.
  const byDay = workoutsByDay(sessions);
  for (const activity of activities) {
    if (DATE_KEY.test(activity.activityDate)) {
      byDay.set(activity.activityDate, (byDay.get(activity.activityDate) ?? 0) + 1);
    }
  }

  const days = [...byDay.entries()].filter(([, n]) => n > 0).map(([key]) => key).sort();
  const lastWorkoutDateKey = days.at(-1) ?? null;

  return {
    displayName: displayName.trim().slice(0, PUBLIC_PROFILE_LIMITS.displayName),
    profilePublic,
    currentStreak: currentDayStreak(byDay, todayKey),
    workoutsThisWeek: workoutsInWeek(byDay, startOfWeek(todayKey)),
    lastWorkoutDateKey,
    activityByDay: pruneActivityByDay(Object.fromEntries(byDay), todayKey),
    updatedAt: now,
  };
}

/** The share link the web serves for a profile. */
export function publicProfileUrl(webAppUrl: string, uid: string): string {
  return `${webAppUrl.replace(/\/+$/, '')}/u/${encodeURIComponent(uid)}`;
}
