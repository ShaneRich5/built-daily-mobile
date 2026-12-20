import { dateKey } from '@/lib/date-keys';
import {
  buildHealthBatch,
  changedEntries,
  chunkBatch,
  nextLastSent,
  planSourceRemoval,
  shouldAutoSync,
  syncDateKeys,
} from '@/lib/health-sync';
import {
  deleteDailyMetricsDay,
  listDailyMetricsWithSource,
  setManualDailyMetric,
} from '@/services/firestore/challenge-repository';
import {
  clearConnection,
  deleteIngestToken,
  getConnection,
  getIngestToken,
  saveConnection,
  saveIngestToken,
} from '@/services/health/connection-store';
import {
  createIngestToken,
  IngestTokenRejectedError,
  postDailyTotals,
  revokeIngestToken,
} from '@/services/health/ingest-api';
import { platformHealthProvider } from '@/services/health/platform-provider';
import type { HealthProvider } from '@/services/health/provider';
import type {
  HealthAvailability,
  HealthConnection,
  HealthDailyEntry,
  HealthPermissionStatus,
  HealthSource,
} from '@/types/health';
import { DAILY_METRIC_SOURCE_LABELS } from '@/types/daily-metric';

// Health sync: read daily step totals from this phone's health store and send
// them to Built Daily as `apple_health` / `health_connect`. The one place that
// ties the provider, the web's ingest API and this device's connection
// together. Screens use it through `useHealthSync`.

/** The provider for this platform. Exported so tests can see which one is used. */
export function getHealthProvider(): HealthProvider {
  return platformHealthProvider;
}

export type HealthStatus = {
  availability: HealthAvailability;
  permission: HealthPermissionStatus;
  /** This device's connection for the user, or null when not connected. */
  connection: HealthConnection | null;
};

export async function getHealthStatus(uid: string): Promise<HealthStatus> {
  const provider = getHealthProvider();
  const availability = await provider.isAvailable();
  const connection = await getConnection(uid);
  if (!availability.available) return { availability, permission: 'not-requested', connection };

  let permission = await provider.getPermissionStatus();
  // Health Connect can't tell "never asked" from "said no"; a connected user
  // was asked, so a missing grant means it was turned off.
  if (connection && permission === 'not-requested' && provider.source === 'health_connect') {
    permission = 'denied';
  }
  return { availability, permission, connection };
}

function tokenLabel(source: HealthSource): string {
  return `Built Daily app: ${DAILY_METRIC_SOURCE_LABELS[source]} sync`;
}

async function ensureIngestToken(uid: string, source: HealthSource): Promise<string> {
  const existing = await getIngestToken(uid);
  if (existing) return existing;
  const token = await createIngestToken(tokenLabel(source));
  await saveIngestToken(uid, token);
  return token;
}

/** Posts in API-sized calls. A rejected token is replaced once, then the call is retried. */
async function postAll(
  uid: string,
  source: HealthSource,
  entries: readonly HealthDailyEntry[],
): Promise<void> {
  let token = await ensureIngestToken(uid, source);
  for (const chunk of chunkBatch(entries)) {
    try {
      await postDailyTotals(token, chunk);
    } catch (error) {
      if (!(error instanceof IngestTokenRejectedError)) throw error;
      await deleteIngestToken(uid);
      token = await ensureIngestToken(uid, source);
      await postDailyTotals(token, chunk);
    }
  }
}

export type ConnectResult =
  | { ok: true; permission: HealthPermissionStatus; sync: SyncResult }
  | { ok: false; reason: 'unavailable' | 'denied' };

/**
 * Asks for permission to read steps, remembers the connection, and runs the
 * first sync (which reaches back a month). Throws if the server can't be
 * reached; the connection is kept, so the next sync tries again.
 */
export async function connectHealth(uid: string, now = new Date()): Promise<ConnectResult> {
  const provider = getHealthProvider();
  const availability = await provider.isAvailable();
  if (!availability.available || !provider.source) return { ok: false, reason: 'unavailable' };

  const permission = await provider.requestPermission();
  if (permission === 'denied') return { ok: false, reason: 'denied' };

  const existing = await getConnection(uid);
  if (!existing || existing.source !== provider.source) {
    await saveConnection(uid, {
      source: provider.source,
      connectedAt: now.toISOString(),
      lastSyncAt: null,
      lastSent: {},
    });
  }
  return { ok: true, permission, sync: await syncHealth(uid, { force: true, now }) };
}

