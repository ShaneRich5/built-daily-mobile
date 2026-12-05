import Constants, { ExecutionEnvironment } from 'expo-constants';

/**
 * True inside Expo Go, which only ships Expo's own native modules. The health
 * libraries need a development build; in Expo Go health sync is shown as
 * unavailable instead of crashing.
 */
export function isExpoGo(): boolean {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}

/**
 * Loads a native library on first use, or null when it can't load. Both
 * health libraries look up their native module as soon as they're evaluated
 * and throw when it's missing, so they're never imported at the top of a
 * file: callers pass a `require` here instead.
 */
export function loadNativeModule<T>(load: () => T): T | null {
  if (isExpoGo()) return null;
  try {
    return load();
  } catch {
    return null;
  }
}
