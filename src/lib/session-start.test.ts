import { EXERCISE_CATALOG } from '@/lib/exercise-catalog';
import {
  blankSession,
  defaultSessionTitle,
  localWorkoutDate,
  localWorkoutTime,
  newSessionLine,
  sessionFromPlan,
  sessionFromPlanned,
} from '@/lib/session-start';
import { toScheduledWorkout } from '@/services/firestore/home-mappers';
import type { PlanLine, WorkoutPlan } from '@/types/workout';

/** Deterministic ids, so a session built from a plan can be asserted on. */
function idFactory() {
  let next = 0;
  return () => `line-${++next}`;
}

function planLine(overrides: Partial<PlanLine> = {}): PlanLine {
  return {
    lineId: 'plan-line',
    exerciseId: 'bench',
    nameSnapshot: 'Bench press',
    metric: 'weight_reps',
    targetSets: 3,
    notes: null,
    ...overrides,
  };
}

function plan(overrides: Partial<WorkoutPlan> = {}): WorkoutPlan {
  return {
    id: 'plan-1',
    name: 'Push day',
    source: 'custom',
    createdAt: new Date(2026, 0, 1),
    updatedAt: new Date(2026, 0, 1),
    lines: [planLine()],
    ...overrides,
  };
}

// Mid-month, mid-morning, so a UTC slip would show up as the wrong day.
const NOW = new Date(2026, 8, 14, 9, 5);

describe('localWorkoutDate', () => {
  it('reads the local calendar day, zero-padded', () => {
    expect(localWorkoutDate(NOW)).toBe('2026-09-14');
  });

  it('stays on the local day late at night, where UTC would roll over', () => {
    expect(localWorkoutDate(new Date(2026, 8, 14, 23, 30))).toBe('2026-09-14');
  });
});

describe('localWorkoutTime', () => {
  it('reads a 24-hour clock, zero-padded', () => {
    expect(localWorkoutTime(NOW)).toBe('09:05');
    expect(localWorkoutTime(new Date(2026, 8, 14, 18, 30))).toBe('18:30');
  });
});

describe('defaultSessionTitle', () => {
  it('names an untitled workout after the day', () => {
    expect(defaultSessionTitle(NOW)).toBe('Workout on 2026-09-14');
  });
});

describe('blankSession', () => {
  it('starts in progress, with no end', () => {
    const session = blankSession(NOW);

    expect(session.status).toBe('in_progress');
    expect(session.endedAt).toBeNull();
    expect(session.startedAt).toBe(NOW);
  });

  it('is dated and timed in the lifter’s own timezone', () => {
    const session = blankSession(NOW);

    expect(session.workoutDate).toBe('2026-09-14');
    expect(session.workoutTime).toBe('09:05');
  });

  it('opens empty, with counters already written', () => {
    const session = blankSession(NOW);

    expect(session.lines).toEqual([]);
    expect(session.exerciseCount).toBe(0);
    expect(session.setCount).toBe(0);
    expect(session.previewExerciseNames).toEqual([]);
  });

  it('takes a title when one is given', () => {
    expect(blankSession(NOW, '  Leg day  ').title).toBe('Leg day');
  });

  it('falls back to the default title for a blank one', () => {
    expect(blankSession(NOW, '   ').title).toBe('Workout on 2026-09-14');
  });
});

describe('sessionFromPlanned', () => {
  const known = EXERCISE_CATALOG.slice(0, 2);
  const planned = {
    label: 'Leg day',
    planId: 'starter-legs',
    exerciseIds: [known[0].id, 'custom-gone', known[1].id],
  };

  it('opens each planned exercise with one empty set, under the plan label', () => {
    const session = sessionFromPlanned(planned, NOW, idFactory());

    expect(session.title).toBe('Leg day');
    expect(session.status).toBe('in_progress');
    expect(session.lines.map((line) => line.nameSnapshot)).toEqual([known[0].name, known[1].name]);
    expect(session.lines.every((line) => line.sets.length === 1)).toBe(true);
    expect(session.exerciseCount).toBe(2);
  });

  // There is no name to show for an id the catalog does not have.
  it('leaves out an exercise it cannot look up', () => {
    expect(sessionFromPlanned(planned, NOW, idFactory()).lines).toHaveLength(2);
  });

  // A starter id names a built-in plan, not one of the lifter's documents.
  it('does not record a starter plan as the template', () => {
    expect(sessionFromPlanned(planned, NOW, idFactory()).planId).toBeNull();
  });

  it('records a real template id', () => {
    expect(sessionFromPlanned({ ...planned, planId: 'plan-1' }, NOW, idFactory()).planId).toBe(
      'plan-1',
    );
  });

  it('names an unlabelled plan after the day', () => {
    expect(sessionFromPlanned({ ...planned, label: '  ' }, NOW, idFactory()).title).toBe(
      'Workout on 2026-09-14',
    );
  });
});

