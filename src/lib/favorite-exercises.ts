import {
  canonicalExerciseId,
  type CatalogExercise,
  findCatalogExercise,
  retiredIdsFor,
} from '@/lib/exercise-catalog';

// Starred exercises, `users/{uid}/settings/favorites`. Shared with the web
// app's `lib/favorite-exercises.ts`; docs/DATA_MODEL.md has the shape.

/** Matches the limit in the web repo's firestore.rules. */
export const MAX_FAVORITES = 300;

/** What a screen needs to show stars. Null while signed out or loading. */
export type Favorites = {
  ids: ReadonlySet<string>;
  toggle: (exerciseId: string) => void;
  /** Set when the last star did not save. */
  error: string | null;
};

/**
 * Stored ids as this catalog knows them: retired ids become the kept one, and
 * ids it has never heard of (the web catalog can be newer) are skipped.
 */
export function parseFavoriteIds(data: Record<string, unknown> | undefined): string[] {
  const raw = data?.exerciseIds;
  if (!Array.isArray(raw)) return [];

  const ids = raw
    .filter((id): id is string => typeof id === 'string')
    .map(canonicalExerciseId)
    .filter((id) => findCatalogExercise(id) !== undefined);
  return [...new Set(ids)];
}

/** Catalog exercises only: a custom move's id has no name or metric behind it. */
export function canFavorite(exercise: CatalogExercise): boolean {
  return findCatalogExercise(exercise.id) !== undefined;
}

/** Every stored spelling of an id, so unstarring clears a retired one too. */
export function storedIdsFor(exerciseId: string): string[] {
  const kept = canonicalExerciseId(exerciseId);
  return [kept, ...retiredIdsFor(kept)];
}

/** The starred exercises, by name. */
export function favoriteExercises(ids: ReadonlySet<string>): CatalogExercise[] {
  return [...ids]
    .map(findCatalogExercise)
    .filter((exercise): exercise is CatalogExercise => exercise !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name));
}
