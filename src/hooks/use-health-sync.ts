import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useSession } from '@/contexts/session';
import {
  connectHealth,
  disconnectHealth,
  getHealthProvider,
  getHealthStatus,
  syncHealth,
  type HealthStatus,
} from '@/services/health/health-sync';

/** Tagged with whose status it is, so another user's connection never shows. */
type Loaded = { uid: string; status: HealthStatus };

export type HealthSyncAction = 'connect' | 'sync' | 'disconnect';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** Health data in Settings: status, connect, sync now, disconnect. */
export function useHealthSync() {
  const { user } = useSession();
  const uid = user?.uid;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState<HealthSyncAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!uid) return;
    try {
      setLoaded({ uid, status: await getHealthStatus(uid) });
    } catch {
      setError('Couldn’t check your health data connection.');
    }
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    const load = () =>
      getHealthStatus(uid).then(
        (status) => {
          if (!cancelled) setLoaded({ uid, status });
        },
        () => {
          if (!cancelled) setError('Couldn’t check your health data connection.');
        },
      );
    void load();
    // The app-wide foreground sync may have just run; show its time.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load();
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [uid]);

  const run = useCallback(
    async (action: HealthSyncAction, work: (uid: string) => Promise<string | null>) => {
      if (!uid || busy) return;
      setBusy(action);
      setError(null);
      setNotice(null);
      try {
        setNotice(await work(uid));
      } catch {
        setError(
          action === 'disconnect'
            ? 'Couldn’t remove your synced steps. Check your connection and try again.'
            : 'Couldn’t sync your steps. Check your connection and try again.',
        );
      } finally {
        setBusy(null);
        await refresh();
      }
    },
    [uid, busy, refresh],
  );

  const connect = useCallback(
    () =>
      run('connect', async (id) => {
        const result = await connectHealth(id);
        if (!result.ok) {
          return result.reason === 'denied'
            ? 'Step access wasn’t allowed. You can turn it on in Health Connect.'
            : null;
        }
        if (result.sync.status !== 'synced') return null;
        if (result.sync.sent > 0) {
          return `Connected. Synced ${plural(result.sync.sent, 'day')} of steps.`;
        }
        // Apple Health never says whether reading was allowed; a refusal
        // just looks like no steps.
        return result.permission === 'requested'
          ? 'Connected, but no steps came through. If you didn’t allow Steps, turn it on in the Health app › Sharing › Apps.'
          : 'Connected. No steps in the last month yet.';
      }),
    [run],
  );

  const syncNow = useCallback(
    () =>
      run('sync', async (id) => {
        const result = await syncHealth(id, { force: true });
        if (result.status !== 'synced') return null;
        return result.sent > 0 ? `Synced ${plural(result.sent, 'day')}.` : 'Up to date.';
      }),
    [run],
  );

  const disconnect = useCallback(
    () =>
      run('disconnect', async (id) => {
        const { daysCleared } = await disconnectHealth(id);
        return daysCleared > 0
          ? `Disconnected. Removed synced steps from ${plural(daysCleared, 'day')}.`
          : 'Disconnected.';
      }),
    [run],
  );

  const openSettings = useCallback(async () => {
    try {
      await getHealthProvider().openSettings();
    } catch {
      setError('Couldn’t open settings here.');
    }
  }, []);

  const current = loaded && loaded.uid === uid ? loaded.status : null;
  return {
    isLoaded: current !== null,
    status: current,
    source: getHealthProvider().source,
    busy,
    error,
    notice,
    connect,
    syncNow,
    disconnect,
    openSettings,
  };
}

/**
 * Syncs steps when the app comes to the foreground (and once on start), at
 * most every 15 minutes. Mounted once, for the signed-in app. Quiet: errors
 * wait for the next foreground or "Sync now" in Settings.
 */
export function useHealthAutoSync() {
  const { user } = useSession();
  const uid = user?.uid;
  const lastState = useRef(AppState.currentState);

  useEffect(() => {
    if (!uid) return;
    const sync = () => void syncHealth(uid).catch(() => undefined);
    sync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && lastState.current !== 'active') sync();
      lastState.current = state;
    });
    return () => subscription.remove();
  }, [uid]);
}