describe('sessionFromPlan', () => {
  it('copies the plan’s exercises and records where they came from', () => {
    const session = sessionFromPlan(plan(), NOW, idFactory());

    expect(session.planId).toBe('plan-1');
    expect(session.title).toBe('Push day');
    expect(session.lines).toHaveLength(1);
    expect(session.lines[0]).toMatchObject({
      lineId: 'line-1',
      exerciseId: 'bench',
      nameSnapshot: 'Bench press',
      metric: 'weight_reps',
    });
  });

  it('brings a template’s maybes and stand-ins along', () => {
    const alternates = [
      { exerciseId: 'pec-deck', nameSnapshot: 'Pec deck', metric: 'weight_reps' as const },
    ];
    const session = sessionFromPlan(
      plan({ lines: [planLine({ section: 'maybe', alternates })] }),
      NOW,
      idFactory(),
    );

    expect(session.lines[0]).toMatchObject({ section: 'maybe', alternates });
  });

  // A plain line must not gain fields the document has no use for.
  it('adds neither field to a plain planned line', () => {
    const [line] = sessionFromPlan(plan(), NOW, idFactory()).lines;

    expect('section' in line).toBe(false);
    expect('alternates' in line).toBe(false);
  });

  it('opens as many empty sets as the plan asks for', () => {
    const session = sessionFromPlan(plan({ lines: [planLine({ targetSets: 4 })] }), NOW, idFactory());

    expect(session.lines[0].sets).toHaveLength(4);
    expect(session.lines[0].sets[0].weight).toBeNull();
    expect(session.setCount).toBe(4);
  });

  it('opens with one set when the plan does not say', () => {
    const session = sessionFromPlan(plan({ lines: [planLine({ targetSets: null })] }), NOW, idFactory());

    expect(session.lines[0].sets).toHaveLength(1);
  });

  // A plan is user data; an absurd target should not build an unusable session.
  it('ignores a target nobody could perform', () => {
    const session = sessionFromPlan(plan({ lines: [planLine({ targetSets: 500 })] }), NOW, idFactory());

    expect(session.lines[0].sets).toHaveLength(1);
  });

  it('carries the plan’s notes across onto the new line ids', () => {
    const session = sessionFromPlan(
      plan({ lines: [planLine({ notes: 'warm up first' })] }),
      NOW,
      idFactory(),
    );

    expect(session.exerciseNotesByLineId).toEqual({ 'line-1': 'warm up first' });
  });

  it('leaves the notes unset when the plan has none', () => {
    expect(sessionFromPlan(plan(), NOW, idFactory()).exerciseNotesByLineId).toBeNull();
  });

  // Line ids are regenerated so two workouts from one plan never share them.
  it('gives every line a fresh id', () => {
    const session = sessionFromPlan(
      plan({ lines: [planLine(), planLine(), planLine()] }),
      NOW,
      idFactory(),
    );

    expect(session.lines.map((line) => line.lineId)).toEqual(['line-1', 'line-2', 'line-3']);
  });

  it('stops at the line cap a session document allows', () => {
    const lines = Array.from({ length: 45 }, () => planLine());
    const session = sessionFromPlan(plan({ lines }), NOW, idFactory());

    expect(session.lines).toHaveLength(40);
    expect(session.exerciseCount).toBe(40);
  });

  it('names an unnamed plan after the day', () => {
    expect(sessionFromPlan(plan({ name: '' }), NOW, idFactory()).title).toBe(
      'Workout on 2026-09-14',
    );
  });
});

describe('newSessionLine', () => {
  it('opens a picked exercise with one empty set', () => {
    const line = newSessionLine({ id: 'plank', name: 'Plank', metric: 'duration' }, 'line-9');

    expect(line).toMatchObject({
      lineId: 'line-9',
      exerciseId: 'plank',
      nameSnapshot: 'Plank',
      metric: 'duration',
    });
    expect(line.sets).toHaveLength(1);
    expect(line.sets[0].durationSec).toBeNull();
  });

  it('gives each line its own set objects', () => {
    const first = newSessionLine({ id: 'bench', name: 'Bench', metric: 'weight_reps' }, 'a');
    const second = newSessionLine({ id: 'bench', name: 'Bench', metric: 'weight_reps' }, 'b');

    first.sets[0].weight = 100;

    expect(second.sets[0].weight).toBeNull();
  });
});

