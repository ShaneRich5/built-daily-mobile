import { dateFromKey } from '@/lib/date-keys';
import type { SetLog, WorkoutSession } from '@/types/workout';

/**
 * A workout as plain text for pasting into a journal (Notes, Day One, Notion…).
 * Ported from the web's `lib/workout-journal-export.ts` line for line, so a
 * workout shared from either app reads the same.
 */

type JournalSession = Pick<
  WorkoutSession,
  | 'title'
  | 'status'
  | 'workoutDate'
  | 'workoutTime'
  | 'startedAt'
  | 'endedAt'
  | 'activeDurationSec'
  | 'workoutNote'
  | 'exerciseNotesByLineId'
  | 'lines'
  | 'exerciseCount'
  | 'setCount'
>;

const HEADER_DATE = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});
const CLOCK = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

/** "1h 5m", "12 min 30s", "45s" */
export function formatJournalDuration(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return s > 0 ? `${m} min ${s}s` : `${m} min`;
  return `${s}s`;
}

function formatHold(sec: number): string {
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return s > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${m}:00`;
  }
  return `${sec}s`;
}

/** One set on one line, as the web's journal writes it: "135 lb × 8", "1:30", "3.5 mph · 2%". */
export function formatJournalSet(set: SetLog): string {
  const parts: string[] = [];
  if (set.weight != null && set.reps != null) parts.push(`${set.weight} lb × ${set.reps}`);
  else if (set.weight != null) parts.push(`${set.weight} lb`);
  else if (set.reps != null) parts.push(`${set.reps} reps`);
  else if (set.durationSec != null) parts.push(formatHold(set.durationSec));

  if (set.paceMph != null) parts.push(`${set.paceMph} mph`);
  if (set.inclinePercent != null) parts.push(`${set.inclinePercent}%`);
  if (set.resistanceLevel != null) parts.push(`R${set.resistanceLevel}`);
  if (set.distanceMiles != null) parts.push(`${set.distanceMiles} mi`);
  if (set.timedSetSec != null && set.durationSec == null) parts.push(`(${formatHold(set.timedSetSec)})`);

  return parts.length > 0 ? parts.join(' · ') : '—';
}

function metaLine(session: JournalSession): string {
  const day = session.workoutDate ? dateFromKey(session.workoutDate) : null;
  const parts = [HEADER_DATE.format(day ?? session.endedAt ?? session.startedAt)];
  if (session.workoutTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(session.workoutTime)) {
    const [h, m] = session.workoutTime.split(':').map(Number);
    const at = new Date();
    at.setHours(h, m, 0, 0);
    parts.push(CLOCK.format(at));
  }
  if (session.activeDurationSec != null && session.activeDurationSec > 0) {
    parts.push(formatJournalDuration(session.activeDurationSec));
  }
  if (session.exerciseCount <= 0) {
    parts.push(session.status === 'in_progress' ? 'No exercises yet' : 'Logged without details');
  } else {
    parts.push(`${session.exerciseCount} exercise${session.exerciseCount === 1 ? '' : 's'}`);
    parts.push(`${session.setCount} set${session.setCount === 1 ? '' : 's'}`);
  }
  return parts.join(' · ');
}

/** The whole workout as text, ending with a newline. */
export function formatWorkoutJournalEntry(session: JournalSession): string {
  const sections: string[] = [session.title, metaLine(session)];
  if (session.workoutNote) sections.push('', 'Notes', session.workoutNote);
  sections.push('', 'Exercises', '');

  if (session.lines.length === 0) {
    sections.push('Logged without details');
  } else {
    const notes = session.exerciseNotesByLineId;
    const blocks = session.lines.map((line) => {
      const rows = [line.nameSnapshot];
      const note = notes?.[line.lineId];
      if (note) rows.push(`  Note: ${note}`);
      if (line.sets.length === 0) rows.push('  (no sets logged)');
      line.sets.forEach((set, index) => {
        rows.push(`  ${index + 1}. ${formatJournalSet(set)}`);
        if (set.note) rows.push(`     Note: ${set.note}`);
      });
      return rows.join('\n');
    });
    sections.push(blocks.join('\n\n'));
  }

  return `${sections.join('\n').trimEnd()}\n`;
}
