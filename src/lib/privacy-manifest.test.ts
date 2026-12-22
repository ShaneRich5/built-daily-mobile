// The app config check below reads node_modules, so this test (only) needs Node types.
/// <reference types="node" />

import fs from 'fs';
import path from 'path';

import appConfig from '../../app.json';

import {
  mergeReasons,
  missingReasons,
  parsePrivacyManifest,
  reasonsFromConfig,
  type AccessedApiEntry,
} from './privacy-manifest';

const MANIFEST = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>NSPrivacyAccessedAPITypes</key>
  <array>
    <dict>
      <key>NSPrivacyAccessedAPIType</key>
      <string>NSPrivacyAccessedAPICategoryFileTimestamp</string>
      <key>NSPrivacyAccessedAPITypeReasons</key>
      <array>
        <string>C617.1</string>
        <string>3B52.1</string>
      </array>
    </dict>
    <dict>
      <key>NSPrivacyAccessedAPIType</key>
      <string>NSPrivacyAccessedAPICategoryUserDefaults</string>
      <key>NSPrivacyAccessedAPITypeReasons</key>
      <array>
        <string>CA92.1</string>
      </array>
    </dict>
  </array>
  <key>NSPrivacyCollectedDataTypes</key>
  <array>
    <dict>
      <key>NSPrivacyCollectedDataType</key>
      <string>NSPrivacyCollectedDataTypeCrashData</string>
    </dict>
  </array>
  <key>NSPrivacyTracking</key>
  <false/>
</dict>
</plist>`;

const asObject = (reasons: Map<string, Set<string>>) =>
  Object.fromEntries([...reasons].map(([type, codes]) => [type, [...codes].sort()]));

describe('parsePrivacyManifest', () => {
  it('keeps each category with its own reasons', () => {
    expect(asObject(parsePrivacyManifest(MANIFEST))).toEqual({
      NSPrivacyAccessedAPICategoryFileTimestamp: ['3B52.1', 'C617.1'],
      NSPrivacyAccessedAPICategoryUserDefaults: ['CA92.1'],
    });
  });

  it('reads a manifest that declares no accessed APIs as empty', () => {
    expect(parsePrivacyManifest('<plist><dict><key>NSPrivacyTracking</key><false/></dict></plist>').size).toBe(0);
  });
});

describe('missingReasons', () => {
  const required = mergeReasons([
    parsePrivacyManifest(MANIFEST),
    new Map([['NSPrivacyAccessedAPICategorySystemBootTime', new Set(['35F9.1'])]]),
  ]);

  it('lists every reason the config leaves out', () => {
    const declared = reasonsFromConfig([
      {
        NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp',
        NSPrivacyAccessedAPITypeReasons: ['C617.1'],
      },
    ]);

    expect(missingReasons(required, declared)).toEqual([
      'NSPrivacyAccessedAPICategoryFileTimestamp: 3B52.1',
      'NSPrivacyAccessedAPICategorySystemBootTime: 35F9.1',
      'NSPrivacyAccessedAPICategoryUserDefaults: CA92.1',
    ]);
  });

  it('is empty when the config covers everything', () => {
    expect(missingReasons(required, required)).toEqual([]);
  });
});

/**
 * Every native library's manifest, as installed. Walks `node_modules` a few
 * levels deep (manifests sit in `<package>/ios/` or a little below it).
 */
function installedManifests(root: string): string[] {
  const found: string[] = [];
  const skip = new Set(['example', 'examples', '__tests__', '.bin', 'docs']);

  const walk = (dir: string, depth: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (depth >= 6 || skip.has(entry.name) || (entry.name === 'node_modules' && depth > 0)) {
          continue;
        }
        walk(path.join(dir, entry.name), depth + 1);
      } else if (entry.name === 'PrivacyInfo.xcprivacy') {
        found.push(path.join(dir, entry.name));
      }
    }
  };

  walk(root, 0);
  return found;
}

describe('app.json privacy manifest', () => {
  it('declares every reason the installed native libraries need', () => {
    const manifests = installedManifests(path.join(__dirname, '../../node_modules'));
    // React Native itself always ships one, so finding none means the walk broke.
    expect(manifests.length).toBeGreaterThan(0);

    const required = mergeReasons(
      manifests.map((file) => parsePrivacyManifest(fs.readFileSync(file, 'utf8'))),
    );
    const entries = (appConfig.expo.ios as { privacyManifests?: { NSPrivacyAccessedAPITypes?: AccessedApiEntry[] } })
      .privacyManifests?.NSPrivacyAccessedAPITypes;

    // A failure names what to add to `expo.ios.privacyManifests` in app.json.
    expect(missingReasons(required, reasonsFromConfig(entries))).toEqual([]);
  });
});
