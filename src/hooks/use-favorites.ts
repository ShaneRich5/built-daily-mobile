import { useCallback, useEffect, useMemo, useState } from 'react';

import { useSession } from '@/contexts/session';
import { type Favorites, MAX_FAVORITES } from '@/lib/favorite-exercises';
import { setFavorite, subscribeToFavorites } from '@/services/firestore/favorites-repository';

/**
 * The lifter's starred exercises, or null while signed out or loading.
 * Firestore shows a star at once and takes it back if the save is refused.
 */
export function useFavorites(): Favorites | null {
  const { user } = useSession();
  const uid = user?.uid;
  // Tagged with whose stars they are, so another user's never show.
  const [loaded, setLoaded] = useState<{ uid: string; ids: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;

    return subscribeToFavorites(uid, {
      onData: (ids) => setLoaded({ uid, ids }),
      onError: () => setLoaded(null),
    });
  }, [uid]);

  const ids = useMemo(
    () => (loaded && loaded.uid === uid ? new Set(loaded.ids) : null),
    [loaded, uid],
  );

  const toggle = useCallback(
    (exerciseId: string) => {
      if (!uid || !ids) return;

      const favorite = !ids.has(exerciseId);
      if (favorite && ids.size >= MAX_FAVORITES) {
        setError(`You can keep up to ${MAX_FAVORITES} favorites.`);
        return;
      }

      setError(null);
      setFavorite(uid, exerciseId, favorite).catch(() =>
        setError('Couldn’t save that favorite. Try again.'),
      );
    },
    [uid, ids],
  );

  return useMemo(() => (ids ? { ids, toggle, error } : null), [ids, toggle, error]);
}
