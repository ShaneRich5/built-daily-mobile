import {
  arrayRemove,
  arrayUnion,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

import { parseFavoriteIds, storedIdsFor } from '@/lib/favorite-exercises';
import { getDb } from '@/services/firebase';

type Listener = {
  onData: (ids: string[]) => void;
  onError: (error: Error) => void;
};

function favoritesRef(userId: string) {
  return doc(getDb(), 'users', userId, 'settings', 'favorites');
}

/** Live ids of the lifter's starred exercises. */
export function subscribeToFavorites(userId: string, { onData, onError }: Listener): () => void {
  return onSnapshot(
    favoritesRef(userId),
    (snapshot) => onData(parseFavoriteIds(snapshot.data())),
    onError,
  );
}

/**
 * Stars or unstars one exercise. Adds to or removes from the stored list
 * rather than rewriting it, so the web and the phone cannot undo each other.
 */
export async function setFavorite(
  userId: string,
  exerciseId: string,
  favorite: boolean,
): Promise<void> {
  const ids = storedIdsFor(exerciseId);

  await setDoc(
    favoritesRef(userId),
    {
      exerciseIds: favorite ? arrayUnion(ids[0]) : arrayRemove(...ids),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}