export type SyncResult =
  | { status: 'synced'; sent: number; lastSyncAt: string }
  | { status: 'skipped'; reason: 'not-connected' | 'unavailable' | 'recent' };

const inFlight = new Map<string, Promise<SyncResult>>();

/**
 * Reads the last 7 days (31 on the first sync) and sends the days that
 * changed since this device last sent them. Without `force`, skips when the
 * last sync was under 15 minutes ago. Concurrent calls share one run.
 */
export function syncHealth(
  uid: string,
  { force = false, now = new Date() }: { force?: boolean; now?: Date } = {},
): Promise<SyncResult> {
  const running = inFlight.get(uid);
  if (running) return running;

  const run = runSync(uid, force, now).finally(() => inFlight.delete(uid));
  inFlight.set(uid, run);
  return run;
}

async function runSync(uid: string, force: boolean, now: Date): Promise<SyncResult> {
  const connection = await getConnection(uid);
  if (!connection) return { status: 'skipped', reason: 'not-connected' };
  if (!force && !shouldAutoSync(connection.lastSyncAt, now)) {
    return { status: 'skipped', reason: 'recent' };
  }

  const provider = getHealthProvider();
  if (provider.source !== connection.source || !(await provider.isAvailable()).available) {
    return { status: 'skipped', reason: 'unavailable' };
  }

  const todayKey = dateKey(now);
  const isFirstSync = connection.lastSyncAt == null;
  const keys = syncDateKeys(todayKey, isFirstSync);
  const totals = await provider.readDailyStepTotals(keys[0], keys[keys.length - 1]);
  const batch = buildHealthBatch(totals, connection.source, todayKey);
  const toSend = isFirstSync ? batch : changedEntries(batch, connection.lastSent);

  await postAll(uid, connection.source, toSend);

  const lastSyncAt = now.toISOString();
  await saveConnection(uid, {
    ...connection,
    lastSyncAt,
    lastSent: nextLastSent(connection.lastSent, toSend, todayKey),
  });
  return { status: 'synced', sent: toSend.length, lastSyncAt };
}

/**
 * Stops syncing and deletes every number this source sent, then re-resolves
 * each day (docs/STEP_CHALLENGE.md, Privacy). A typed number and other
 * sources' numbers are kept. Then the app's token is revoked.
 *
 * Needs a connection to the server; throws if a step fails, leaving the
 * connection in place so the user can try again.
 */
export async function disconnectHealth(uid: string): Promise<{ daysCleared: number }> {
  const inFlightSync = inFlight.get(uid);
  if (inFlightSync) await inFlightSync.catch(() => undefined);

  const connection = await getConnection(uid);
  const source = connection?.source ?? getHealthProvider().source;
  if (!source) return { daysCleared: 0 };

  const days = await listDailyMetricsWithSource(uid, source);
  const restore: HealthDailyEntry[] = [];
  let daysCleared = 0;
  for (const day of days) {
    const plan = planSourceRemoval(day, source);
    if (!plan) continue;
    await deleteDailyMetricsDay(uid, plan.dateKey);
    if (plan.manual != null) {
      await setManualDailyMetric(uid, plan.dateKey, 'steps', plan.manual);
    }
    for (const other of plan.restore) {
      restore.push({
        date: plan.dateKey,
        metric: 'steps',
        value: other.value,
        source: other.source,
      });
    }
    daysCleared += 1;
  }

  if (restore.length > 0) await postAll(uid, source, restore);

  const token = await getIngestToken(uid);
  if (token) {
    // Best effort: the values are already gone, and a leftover token can
    // still be revoked from the web's Settings.
    await revokeIngestToken(token).catch(() => undefined);
    await deleteIngestToken(uid);
  }
  await clearConnection(uid);
  return { daysCleared };
}
