/**
 * Apple's "required reason" APIs: the privacy manifest declarations an iOS
 * build has to carry (https://docs.expo.dev/guides/apple-privacy/).
 *
 * Native libraries ship their own `PrivacyInfo.xcprivacy`, but Apple does not
 * reliably read the ones inside static CocoaPods, so Expo's advice is to copy
 * every library's reasons into `ios.privacyManifests` in `app.json`. These
 * helpers let a test compare the two, so adding a native library whose
 * manifest needs a new reason fails CI instead of an App Store upload.
 *
 * Pure string handling: no file system, no React, no Expo.
 */

/** API category → the reason codes declared for it, e.g. `CA92.1`. */
export type AccessedApiReasons = Map<string, Set<string>>;

/** One entry of `ios.privacyManifests.NSPrivacyAccessedAPITypes` in app.json. */
export type AccessedApiEntry = {
  NSPrivacyAccessedAPIType: string;
  NSPrivacyAccessedAPITypeReasons: string[];
};

function addReasons(into: AccessedApiReasons, type: string, reasons: Iterable<string>) {
  const set = into.get(type) ?? new Set<string>();
  for (const reason of reasons) set.add(reason);
  into.set(type, set);
}

/**
 * Reads the accessed-API declarations out of a `PrivacyInfo.xcprivacy` plist.
 *
 * Not a general plist parser: it relies on the shape every manifest has, where
 * each `NSPrivacyAccessedAPIType` string is followed, in the same `<dict>`, by
 * an `NSPrivacyAccessedAPITypeReasons` array of reason strings. Splitting on
 * the type key keeps each entry's reasons with its own category.
 */
export function parsePrivacyManifest(xml: string): AccessedApiReasons {
  const result: AccessedApiReasons = new Map();

  const entries = xml.split(/<key>\s*NSPrivacyAccessedAPIType\s*<\/key>/).slice(1);
  for (const entry of entries) {
    const type = /^\s*<string>([^<]+)<\/string>/.exec(entry);
    if (!type) continue;

    const reasonsBlock =
      /<key>\s*NSPrivacyAccessedAPITypeReasons\s*<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(entry);
    const reasons = reasonsBlock
      ? [...reasonsBlock[1].matchAll(/<string>([^<]+)<\/string>/g)].map(([, code]) => code.trim())
      : [];

    addReasons(result, type[1].trim(), reasons);
  }

  return result;
}

/** Several manifests → one set of declarations, as the app as a whole needs. */
export function mergeReasons(manifests: Iterable<AccessedApiReasons>): AccessedApiReasons {
  const merged: AccessedApiReasons = new Map();
  for (const manifest of manifests) {
    for (const [type, reasons] of manifest) addReasons(merged, type, reasons);
  }
  return merged;
}

/** `app.json`'s entries → the same map shape, for comparison. */
export function reasonsFromConfig(entries: readonly AccessedApiEntry[] | undefined): AccessedApiReasons {
  const result: AccessedApiReasons = new Map();
  for (const entry of entries ?? []) {
    addReasons(result, entry.NSPrivacyAccessedAPIType, entry.NSPrivacyAccessedAPITypeReasons ?? []);
  }
  return result;
}

/**
 * What `declared` is missing from `required`, as `Category: REASON` strings,
 * sorted so a failing test prints a stable list.
 */
export function missingReasons(required: AccessedApiReasons, declared: AccessedApiReasons): string[] {
  const missing: string[] = [];
  for (const [type, reasons] of required) {
    const have = declared.get(type);
    for (const reason of reasons) {
      if (!have?.has(reason)) missing.push(`${type}: ${reason}`);
    }
  }
  return missing.sort();
}
