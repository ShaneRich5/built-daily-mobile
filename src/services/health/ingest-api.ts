import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';

import { WEB_APP_URL } from '@/constants/links';
import { getFirebaseAuth } from '@/services/firebase';
import type { HealthDailyEntry } from '@/types/health';

// The web app's health ingest API, `POST /api/health/daily`
// (docs/STEP_CHALLENGE.md §5 there). It writes only
// `metrics.steps.sources.<source>` and re-resolves `value` with the shared
// rule, server side. The app can't write synced sources itself: the Firestore
// rules allow only `sources.manual` from a client.
//
// The API takes a personal access token (the same kind as the MCP server),
// not a Firebase ID token. So on connect the app makes one for itself through
// `/api/mcp/tokens` — which is signed with the ID token, like the calendar
// feed — keeps it in SecureStore, and revokes it on disconnect.

/** The API turned the token down; make a new one and try again. */
export class IngestTokenRejectedError extends Error {
  constructor() {
    super('Health ingest token was rejected');
    this.name = 'IngestTokenRejectedError';
  }
}

async function idTokenHeader(): Promise<Record<string, string>> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error('Not signed in');
  return { Authorization: `Bearer ${await user.getIdToken()}` };
}

/** Makes a token for this device's health sync. Shown in the web's token list under `label`. */
export async function createIngestToken(label: string): Promise<string> {
  const response = await fetch(`${WEB_APP_URL}/api/mcp/tokens`, {
    method: 'POST',
    headers: { ...(await idTokenHeader()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ label }),
  });
  if (!response.ok) throw new Error(`Token create failed (${response.status})`);
  const body = (await response.json()) as { token?: unknown };
  if (typeof body.token !== 'string' || !body.token) throw new Error('Token create returned none');
  return body.token;
}

/**
 * The id the web stores a token under: its SHA-256, hex (`hashSecret` in the
 * web's `mcp/crypto.ts`). Raw tokens are never stored there.
 */
export async function ingestTokenId(token: string): Promise<string> {
  const hex = await digestStringAsync(CryptoDigestAlgorithm.SHA256, token);
  return hex.toLowerCase();
}

/** Revokes the token. A token that's already gone counts as revoked. */
export async function revokeIngestToken(token: string): Promise<void> {
  const id = await ingestTokenId(token);
  const response = await fetch(`${WEB_APP_URL}/api/mcp/tokens?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: await idTokenHeader(),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Token revoke failed (${response.status})`);
  }
}

/** Sends one batch (at most 31 entries). The API saves all of it or none. */
export async function postDailyTotals(
  token: string,
  entries: readonly HealthDailyEntry[],
): Promise<void> {
  if (entries.length === 0) return;
  const response = await fetch(`${WEB_APP_URL}/api/health/daily`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(entries),
  });
  if (response.status === 401) throw new IngestTokenRejectedError();
  if (!response.ok) throw new Error(`Health ingest failed (${response.status})`);
}
