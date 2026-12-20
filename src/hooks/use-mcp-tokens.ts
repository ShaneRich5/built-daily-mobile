import { useCallback, useEffect, useState } from 'react';

import { useSession } from '@/contexts/session';
import {
  createMcpToken,
  listMcpTokens,
  MCP_SERVER_URL,
  revokeMcpToken,
  type McpTokenSummary,
} from '@/services/mcp-tokens';

/** Tagged with whose tokens they are, so another user's list never shows. */
type Loaded = { uid: string; tokens: McpTokenSummary[] };

/** The signed-in user's Claude connector tokens: list, generate (shown once), revoke. */
export function useMcpTokens() {
  const { user } = useSession();
  const uid = user?.uid;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    listMcpTokens().then(
      (tokens) => {
        if (!cancelled) setLoaded({ uid, tokens });
      },
      () => {
        if (cancelled) return;
        setError('Couldn’t load your Claude tokens. Check your connection and try again.');
        setLoaded({ uid, tokens: [] });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const generate = useCallback(
    async (label: string) => {
      if (!uid || busy) return;
      setBusy(true);
      setError(null);
      try {
        setNewToken(await createMcpToken(label.trim() || 'Claude'));
        setLoaded({ uid, tokens: await listMcpTokens() });
      } catch {
        setError('Couldn’t generate a token. Try again.');
      } finally {
        setBusy(false);
      }
    },
    [uid, busy],
  );

  const revoke = useCallback(
    async (id: string) => {
      if (!uid || busy || !loaded) return;
      setBusy(true);
      setError(null);
      const previous = loaded;
      setLoaded({ uid, tokens: loaded.tokens.filter((token) => token.id !== id) });
      try {
        await revokeMcpToken(id);
      } catch {
        setLoaded(previous);
        setError('Couldn’t revoke that token. Try again.');
      } finally {
        setBusy(false);
      }
    },
    [uid, busy, loaded],
  );

  const current = loaded && loaded.uid === uid ? loaded : null;
  return {
    isLoaded: current !== null,
    tokens: current?.tokens ?? [],
    busy,
    error,
    newToken,
    serverUrl: MCP_SERVER_URL,
    generate,
    revoke,
    dismissNewToken: () => setNewToken(null),
  };
}
