import {
  addDoc,
  arrayRemove,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

import { type LeftoverPlan, mergeCarriedLines, type PlannedDay } from '@/lib/session/leftovers';
import { getDb } from '@/services/firebase';
import { toScheduledWorkout } from '@/services/firestore/home-mappers';
import {
  fromCarriedEntry,
  fromNewScheduledWorkout,
  fromPlanLine,
  fromProgressSettings,
  fromWorkoutPlan,
  type NewScheduledWorkout,
} from '@/services/firestore/planner-mappers';
import type { ScheduledWorkout } from '@/types/planner';
import type { ProgressSettings } from '@/types/progress';
import type { PlanLine, WorkoutPlan } from '@/types/workout';

// What the planner, the template editor and onboarding write, plus the
// Unscheduled tray. Paths, queries and shapes match the web app's
// `lib/planner-repository.ts`, `lib/workout-plan-repository.ts` and
// `lib/progress-settings-repository.ts`.
//
// One thing the web does that this does not, yet: after a planner write it
// copies the next seven days of plans onto the lifter's group member docs, so
// groupmates see them. That arrives with Groups; until then, the web refreshes
// it the next time the lifter plans something there.

type Unsubscribe = () => void;

type Listener<T> = {
  onData: (value: T) => void;
  onError: (error: Error) => void;
};

/**
 * Open plans with no day yet — the planner's Unscheduled tray — oldest first.
 * Read with an equality on null, which is why the rules had to allow it.
 */
export function subscribeToUnscheduledWorkouts(
  userId: string,
  { onData, onError }: Listener<ScheduledWorkout[]>,
): Unsubscribe {
  const tray = query(
    collection(getDb(), 'users', userId, 'scheduledWorkouts'),
    where('dateKey', '==', null),
  );

  return onSnapshot(
    tray,
    (snapshot) => {
      const entries = snapshot.docs
        .map((document) => toScheduledWorkout(document.id, document.data()))
        .filter((entry): entry is ScheduledWorkout => entry !== null && entry.status === 'planned');

      entries.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      onData(entries);
    },
    onError,
  );
}

/** Pencils a workout (or a reminder) in on a day, or in Unscheduled. Answers with its id. */
export async function addScheduledWorkout(
  userId: string,
  entry: NewScheduledWorkout,
): Promise<string> {
  const data = fromNewScheduledWorkout(entry, new Date());
  if (!data) throw new Error('That plan could not be saved.');

  const created = await addDoc(collection(getDb(), 'users', userId, 'scheduledWorkouts'), data);
  return created.id;
}

/**
 * Removes a planner entry. One linked to a group's plan together also takes
 * the lifter off that plan's going list, as on the web, so the group does not
 * keep counting them in.
 */
export async function deleteScheduledWorkout(userId: string, entry: ScheduledWorkout): Promise<void> {
  if (entry.sharedPlanId && entry.groupId) {
    await removeSelfFromSharedPlan(userId, entry.groupId, entry.sharedPlanId);
  }

  await deleteDoc(doc(getDb(), 'users', userId, 'scheduledWorkouts', entry.id));
}

/** Open planned workouts between two days, soonest first. Reminders are left out. */
export async function listOpenPlannedWorkouts(
  userId: string,
  fromKey: string,
  toKey: string,
): Promise<PlannedDay[]> {
  const entries = await getDocs(
    query(
      collection(getDb(), 'users', userId, 'scheduledWorkouts'),
      where('dateKey', '>=', fromKey),
      where('dateKey', '<=', toKey),
      orderBy('dateKey'),
    ),
  );

  return entries.docs.flatMap((document) => {
    const entry = toScheduledWorkout(document.id, document.data());
    if (!entry?.dateKey || entry.status !== 'planned' || entry.exerciseIds.length === 0) return [];

    const { id, label, dateKey, planId, exerciseIds } = entry;
    return [{ entryId: id, label, dateKey, planId, exerciseIds }];
  });
}

/** Adds unfinished work to an open entry. What it already has stays, so a repeat changes nothing. */
async function addCarriedLines(userId: string, entryId: string, lines: PlanLine[]): Promise<void> {
  const ref = doc(getDb(), 'users', userId, 'scheduledWorkouts', entryId);
  const snapshot = await getDoc(ref);
  const entry = snapshot.exists() ? toScheduledWorkout(entryId, snapshot.data()) : null;
  if (!entry) throw new Error('That planned workout is gone.');

  const merged = mergeCarriedLines(entry, lines);
  if (!merged) return;

  // status and sessionId backfill entries made before those fields existed; the rules need them.
  await updateDoc(ref, {
    exerciseIds: merged.exerciseIds,
    carriedLines: merged.carriedLines.map(fromPlanLine),
    status: 'planned',
    sessionId: null,
  });
}

/** Saves unfinished work as its own entry. One already done or skipped is left as it is. */
async function saveCarriedEntry(
  userId: string,
  id: string,
  entry: Parameters<typeof fromCarriedEntry>[0],
): Promise<void> {
  const ref = doc(getDb(), 'users', userId, 'scheduledWorkouts', id);
  // Offline this throws when nothing is cached: then there is nothing to protect.
  const snapshot = await getDoc(ref).catch(() => null);
  const existing = snapshot?.exists() ? toScheduledWorkout(id, snapshot.data()) : null;
  if (existing && existing.status !== 'planned') return;

  await setDoc(ref, fromCarriedEntry(entry));
}

/**
 * Where Finish sends the leftovers: some to the chosen day, the rest to one
 * Unscheduled entry. New entries are named after the workout's start, as on
 * the web, so running this again rewrites them instead of adding more. Both
 * writes are tried before a failure is reported.
 */
export async function saveLeftoverPlan(userId: string, plan: LeftoverPlan): Promise<void> {
  const { destination, nextLines, laterLines, label, startedAt } = plan;
  const writes: Promise<void>[] = [];

  if (nextLines.length > 0) {
    writes.push(
      destination.kind === 'planned'
        ? addCarriedLines(userId, destination.day.entryId, nextLines)
        : saveCarriedEntry(userId, `leftover-${startedAt.getTime()}-day`, {
            dateKey: destination.dateKey,
            label,
            lines: nextLines,
            startedAt,
          }),
    );
  }
  if (laterLines.length > 0) {
    writes.push(
      saveCarriedEntry(userId, `leftover-${startedAt.getTime()}-later`, {
        dateKey: null,
        label,
        lines: laterLines,
        startedAt,
      }),
    );
  }

  const results = await Promise.allSettled(writes);
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}

/** The lifter's planner entries linked to one plan together. */
export async function findEntriesForSharedPlan(userId: string, sharedPlanId: string): Promise<string[]> {
  const entries = await getDocs(
    query(collection(getDb(), 'users', userId, 'scheduledWorkouts'), where('sharedPlanId', '==', sharedPlanId)),
  );
  return entries.docs.map((entry) => entry.id);
}

/** Deletes the planner entries linked to a plan together. Leaves its going list alone. */
export async function deleteEntriesForSharedPlan(userId: string, sharedPlanId: string): Promise<void> {
  const ids = await findEntriesForSharedPlan(userId, sharedPlanId);
  if (ids.length === 0) return;

  const batch = writeBatch(getDb());
  for (const id of ids) batch.delete(doc(getDb(), 'users', userId, 'scheduledWorkouts', id));
  await batch.commit();
}

/** Off a plan together's going list. Best-effort: the plan may be gone, or they already left. */
export async function removeSelfFromSharedPlan(userId: string, groupId: string, planId: string): Promise<void> {
  try {
    await updateDoc(doc(getDb(), 'groups', groupId, 'plans', planId), {
      going: arrayRemove(userId),
      [`goingAt.${userId}`]: deleteField(),
    });
  } catch {
    // Nothing to undo.
  }
}

/** Saves a new template and answers with its id. Rejects one the rules would refuse. */
export async function createPlan(userId: string, plan: Omit<WorkoutPlan, 'id'>): Promise<string> {
  const data = fromWorkoutPlan(plan);
  if (!data) throw new Error('A template needs a name and at least one exercise.');

  const created = await addDoc(collection(getDb(), 'users', userId, 'plans'), data);
  return created.id;
}

/**
 * Saves an existing template whole. The rules check every field on update,
 * so it is written in full rather than patched.
 */
export async function updatePlan(userId: string, plan: WorkoutPlan): Promise<void> {
  const { id, ...rest } = plan;
  const data = fromWorkoutPlan(rest);
  if (!data) throw new Error('A template needs a name and at least one exercise.');

  await setDoc(doc(getDb(), 'users', userId, 'plans', id), data);
}

/**
 * Deletes a template. Workouts started from it keep their own copy of its
 * exercises, and planner entries keep their exercise ids, so neither breaks.
 */
export async function deletePlan(userId: string, planId: string): Promise<void> {
  await deleteDoc(doc(getDb(), 'users', userId, 'plans', planId));
}

/** Saves the lifter's goals. The whole document is written; see `fromProgressSettings`. */
export async function saveProgressSettings(
  userId: string,
  settings: ProgressSettings,
): Promise<void> {
  await setDoc(
    doc(getDb(), 'users', userId, 'settings', 'progress'),
    fromProgressSettings(settings, new Date()),
    { merge: true },
  );
}
