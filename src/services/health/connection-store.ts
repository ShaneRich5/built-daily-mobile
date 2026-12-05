import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import type { HealthConnection, HealthSource } from '@/types/health';

// What this device remembers about a user's health connection. Per user, so
// signing in as someone else never syncs into the wrong account.
//
// - The connection (source, when, last sync) is plain app state: AsyncStorage.
// - The ingest token is a credential: the Keychain / Keystore via SecureStore.

const connectionKey = (uid: string) => `healthSync.connection.${uid}`;
const tokenKey = (uid: string) => `healthSync.token.${uid}`;

const SOURCES: readonly HealthSource[] = ['apple_health', 'health_connect'];

/** Parses what was stored, or null for anything that isn't a connection. */
export function parseConnection(raw: string | null): HealthConnection | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<HealthConnection>;
    if (!data || !SOURCES.includes(data.source as HealthSource)) return null;
    if (typeof data.connectedAt !== 'string') return null;
    const lastSent: Record<string, number> = {};
    for (const [date, value] of Object.entries(data.lastSent ?? {})) {
      if (typeof value === 'number') lastSent[date] = value;
    }
    return {
      source: data.source as HealthSource,
      connectedAt: data.connectedAt,
      lastSyncAt: typeof data.lastSyncAt === 'string' ? data.lastSyncAt : null,
      lastSent,
    };
  } catch {
    return null;
  }
}

export async function getConnection(uid: string): Promise<HealthConnection | null> {
  return parseConnection(await AsyncStorage.getItem(connectionKey(uid)));
}

export async function saveConnection(uid: string, connection: HealthConnection): Promise<void> {
  await AsyncStorage.setItem(connectionKey(uid), JSON.stringify(connection));
}

export async function clearConnection(uid: string): Promise<void> {
  await AsyncStorage.removeItem(connectionKey(uid));
}

export async function getIngestToken(uid: string): Promise<string | null> {
  return SecureStore.getItemAsync(tokenKey(uid));
}

export async function saveIngestToken(uid: string, token: string): Promise<void> {
  await SecureStore.setItemAsync(tokenKey(uid), token);
}

export async function deleteIngestToken(uid: string): Promise<void> {
  await SecureStore.deleteItemAsync(tokenKey(uid));
}
