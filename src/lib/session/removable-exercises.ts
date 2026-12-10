import { lineIsNotStarted } from '@/lib/session-edit';
import { exerciseProgress, type SessionExercise } from '@/lib/session/session-model';
import type { SessionLine } from '@/types/workout';

/** One row of the "Remove exercises" sheet. */
export type RemovableExercise = {
  lineId: string;
  name: string;
  /** "Not started", "3 sets", "Maybe · Not started". */
  detail: string;
  /** Nothing logged yet, so "Select not started" picks it. */
  notStarted: boolean;
};

function detail(setCount: number, notStarted: boolean, maybe: boolean): string {
  const progress = notStarted ? 'Not started' : `${setCount} set${setCount === 1 ? '' : 's'}`;
  return maybe ? `Maybe · ${progress}` : progress;
}

/** The workout screen's exercises (a draft being logged or edited). */
export function removableFromExercises(
  exercises: readonly SessionExercise[],
): RemovableExercise[] {
  return exercises.map((item) => {
    const notStarted = exerciseProgress(item.sets) === 'not_started';
    return {
      lineId: item.lineId,
      name: item.exercise.name,
      detail: detail(item.sets.length, notStarted, item.section === 'maybe'),
      notStarted,
    };
  });
}

/** A finished workout's saved lines. */
export function removableFromLines(lines: readonly SessionLine[]): RemovableExercise[] {
  return lines.map((line) => {
    const notStarted = lineIsNotStarted(line);
    return {
      lineId: line.lineId,
      name: line.nameSnapshot || 'Unnamed exercise',
      detail: detail(line.sets.length, notStarted, line.section === 'maybe'),
      notStarted,
    };
  });
}
