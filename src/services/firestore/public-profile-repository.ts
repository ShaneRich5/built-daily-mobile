import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  where,
} from 'firebase/firestore';

import {
  PUBLIC_PROFILE_LIMITS,
  pruneActivityByDay,
  publicProfileFromHistory,
  type ActivityByDay,
  type PublicProfile,
} from '@/lib/public-profile';
import { dateKey } from '@/lib/date-keys';
import { displayNameFromAuth, type AuthIdentity } from '@/lib/user-profile';
import { getDb } from '@/services/firebase';
import { toActivity } from '@/services/firestore/home-mappers';
import { toDate, toWorkoutSession } from '@/services/firestore/mappers';

type DocData = Record<string, unknown>;

// `publicProfiles/{uid}`: shared with the web app, which reads it at /u/{uid}
// and writes it the same way (lib/public-profile-repository.ts). The rules
// let only the owner write it, and anyone read it while profilePublic is true.

/** Recent-history cap, as on the web: enough for any streak and the chart. */
const LOOKBACK = 400;

/** Document data → profile, or null for one too malformed to use. */
export function toPublicProfile(raw: DocData): PublicProfile | null {
  const displayName = typeof raw.displayName === 'string' ? raw.displayName.trim() : '';
  const updatedAt = toDate(raw.updatedAt);
  if (!displayName || typeof raw.profilePublic !== 'boolean' || !updatedAt) return null;

  const activityByDay: ActivityByDay = {};
  if (raw.activityByDay && typeof raw.activityByDay === 'object' && !Array.isArray(raw.activityByDay)) {
    for (const [key, count] of Object.entries(raw.activityByDay as Record<string, unknown>)) {
      if (typeof count === 'number' && Number.isFinite(count) && count > 0) activityByDay[key] = count;
    }
  }
  const nonNegInt = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;

  return {
    displayName: displayName.slice(0, PUBLIC_PROFILE_LIMITS.displayName),
    profilePublic: raw.profilePublic,
    currentStreak: nonNegInt(raw.currentStreak),
    workoutsThisWeek: nonNegInt(raw.workoutsThisWeek),
    lastWorkoutDateKey:
      typeof raw.lastWorkoutDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastWorkoutDateKey)
        ? raw.lastWorkoutDateKey
        : null,
    activityByDay: pruneActivityByDay(activityByDay, dateKey(new Date())),
    updatedAt,
  };
}

/** Profile → document data, exactly the fields firestore.rules expects. */
export function fromPublicProfile(profile: PublicProfile): DocData {
  return {
    displayName: profile.displayName.slice(0, PUBLIC_PROFILE_LIMITS.displayName),
    profilePublic: profile.profilePublic,
    currentStreak: profile.currentStreak,
    workoutsThisWeek: profile.workoutsThisWeek,
    lastWorkoutDateKey: profile.lastWorkoutDateKey,
    activityByDay: profile.activityByDay,
    updatedAt: profile.updatedAt,
  };
}

/** The signed-in user's own profile doc (readable even while private), or null. */
export async function getOwnPublicProfile(uid: string): Promise<PublicProfile | null> {
  const snap = await getDoc(doc(getDb(), 'publicProfiles', uid));
  return snap.exists() ? toPublicProfile(snap.data()) : null;
}

/**
 * Turns the public profile on or off. Turning it on recomputes the streak,
 * this week and the chart from the owner's history; turning it off keeps the
 * numbers but hides them. Throws if the write fails.
 */
export async function setProfilePublic(user: AuthIdentity & { uid: string }, enabled: boolean): Promise<void> {
  const db = getDb();
  const now = new Date();
  const displayName = displayNameFromAuth(user);

  if (!enabled) {
    const existing = await getOwnPublicProfile(user.uid);
    const hidden: PublicProfile = existing
      ? { ...existing, displayName, profilePublic: false, updatedAt: now }
      : publicProfileFromHistory([], [], displayName, false, now);
    await setDoc(doc(db, 'publicProfiles', user.uid), fromPublicProfile(hidden));
    return;
  }

  const [sessions, activities] = await Promise.all([
    getDocs(
      query(
        collection(db, 'users', user.uid, 'sessions'),
        where('status', '==', 'completed'),
        orderBy('endedAt', 'desc'),
        limit(LOOKBACK),
      ),
    ),
    getDocs(
      query(collection(db, 'users', user.uid, 'activities'), orderBy('activityDate', 'desc'), limit(LOOKBACK)),
    ),
  ]);

  const profile = publicProfileFromHistory(
    sessions.docs.map((document) => toWorkoutSession(document.id, document.data())),
    activities.docs.flatMap((document) => {
      const activity = toActivity(document.id, document.data());
      return activity ? [{ activityDate: activity.activityDate, at: activity.createdAt }] : [];
    }),
    displayName,
    true,
    now,
  );
  await setDoc(doc(db, 'publicProfiles', user.uid), fromPublicProfile(profile));
}

/**
 * After a workout or activity changes: if the profile is public, recompute its
 * numbers from history so the page stays current (the web's
 * syncPublicProfileConsistency). Never rejects; a private or missing profile
 * is left alone.
 */
export async function syncPublicProfileNow(user: AuthIdentity & { uid: string }): Promise<void> {
  try {
    const existing = await getOwnPublicProfile(user.uid);
    if (existing?.profilePublic) await setProfilePublic(user, true);
  } catch {
    // Best-effort.
  }
}
