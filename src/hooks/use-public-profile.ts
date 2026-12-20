import { useCallback, useEffect, useState } from 'react';

import { WEB_APP_URL } from '@/constants/links';
import { useSession } from '@/contexts/session';
import { publicProfileUrl } from '@/lib/public-profile';
import { getOwnPublicProfile, setProfilePublic } from '@/services/firestore/public-profile-repository';

/** Tagged with whose profile it is, so another user's setting never shows. */
type Loaded = { uid: string; isPublic: boolean };

/** Whether the signed-in user's profile is public, and a switch that flips it optimistically. */
export function usePublicProfile() {
  const { user } = useSession();
  const uid = user?.uid;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    getOwnPublicProfile(uid).then(
      (profile) => {
        if (!cancelled) setLoaded({ uid, isPublic: profile?.profilePublic ?? false });
      },
      () => {
        if (cancelled) return;
        setError('Couldn’t load your sharing setting. Check your connection and try again.');
        setLoaded({ uid, isPublic: false });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const toggle = useCallback(
    async (next: boolean) => {
      if (!user || busy) return;
      setBusy(true);
      setError(null);
      setLoaded({ uid: user.uid, isPublic: next });
      try {
        await setProfilePublic(user, next);
      } catch {
        setLoaded({ uid: user.uid, isPublic: !next });
        setError('Couldn’t update profile visibility. Try again.');
      } finally {
        setBusy(false);
      }
    },
    [user, busy],
  );

  const current = loaded && loaded.uid === uid ? loaded : null;
  return {
    isLoaded: current !== null,
    isPublic: current?.isPublic ?? false,
    busy,
    error,
    shareUrl: uid ? publicProfileUrl(WEB_APP_URL, uid) : null,
    toggle,
  };
}
