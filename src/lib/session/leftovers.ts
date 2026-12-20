import { addDays, shortDayLabel } from '@/lib/date-keys';
import { canonicalExerciseId } from '@/lib/exercise-catalog';
import { exerciseProgress, type SessionExercise } from '@/lib/session/session-model';
import type { ScheduledWorkout } from '@/types/planner';
import type { PlanLine } from '@/types/workout';

// Leftovers: what was not got to by Finish, whole exercises or the last few
// sets of one. Each goes to a chosen day, to Unscheduled, or away. The
// finished workout keeps everything it has; leftovers are copies. Matches the
// web app's `features/workout-session/leftovers.ts`; the planner reads and
// writes live in `planner-repository.ts`.

/** A planned workout holds at most this many exercises; the rules check it. */
const MAX_ENTRY_EXERCISES = 40;

export type LeftoverChoice = 'next' | 'later' | 'drop';

/** An open planned workout leftovers can be added to. */
export type PlannedDay = {
  entryId: string;
  label: string;
  dateKey: string;
  planId: string | null;
  exerciseIds: string[];
};

/** Where "Next time" points: a workout already planned, or a new one on a day. */
export type LeftoverDestination =
  { kind: 'planned'; day: PlannedDay } | { kind: 'day'; dateKey: string };

/** What Finish writes to the planner. */
export type LeftoverPlan = {
  destination: LeftoverDestination;
  /** Work for `destination`. */
  nextLines: PlanLine[];
  /** Work for one Unscheduled entry. */
  laterLines: PlanLine[];
  /** Name for any new entry. */
  label: string;
  /** The workout's start. Names the new entries, so a retry reuses them. */
  startedAt: Date;
};

/** Exercises with nothing logged, plan and maybe alike, in workout order. */
export function untouchedExercises(exercises: readonly SessionExercise[]): SessionExercise[] {
  return exercises.filter((item) => exerciseProgress(item.sets) === 'not_started');
}

/**
 * Sets still to do: all of them when nothing was logged, otherwise the ones
 * not ticked. Numbers typed with no set ticked at all count as logged.
 */
export function setsLeft(item: SessionExercise): number {
  if (exerciseProgress(item.sets) === 'not_started') return Math.max(1, item.sets.length);

  const open = item.sets.filter((set) => !set.done).length;
  return open < item.sets.length ? open : 0;
}

export function leftoverExercises(exercises: readonly SessionExercise[]): SessionExercise[] {
  return exercises.filter((item) => setsLeft(item) > 0);
}

/** Maybes default to Drop (never missed). Plan work carries over: next time if the template is planned again. */
export function defaultLeftoverChoice(item: SessionExercise, hasNext: boolean): LeftoverChoice {
  if (item.section === 'maybe') return 'drop';
  return hasNext ? 'next' : 'later';
}

export function defaultLeftoverChoices(
  items: readonly SessionExercise[],
  hasNext: boolean,
): Record<string, LeftoverChoice> {
  return Object.fromEntries(
    items.map((item) => [item.lineId, defaultLeftoverChoice(item, hasNext)]),
  );
}

/** The next time this template is planned, otherwise a new workout tomorrow. */
export function defaultDestination(
  upcoming: readonly PlannedDay[],
  planId: string | null,
  todayKey: string,
): LeftoverDestination {
  const day = planId ? upcoming.find((candidate) => candidate.planId === planId) : undefined;
  return day ? { kind: 'planned', day } : { kind: 'day', dateKey: addDays(todayKey, 1) };
}

/** True when the chosen planned workout already has this exercise, so there is nothing to add. */
export function alreadyPlanned(exerciseId: string, destination: LeftoverDestination): boolean {
  return (
    destination.kind === 'planned' &&
    destination.day.exerciseIds.map(canonicalExerciseId).includes(canonicalExerciseId(exerciseId))
  );
}

/** "2 sets left · already in Push day" */
export function leftoverMeta(
  item: SessionExercise,
  choice: LeftoverChoice | undefined,
  destination: LeftoverDestination,
): string {
  const left = setsLeft(item);
  const sets = `${left} ${left === 1 ? 'set' : 'sets'} left`;

  return choice === 'next' &&
    destination.kind === 'planned' &&
    alreadyPlanned(item.exercise.id, destination)
    ? `${sets} · already in ${destination.day.label}`
    : sets;
}

function lineFromLeftover(item: SessionExercise): PlanLine {
  return {
    lineId: item.lineId,
    exerciseId: item.exercise.id,
    nameSnapshot: item.exercise.name,
    metric: item.exercise.metric,
    targetSets: setsLeft(item),
    notes: item.note.trim() || null,
    ...(item.section === 'maybe' ? { section: 'maybe' as const } : {}),
    ...(item.alternates.length > 0
      ? {
          alternates: item.alternates.map((exercise) => ({
            exerciseId: exercise.id,
            nameSnapshot: exercise.name,
            metric: exercise.metric,
          })),
        }
      : {}),
  };
}

/** One line per exercise: the same exercise left over twice adds its sets up. */
function linesFrom(items: readonly SessionExercise[]): PlanLine[] {
  const byId = new Map<string, PlanLine>();
  for (const item of items) {
    const line = lineFromLeftover(item);
    const same = byId.get(line.exerciseId);
    byId.set(
      line.exerciseId,
      same ? { ...same, targetSets: (same.targetSets ?? 0) + (line.targetSets ?? 0) } : line,
    );
  }
  return [...byId.values()];
}

export function buildLeftoverPlan(
  items: readonly SessionExercise[],
  choices: Record<string, LeftoverChoice>,
  destination: LeftoverDestination,
  workout: { title: string; startedAt: Date },
): LeftoverPlan {
  const chosen = (choice: LeftoverChoice) =>
    items.filter((item) => choices[item.lineId] === choice);

  return {
    destination,
    nextLines: linesFrom(
      chosen('next').filter((item) => !alreadyPlanned(item.exercise.id, destination)),
    ),
    laterLines: linesFrom(chosen('later')),
    label: `Leftovers from ${workout.title}`,
    startedAt: workout.startedAt,
  };
}

/** "Mon, Nov 16 · Push day" or "Mon, Nov 16 · New workout" */
export function destinationLabel(destination: LeftoverDestination): string {
  return destination.kind === 'planned'
    ? `${shortDayLabel(destination.day.dateKey)} · ${destination.day.label}`
    : `${shortDayLabel(destination.dateKey)} · New workout`;
}

/** "3 exercises · 11 sets" */
export function doneSummary(exerciseCount: number, setCount: number): string {
  return `${exerciseCount} ${exerciseCount === 1 ? 'exercise' : 'exercises'} · ${setCount} ${setCount === 1 ? 'set' : 'sets'}`;
}

/**
 * A planned workout with unfinished work added at the end. Exercises it
 * already has are skipped; null means there was nothing new to add.
 */
export function mergeCarriedLines(
  entry: Pick<ScheduledWorkout, 'exerciseIds' | 'carriedLines'>,
  lines: readonly PlanLine[],
): { exerciseIds: string[]; carriedLines: PlanLine[] } | null {
  const has = new Set(entry.exerciseIds.map(canonicalExerciseId));
  const added = lines
    .filter((line) => !has.has(canonicalExerciseId(line.exerciseId)))
    .slice(0, Math.max(0, MAX_ENTRY_EXERCISES - entry.exerciseIds.length));
  if (added.length === 0) return null;

  return {
    exerciseIds: [...entry.exerciseIds, ...added.map((line) => line.exerciseId)],
    carriedLines: [...(entry.carriedLines ?? []), ...added],
  };
}
