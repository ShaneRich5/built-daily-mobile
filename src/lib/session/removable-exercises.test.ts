import { removableFromExercises, removableFromLines } from '@/lib/session/removable-exercises';
import { bench, doneRow, dips, fly, item, log, row } from '@/lib/session/session-test-helpers';
import type { SessionLine } from '@/types/workout';

describe('removableFromExercises', () => {
  it('marks exercises with nothing logged as not started', () => {
    const rows = removableFromExercises([
      item(bench, { sets: [doneRow(), doneRow()] }),
      item(fly),
      item(dips, { section: 'maybe' }),
    ]);

    expect(rows).toEqual([
      { lineId: 'line-custom-bench', name: 'Bench', detail: '2 sets', notStarted: false },
      { lineId: 'line-custom-fly', name: 'Cable fly', detail: 'Not started', notStarted: true },
      { lineId: 'line-custom-dips', name: 'Dips', detail: 'Maybe · Not started', notStarted: true },
    ]);
  });

  it('counts numbers typed in but not ticked as started', () => {
    const [only] = removableFromExercises([item(bench, { sets: [row({ weight: '95' })] })]);

    expect(only?.notStarted).toBe(false);
    expect(only?.detail).toBe('1 set');
  });
});

describe('removableFromLines', () => {
  const line = (lineId: string, name: string, sets: SessionLine['sets']): SessionLine => ({
    lineId,
    exerciseId: lineId,
    nameSnapshot: name,
    metric: 'weight_reps',
    sets,
  });

  it('reads saved sets, including ones written without a done flag', () => {
    const rows = removableFromLines([
      line('a', 'Smith incline', [log({ weight: 110, reps: 6 }), log({ weight: 100, reps: 5 })]),
      line('b', 'Chest fly', [log({ done: false })]),
    ]);

    expect(rows).toEqual([
      { lineId: 'a', name: 'Smith incline', detail: '2 sets', notStarted: false },
      { lineId: 'b', name: 'Chest fly', detail: 'Not started', notStarted: true },
    ]);
  });
});
