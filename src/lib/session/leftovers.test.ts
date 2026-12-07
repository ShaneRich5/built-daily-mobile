import {
  buildLeftoverPlan,
  defaultDestination,
  defaultLeftoverChoice,
  defaultLeftoverChoices,
  destinationLabel,
  doneSummary,
  leftoverExercises,
  leftoverMeta,
  mergeCarriedLines,
  type PlannedDay,
  setsLeft,
  untouchedExercises,
} from '@/lib/session/leftovers';
import { bench, dips, doneRow, fly, item, plank, row } from '@/lib/session/session-test-helpers';
import { fromPlanLine } from '@/services/firestore/planner-mappers';
import { toPlanLines } from '@/services/firestore/mappers';

const day: PlannedDay = {
  entryId: 'e1',
  label: 'Push day',
  dateKey: '2026-11-16',
  planId: 'push',
  exerciseIds: ['custom-bench'],
};
const planned = { kind: 'planned', day } as const;
const tomorrow = { kind: 'day', dateKey: '2026-11-11' } as const;
const workout = { title: 'Push day', startedAt: new Date(2026, 10, 10) };

describe('what is left', () => {
  it('counts whole exercises and the last sets of partial ones', () => {
    expect(setsLeft(item(bench, { sets: [row(), row()] }))).toBe(2);
    expect(setsLeft(item(bench, { sets: [doneRow(), row()] }))).toBe(1);
    expect(setsLeft(item(bench, { sets: [doneRow(), row({ weight: '135' })] }))).toBe(1);
    expect(setsLeft(item(bench, { sets: [doneRow()] }))).toBe(0);
  });

  it('treats numbers with no set ticked as logged', () => {
    const typed = item(fly, { sets: [row({ weight: '20' })] });
    expect(setsLeft(typed)).toBe(0);
    expect(leftoverExercises([typed, item(bench, { sets: [doneRow()] })])).toEqual([]);
  });

  it('keeps untouched exercises apart, for the summary', () => {
    const partial = item(bench, { sets: [doneRow(), row()] });
    const untouched = item(dips);
    expect(untouchedExercises([partial, untouched])).toEqual([untouched]);
    expect(leftoverExercises([partial, untouched])).toEqual([partial, untouched]);
  });
});

describe('defaults', () => {
  it('drops maybes, and carries plan exercises to next time when there is one', () => {
    expect(defaultLeftoverChoice(item(plank, { section: 'maybe' }), true)).toBe('drop');
    expect(defaultLeftoverChoice(item(dips), true)).toBe('next');
    expect(defaultLeftoverChoices([item(dips)], false)).toEqual({ 'line-custom-dips': 'later' });
  });

  it('points at the template’s next day, else tomorrow', () => {
    expect(defaultDestination([day], 'push', '2026-11-10')).toEqual(planned);
    expect(defaultDestination([day], null, '2026-11-10')).toEqual(tomorrow);
  });
});

describe('buildLeftoverPlan', () => {
  it('copies only the sets left, with note, section and alternates', () => {
    const plan = buildLeftoverPlan(
      [
        item(fly, { sets: [doneRow(), row(), row()], note: 'Slow', alternates: [dips] }),
        item(plank, { section: 'maybe' }),
        item(bench),
      ],
      { 'line-custom-fly': 'next', 'line-custom-plank': 'later', 'line-custom-bench': 'next' },
      planned,
      workout,
    );

    // Bench is already in the planned day, so it is not added again.
    expect(plan.nextLines).toEqual([
      expect.objectContaining({
        exerciseId: 'custom-fly',
        targetSets: 2,
        notes: 'Slow',
        alternates: [expect.objectContaining({ exerciseId: 'custom-dips' })],
      }),
    ]);
    expect(plan.laterLines).toEqual([expect.objectContaining({ section: 'maybe' })]);
    expect(plan.label).toBe('Leftovers from Push day');
    // What is stored reads back the same.
    expect(toPlanLines(plan.nextLines.map(fromPlanLine))).toEqual(plan.nextLines);
  });
});

describe('mergeCarriedLines', () => {
  it('adds to the end once, however often it runs', () => {
    const { nextLines } = buildLeftoverPlan([item(fly)], { 'line-custom-fly': 'next' }, planned, workout);
    const first = mergeCarriedLines(day, nextLines);

    expect(first?.exerciseIds).toEqual(['custom-bench', 'custom-fly']);
    expect(first && mergeCarriedLines(first, nextLines)).toBeNull();
  });
});

describe('copy', () => {
  it('names the day and what is left', () => {
    expect(destinationLabel(planned)).toBe('Mon, Nov 16 · Push day');
    expect(destinationLabel(tomorrow)).toBe('Wed, Nov 11 · New workout');
    expect(leftoverMeta(item(bench), 'next', planned)).toBe('1 set left · already in Push day');
    expect(leftoverMeta(item(bench), 'later', planned)).toBe('1 set left');
    expect(doneSummary(1, 1)).toBe('1 exercise · 1 set');
    expect(doneSummary(3, 11)).toBe('3 exercises · 11 sets');
  });
});
