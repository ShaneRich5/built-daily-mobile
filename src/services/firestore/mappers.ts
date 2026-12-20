import { remapRetiredExercise } from '@/lib/exercise-catalog';
import { lineGroupingFields, parseAlternates, parseLineSection } from '@/lib/line-grouping';
import type {
  AlternateExercise,
  ExerciseMetric,
  LineSection,
  PlanLine,
  PlanRestPreferences,
  SessionLine,
  SessionStatus,
  SetLog,
  WorkoutPlan,
  WorkoutSession,
} from '@/types/workout';

// Deliberately no firebase import: these run over plain document data so they
// stay unit-testable without a Firestore instance. A Firestore `Timestamp` is
// accepted structurally via its `toDate()` method.
type TimestampLike = { toDate: () => Date };

type DocData = Record<string, unknown>;

function isTimestampLike(value: unknown): value is TimestampLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as TimestampLike).toDate === 'function'
  );
}

/** Firestore `Timestamp`, a raw `Date`, or an ISO string → `Date`. */
export function toDate(value: unknown): Date | null {
  if (isTimestampLike(value)) return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

const METRICS: ExerciseMetric[] = ['weight_reps', 'bodyweight_reps', 'duration', 'cardio'];

function toMetric(value: unknown): ExerciseMetric {
  return METRICS.includes(value as ExerciseMetric) ? (value as ExerciseMetric) : 'weight_reps';
}

function toStatus(value: unknown): SessionStatus {
  return value === 'in_progress' || value === 'discarded' ? value : 'completed';
}

function toSetLog(raw: DocData): SetLog {
  return {
    weight: num(raw.weight),
    reps: num(raw.reps),
    durationSec: num(raw.durationSec),
    timedSetSec: num(raw.timedSetSec),
    paceMph: num(raw.paceMph),
    inclinePercent: num(raw.inclinePercent),
    resistanceLevel: num(raw.resistanceLevel),
    distanceMiles: num(raw.distanceMiles),
    note: str(raw.note),
    // Only when the document has it: an absent `done` means "infer from the
    // values" (see `isSetDone`), which is not the same thing as `false`.
    ...(typeof raw.done === 'boolean' ? { done: raw.done } : {}),
  };
}

/**
 * A line's grouping, as the optional fields the types carry: present only when
 * they say something ("maybe", or at least one alternate), exactly as stored.
 */
function toLineGrouping(raw: DocData): {
  section?: LineSection;
  alternates?: AlternateExercise[];
} {
  const alternates = parseAlternates(raw.alternates);

  return {
    ...(parseLineSection(raw.section) === 'maybe' ? { section: 'maybe' as const } : {}),
    ...(alternates.length > 0 ? { alternates } : {}),
  };
}

function toSessionLine(raw: DocData): SessionLine {
  return {
    lineId: String(raw.lineId ?? ''),
    // A merged catalog id reads as the entry it was merged into.
    ...remapRetiredExercise(String(raw.exerciseId ?? ''), String(raw.nameSnapshot ?? '')),
    metric: toMetric(raw.metric),
    sets: Array.isArray(raw.sets) ? raw.sets.map((set) => toSetLog(set as DocData)) : [],
    ...toLineGrouping(raw),
  };
}

export function toWorkoutSession(id: string, raw: DocData): WorkoutSession {
  const lines = Array.isArray(raw.lines) ? raw.lines.map((l) => toSessionLine(l as DocData)) : [];

  return {
    id,
    status: toStatus(raw.status),
    title: String(raw.title ?? ''),
    planId: str(raw.planId),
    workoutDate: str(raw.workoutDate),
    workoutTime: str(raw.workoutTime),
    // Older documents may predate a field; fall back rather than render Invalid Date.
    startedAt: toDate(raw.startedAt) ?? toDate(raw.endedAt) ?? new Date(0),
    endedAt: toDate(raw.endedAt),
    activeDurationSec: num(raw.activeDurationSec),
    workoutNote: str(raw.workoutNote),
    exerciseNotesByLineId:
      typeof raw.exerciseNotesByLineId === 'object' && raw.exerciseNotesByLineId !== null
        ? (raw.exerciseNotesByLineId as Record<string, string>)
        : null,
    lines,
    // Denormalized counters can drift; trust the lines when they disagree.
    exerciseCount: num(raw.exerciseCount) ?? lines.length,
    setCount: num(raw.setCount) ?? lines.reduce((total, line) => total + line.sets.length, 0),
    previewExerciseNames: Array.isArray(raw.previewExerciseNames)
      ? raw.previewExerciseNames.map(String)
      : lines.slice(0, 5).map((line) => line.nameSnapshot),
  };
}

export function toPlanLine(raw: DocData): PlanLine {
  return {
    lineId: String(raw.lineId ?? ''),
    ...remapRetiredExercise(String(raw.exerciseId ?? ''), String(raw.nameSnapshot ?? '')),
    metric: toMetric(raw.metric),
    targetSets: num(raw.targetSets),
    notes: str(raw.notes),
    ...toLineGrouping(raw),
  };
}

/** A stored list of plan lines, without any that name no exercise. */
export function toPlanLines(value: unknown): PlanLine[] {
  if (!Array.isArray(value)) return [];

  return value
    .filter((raw): raw is DocData => typeof raw === 'object' && raw !== null)
    .map(toPlanLine)
    .filter((line) => line.lineId && line.exerciseId && line.nameSnapshot);
}

const REST_SECONDS: PlanRestPreferences['defaultRestSec'][] = [30, 60, 90, 120];

function toRestPreferences(value: unknown): PlanRestPreferences | null {
  if (typeof value !== 'object' || value === null) return null;

  const raw = value as DocData;
  const defaultRestSec = REST_SECONDS.find((seconds) => seconds === raw.defaultRestSec);
  if (typeof raw.autoRestTimer !== 'boolean' || defaultRestSec === undefined) return null;

  return { autoRestTimer: raw.autoRestTimer, defaultRestSec };
}

export function toWorkoutPlan(id: string, raw: DocData): WorkoutPlan {
  const createdAt = toDate(raw.createdAt) ?? new Date(0);
  const restPreferences = toRestPreferences(raw.restPreferences);

  return {
    id,
    name: String(raw.name ?? ''),
    source: raw.source === 'starter_copy' ? 'starter_copy' : 'custom',
    createdAt,
    updatedAt: toDate(raw.updatedAt) ?? createdAt,
    lines: Array.isArray(raw.lines) ? raw.lines.map((l) => toPlanLine(l as DocData)) : [],
    ...(restPreferences ? { restPreferences } : {}),
  };
}

/**
 * A partial session update, in the shape the document stores.
 *
 * Still no firebase import: `Date` values go through the SDK unchanged and are
 * stored as `Timestamp`, so the write path needs no `Timestamp` construction and
 * this stays unit-testable. `undefined` fields are omitted by `updateDoc`, which
 * is how a patch leaves a field alone; `null` is a real stored value.
 */
export type SessionPatch = Partial<
  Pick<
    WorkoutSession,
    | 'status'
    | 'title'
    | 'workoutDate'
    | 'workoutTime'
    | 'endedAt'
    | 'activeDurationSec'
    | 'workoutNote'
    | 'exerciseNotesByLineId'
    | 'lines'
    | 'exerciseCount'
    | 'setCount'
    | 'previewExerciseNames'
  >
>;

function fromSetLog(set: SetLog): DocData {
  return {
    weight: set.weight,
    reps: set.reps,
    durationSec: set.durationSec,
    timedSetSec: set.timedSetSec,
    paceMph: set.paceMph,
    inclinePercent: set.inclinePercent,
    resistanceLevel: set.resistanceLevel,
    distanceMiles: set.distanceMiles,
    note: set.note,
    // Written back only if it was there, so re-saving a workout never adds the
    // field to sets that predate it — and never strips it from sets that have it.
    ...(set.done !== undefined ? { done: set.done } : {}),
  };
}

function fromSessionLine(line: SessionLine): DocData {
  return {
    lineId: line.lineId,
    exerciseId: line.exerciseId,
    nameSnapshot: line.nameSnapshot,
    metric: line.metric,
    sets: line.sets.map(fromSetLog),
    ...lineGroupingFields(line.section, line.alternates),
  };
}

/**
 * A whole new session → document data.
 *
 * Unlike a patch, every field is written, including the ones that are null at
 * the start (`endedAt`, the notes): the web app reads these documents too, and
 * a field that is absent rather than null is a shape it has never had to see.
 */
export function fromNewSession(session: Omit<WorkoutSession, 'id'>): DocData {
  return {
    status: session.status,
    title: session.title,
    planId: session.planId,
    workoutDate: session.workoutDate,
    workoutTime: session.workoutTime,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    activeDurationSec: session.activeDurationSec,
    workoutNote: session.workoutNote,
    exerciseNotesByLineId: session.exerciseNotesByLineId,
    lines: session.lines.map(fromSessionLine),
    exerciseCount: session.exerciseCount,
    setCount: session.setCount,
    previewExerciseNames: session.previewExerciseNames,
  };
}

/**
 * Domain patch → document data. Only the keys actually present are emitted, so
 * an untouched field is never overwritten with `undefined`.
 */
export function fromSessionPatch(patch: SessionPatch): DocData {
  const doc: DocData = {};

  if (patch.status !== undefined) doc.status = patch.status;
  if (patch.title !== undefined) doc.title = patch.title;
  if (patch.workoutDate !== undefined) doc.workoutDate = patch.workoutDate;
  if (patch.workoutTime !== undefined) doc.workoutTime = patch.workoutTime;
  if (patch.endedAt !== undefined) doc.endedAt = patch.endedAt;
  if (patch.activeDurationSec !== undefined) doc.activeDurationSec = patch.activeDurationSec;
  if (patch.workoutNote !== undefined) doc.workoutNote = patch.workoutNote;
  if (patch.exerciseNotesByLineId !== undefined) {
    doc.exerciseNotesByLineId = patch.exerciseNotesByLineId;
  }
  if (patch.lines !== undefined) doc.lines = patch.lines.map(fromSessionLine);
  if (patch.exerciseCount !== undefined) doc.exerciseCount = patch.exerciseCount;
  if (patch.setCount !== undefined) doc.setCount = patch.setCount;
  if (patch.previewExerciseNames !== undefined) {
    doc.previewExerciseNames = patch.previewExerciseNames;
  }

  return doc;
}
