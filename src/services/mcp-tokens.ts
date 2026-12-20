import { WEB_APP_URL } from '@/constants/links';
import { getFirebaseAuth } from '@/services/firebase';

// Claude connector tokens live behind the web app's API (`mcpTokens/{hash}` is
// server-only), so the app calls the same `/api/mcp/tokens` the web's
// Settings › Connect to Claude does, signed with the user's Firebase ID token.
// Raw tokens are never stored: one is shown once, right after it's made.

export type McpTokenSummary = {
  id: string;
  label: string | null;
  createdAt: string | null;
  lastUsedAt: string | null;
};

/** The address Claude's custom connector points at. */
export const MCP_SERVER_URL = `${WEB_APP_URL}/api/mcp`;

async function callTokensApi(method: 'GET' | 'POST' | 'DELETE', init?: { query?: string; body?: unknown }) {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error('Not signed in');

  const idToken = await user.getIdToken();
  const response = await fetch(`${WEB_APP_URL}/api/mcp/tokens${init?.query ?? ''}`, {
    method,
    headers: {
      Authorization: `Bearer ${idToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  if (!response.ok) throw new Error(`MCP tokens ${method} failed (${response.status})`);
  return (await response.json()) as unknown;
}

/** Reads the list response, dropping anything malformed. */
export function tokensFromResponse(body: unknown): McpTokenSummary[] {
  const rows = (body as { tokens?: unknown } | null)?.tokens;
  if (!Array.isArray(rows)) return [];
  const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return rows.flatMap((row): McpTokenSummary[] => {
    if (!row || typeof row !== 'object') return [];
    const r = row as Record<string, unknown>;
    if (typeof r.id !== 'string' || !r.id) return [];
    return [{ id: r.id, label: text(r.label), createdAt: text(r.createdAt), lastUsedAt: text(r.lastUsedAt) }];
  });
}

/** The signed-in user's tokens (metadata only). Throws on failure. */
export async function listMcpTokens(): Promise<McpTokenSummary[]> {
  return tokensFromResponse(await callTokensApi('GET'));
}

/** Makes a token and returns it raw — the only time it's ever visible. Throws on failure. */
export async function createMcpToken(label: string): Promise<string> {
  const body = (await callTokensApi('POST', { body: { label: label.slice(0, 80) } })) as { token?: unknown };
  if (typeof body?.token !== 'string' || !body.token) throw new Error('No token returned');
  return body.token;
}

/** Revokes one token; Claude loses access with it at once. Throws on failure. */
export async function revokeMcpToken(id: string): Promise<void> {
  await callTokensApi('DELETE', { query: `?id=${encodeURIComponent(id)}` });
}
