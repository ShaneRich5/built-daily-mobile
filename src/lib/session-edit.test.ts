import {
  applyStatusTransition,
  deriveCounters,
  isValidWorkoutDate,
  isValidWorkoutTime,
  lineIsNotStarted,
  removeLines,
} from '@/lib/session-edit';
import type { SessionLine, SetLog } from '@/types/workout';

const emptySet: SetLog = {
  weight: null,
  reps: null,
  durationSec: null,
  timedSetSec: null,
  paceMph: null,
  inclinePercent: null,
  resistanceLevel: null,
  distanceMiles: null,
  note: null,
};

function line(lineId: string, nameSnapshot: string, sets: SetLog[]): SessionLine {
  return { lineId, exerciseId: 'bench', nameSnapshot, metric: 'weight_reps', sets };
}

describe('deriveCounters', () => {
  it('counts exercises and sets, and previews the first names', () => {
    const lines = [
      line('a', 'Bench', [emptySet, emptySet]),
      line('b', 'Squat', [emptySet]),
    ];

    expect(deriveCounters(lines)).toEqual({
      exerciseCount: 2,
      setCount: 3,
      previewExerciseNames: ['Bench', 'Squat'],
    });
  });

  it('caps the preview at five names', () => {
    const lines = Array.from({ length: 8 }, (_, i) => line(`l${i}`, `Move ${i}`, []));

    expect(deriveCounters(lines).previewExerciseNames).toEqual([
      'Move 0',
      'Move 1',
      'Move 2',
      'Move 3',
      'Move 4',
    ]);
  });

  it('zeroes out for a session with nothing left in it', () => {
    expect(deriveCounters([])).toEqual({
      exerciseCount: 0,
      setCount: 0,
      previewExerciseNames: [],
    });
  });
});

describe('applyStatusTransition', () => {
  const now = new Date('2026-09-29T18:00:00Z');

  it('stamps endedAt when a workout is finished', () => {
    const patch = applyStatusTransition({ status: 'in_progress', endedAt: null }, 'completed', now);

    expect(patch).toEqual({ status: 'completed', endedAt: now });
  });

  it('clears endedAt when a workout is reopened, since the query orders on it', () => {
    const ended = new Date('2026-09-20T10:00:00Z');
    const patch = applyStatusTransition({ status: 'completed', endedAt: ended }, 'in_progress', now);

    expect(patch).toEqual({ status: 'in_progress', endedAt: null });
  });

  it('keeps the original endedAt rather than restamping an already-ended session', () => {
    const ended = new Date('2026-09-20T10:00:00Z');
    const patch = applyStatusTransition({ status: 'completed', endedAt: ended }, 'discarded', now);

    expect(patch).toEqual({ status: 'discarded', endedAt: ended });
  });

  it('stamps endedAt when an unfinished workout is discarded', () => {
    const patch = applyStatusTransition({ status: 'in_progress', endedAt: null }, 'discarded', now);

    expect(patch.endedAt).toEqual(now);
  });
});

describe('isValidWorkoutDate', () => {
  it('accepts a real day', () => {
    expect(isValidWorkoutDate('2026-09-29')).toBe(true);
  });

  it('rejects a day that does not exist', () => {
    expect(isValidWorkoutDate('2026-02-31')).toBe(false);
    expect(isValidWorkoutDate('2026-13-01')).toBe(false);
  });

  it('rejects anything that is not YYYY-MM-DD', () => {
    expect(isValidWorkoutDate('9/29/2026')).toBe(false);
    expect(isValidWorkoutDate('2026-9-29')).toBe(false);
    expect(isValidWorkoutDate('')).toBe(false);
  });
});

describe('isValidWorkoutTime', () => {
  it('accepts a 24-hour time', () => {
    expect(isValidWorkoutTime('18:30')).toBe(true);
    expect(isValidWorkoutTime('00:00')).toBe(true);
  });

  it('rejects an out-of-range time', () => {
    expect(isValidWorkoutTime('24:00')).toBe(false);
    expect(isValidWorkoutTime('12:60')).toBe(false);
    expect(isValidWorkoutTime('6:30')).toBe(false);
  });
});

describe('lineIsNotStarted', () => {
  it('is true for blank sets that were never ticked', () => {
    expect(lineIsNotStarted(line('a', 'Fly', [{ ...emptySet, done: false }]))).toBe(true);
    expect(lineIsNotStarted(line('a', 'Fly', []))).toBe(true);
  });

  it('is false once a set has values or is ticked', () => {
    expect(lineIsNotStarted(line('a', 'Bench', [{ ...emptySet, weight: 90, reps: 8 }]))).toBe(false);
    expect(lineIsNotStarted(line('a', 'Plank', [{ ...emptySet, done: true }]))).toBe(false);
    // Typed in but not ticked still counts as logged.
    expect(lineIsNotStarted(line('a', 'Row', [{ ...emptySet, reps: 10, done: false }]))).toBe(false);
  });
});

describe('removeLines', () => {
  const session = {
    lines: [
      line('a', 'Smith incline', [{ ...emptySet, weight: 110, reps: 6 }, { ...emptySet, weight: 100, reps: 5 }]),
      line('b', 'Chest fly', [emptySet]),
      line('c', 'Leg press', [emptySet]),
      line('d', 'Tricep pushdown', [{ ...emptySet, weight: 70, reps: 8 }]),
    ],
    exerciseNotesByLineId: { a: '3 × 8–10', c: 'maybe' },
  };

  it('drops the lines and their notes, and rewrites the counters', () => {
    expect(removeLines(session, ['b', 'c'])).toEqual({
      lines: [session.lines[0], session.lines[3]],
      exerciseNotesByLineId: { a: '3 × 8–10' },
      exerciseCount: 2,
      setCount: 3,
      previewExerciseNames: ['Smith incline', 'Tricep pushdown'],
    });
  });

  it('clears the notes when none are left', () => {
    expect(removeLines(session, ['a', 'c']).exerciseNotesByLineId).toBeNull();
  });

  it('ignores ids that are not in the workout', () => {
    expect(removeLines(session, ['zzz']).lines).toHaveLength(4);
  });
});
