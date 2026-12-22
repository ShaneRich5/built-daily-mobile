import { formatJournalDuration, formatJournalSet, formatWorkoutJournalEntry } from '@/lib/workout-journal';
import type { SetLog } from '@/types/workout';

const blank: SetLog = {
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

describe('formatJournalSet', () => {
  it('writes sets the way the web journal does', () => {
    expect(formatJournalSet({ ...blank, weight: 135, reps: 8 })).toBe('135 lb × 8');
    expect(formatJournalSet({ ...blank, reps: 12 })).toBe('12 reps');
    expect(formatJournalSet({ ...blank, durationSec: 90 })).toBe('1:30');
    expect(formatJournalSet({ ...blank, durationSec: 45 })).toBe('45s');
    expect(formatJournalSet({ ...blank, paceMph: 3.5, inclinePercent: 2 })).toBe('3.5 mph · 2%');
    expect(formatJournalSet({ ...blank, reps: 10, timedSetSec: 60 })).toBe('10 reps · (1:00)');
    expect(formatJournalSet(blank)).toBe('—');
  });
});

describe('formatJournalDuration', () => {
  it('uses hours, minutes or seconds', () => {
    expect(formatJournalDuration(3900)).toBe('1h 5m');
    expect(formatJournalDuration(750)).toBe('12 min 30s');
    expect(formatJournalDuration(600)).toBe('10 min');
    expect(formatJournalDuration(45)).toBe('45s');
  });
});

describe('formatWorkoutJournalEntry', () => {
  it('lays out the title, meta, notes and each exercise with its sets', () => {
    const text = formatWorkoutJournalEntry({
      title: 'Push day',
      status: 'completed',
      workoutDate: '2026-12-19',
      workoutTime: '07:30',
      startedAt: new Date(2026, 11, 19, 7, 30),
      endedAt: new Date(2026, 11, 19, 8, 20),
      activeDurationSec: 3000,
      workoutNote: 'Felt strong',
      exerciseNotesByLineId: { l1: 'Pause at the bottom' },
      lines: [
        {
          lineId: 'l1',
          exerciseId: 'bench',
          nameSnapshot: 'Bench press',
          metric: 'weight_reps',
          sets: [{ ...blank, weight: 135, reps: 8, note: 'Easy' }, { ...blank, weight: 155, reps: 5 }],
        },
        { lineId: 'l2', exerciseId: 'dips', nameSnapshot: 'Dips', metric: 'bodyweight_reps', sets: [] },
      ],
      exerciseCount: 2,
      setCount: 2,
    });

    expect(text).toBe(
      [
        'Push day',
        'Sat, Dec 19, 2026 · 7:30 AM · 50 min · 2 exercises · 2 sets',
        '',
        'Notes',
        'Felt strong',
        '',
        'Exercises',
        '',
        'Bench press',
        '  Note: Pause at the bottom',
        '  1. 135 lb × 8',
        '     Note: Easy',
        '  2. 155 lb × 5',
        '',
        'Dips',
        '  (no sets logged)',
        '',
      ].join('\n'),
    );
  });

  it('says so when a workout has no exercises', () => {
    const text = formatWorkoutJournalEntry({
      title: 'Quick log',
      status: 'completed',
      workoutDate: '2026-12-19',
      workoutTime: null,
      startedAt: new Date(2026, 11, 19),
      endedAt: new Date(2026, 11, 19),
      activeDurationSec: null,
      workoutNote: null,
      exerciseNotesByLineId: null,
      lines: [],
      exerciseCount: 0,
      setCount: 0,
    });
    expect(text).toBe('Quick log\nSat, Dec 19, 2026 · Logged without details\n\nExercises\n\nLogged without details\n');
  });
});