describe('web rollover entries', () => {
  const alternate = { exerciseId: 'custom-b', nameSnapshot: 'Hold', metric: 'duration' };
  const raw = {
    label: 'Tomorrow',
    exerciseIds: ['bench', 'custom-a'],
    carriedLines: [
      planLine({ targetSets: 2, notes: 'Pause' }),
      {
        ...planLine({ exerciseId: 'custom-a', nameSnapshot: 'Hang', metric: 'duration' }),
        lineId: 'web-id',
        section: 'maybe',
        notes: 'Optional',
        alternates: [alternate],
      },
    ],
  };

  it('starts fresh empty sets with notes keyed to new IDs and keeps custom Maybes', () => {
    const entry = toScheduledWorkout('day', raw)!;
    const session = sessionFromPlanned(entry, NOW, idFactory());
    expect(session.lines.map((line) => line.sets.length)).toEqual([2, 3]);
    expect(session.lines[0].section).toBeUndefined();
    expect(session.lines[1]).toMatchObject({
      exerciseId: 'custom-a', nameSnapshot: 'Hang', metric: 'duration',
      section: 'maybe', alternates: [alternate],
    });
    expect(session.exerciseNotesByLineId).toEqual({ 'line-1': 'Pause', 'line-2': 'Optional' });
    expect(session.lines.flatMap((line) => line.sets).every((set) => !set.done && set.reps === null)).toBe(true);
  });

  it('overrides a template once, retains unrelated work and appends the extra exercise', () => {
    const template = plan({ lines: [
      planLine({ section: 'maybe', targetSets: 5, notes: 'Old' }),
      planLine({ exerciseId: 'row', notes: 'Keep' }),
    ] });
    const entry = toScheduledWorkout('day', { ...raw, planId: template.id })!;
    const session = sessionFromPlanned(entry, NOW, idFactory(), template);
    expect(session.lines.map((line) => line.exerciseId)).toEqual(['bench', 'row', 'custom-a']);
    expect(session.lines[0].sets).toHaveLength(2);
    expect(session.lines[0].section).toBeUndefined();
    expect(session.lines[2].section).toBe('maybe');
    expect(session.exerciseNotesByLineId).toEqual({
      'line-1': 'Pause', 'line-2': 'Keep', 'line-3': 'Optional',
    });
    expect(template.lines[0].targetSets).toBe(5);
    expect(entry.carriedLines).toHaveLength(2);
  });

  it('ignores malformed or unlisted extras and keeps the catalog fallback', () => {
    const entry = toScheduledWorkout('day', {
      label: 'Plain', exerciseIds: [EXERCISE_CATALOG[0].id],
      carriedLines: [null, {}, { exerciseId: EXERCISE_CATALOG[0].id }, raw.carriedLines[1]],
    })!;
    expect(entry.carriedLines).toBeUndefined();
    expect(sessionFromPlanned(entry, NOW, idFactory()).lines[0].sets).toHaveLength(1);
  });
});

describe('unfinished work carried to a planned day', () => {
  const carried = {
    lineId: 'old',
    exerciseId: 'custom-fly',
    nameSnapshot: 'My fly',
    metric: 'weight_reps' as const,
    targetSets: 2,
    notes: 'Slow',
    section: 'maybe' as const,
  };

  it('opens with the sets left, the note and the section, custom moves included', () => {
    const session = sessionFromPlanned(
      { label: 'Leftovers', planId: null, exerciseIds: ['squat', 'custom-fly'], carriedLines: [carried] },
      NOW,
      idFactory(),
    );

    expect(session.lines).toHaveLength(2);
    expect(session.lines[1]).toMatchObject({ nameSnapshot: 'My fly', section: 'maybe' });
    expect(session.lines[1].sets).toHaveLength(2);
    expect(session.exerciseNotesByLineId).toEqual({ [session.lines[1].lineId]: 'Slow' });
  });

  it('joins the template’s exercises without repeating one', () => {
    const template = {
      id: 'p',
      name: 'Push',
      source: 'custom' as const,
      createdAt: NOW,
      updatedAt: NOW,
      lines: [{ ...carried, exerciseId: 'bench' }],
    };
    const entry = { label: '', planId: 'p', exerciseIds: ['bench', 'custom-fly'] };

    expect(
      sessionFromPlanned({ ...entry, carriedLines: [carried] }, NOW, idFactory(), template).lines,
    ).toHaveLength(2);
    expect(
      sessionFromPlanned({ ...entry, carriedLines: template.lines }, NOW, idFactory(), template).lines,
    ).toHaveLength(1);
    expect(sessionFromPlanned(entry, NOW, idFactory(), template).title).toBe('Push');
  });
});
