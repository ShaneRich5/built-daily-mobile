import {
  canFavorite,
  favoriteExercises,
  parseFavoriteIds,
  storedIdsFor,
} from '@/lib/favorite-exercises';

describe('favorite exercises', () => {
  it('reads a missing or malformed document as none', () => {
    expect(parseFavoriteIds(undefined)).toEqual([]);
    expect(parseFavoriteIds({ exerciseIds: 'bench' })).toEqual([]);
  });

  it('maps retired ids, drops repeats and skips what this catalog lacks', () => {
    expect(
      parseFavoriteIds({
        exerciseIds: ['bench', 'adductor-machine', 'hip-adduction-machine', 'from-a-newer-web', 7],
      }),
    ).toEqual(['bench', 'hip-adduction-machine']);
  });

  it('unstars an exercise under its retired id too', () => {
    expect(storedIdsFor('hip-adduction-machine')).toEqual([
      'hip-adduction-machine',
      'adductor-machine',
    ]);
  });

  it('lists by name and leaves custom moves out', () => {
    const names = favoriteExercises(new Set(['squat', 'bench'])).map((exercise) => exercise.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(canFavorite({ id: 'custom-1', name: 'Mine', metric: 'duration' })).toBe(false);
  });
});
