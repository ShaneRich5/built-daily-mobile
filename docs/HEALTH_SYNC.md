# Health sync: steps from Apple Health and Health Connect

The app reads **daily step totals** from Apple Health (HealthKit) on iOS and from
Health Connect on Android, and sends them to Built Daily so step challenges fill
in on their own. It follows the web app's design record,
`docs/STEP_CHALLENGE.md` in `ShaneRich5/built-daily`, and its data contract,
`docs/DATA_MODEL.md` there.

- Read-only. The app asks to **read steps** and nothing else. It never writes to
  Apple Health or Health Connect.
- Daily totals only. Each local calendar day's total, as the health store
  computes it (it already merges phone and watch). No samples, no locations.
- Not in Expo Go. Both libraries are native modules, so syncing needs a
  development build or a store build. In Expo Go and on web, Settings › Health
  data says so, and everything else works as before.

## How it works

```
Apple Health / Health Connect        (on the phone)
        │  one total per local day, last 7 days (31 on the first sync)
        ▼
src/services/health/healthkit.ios.ts | health-connect.android.ts
        │  HealthProvider.readDailyStepTotals(from, to)
        ▼
src/lib/health-sync.ts               (pure: days, bounds, batch, throttle)
        ▼
src/services/health/health-sync.ts   (connect / sync / disconnect)
        │  POST {WEB_APP_URL}/api/health/daily
        │  [{ date, metric: "steps", value, source: "apple_health" | "health_connect" }]
        ▼
users/{uid}/dailyMetrics/{YYYY-MM-DD}.metrics.steps.sources.<source>
        └─ the server re-resolves `value`: a typed number wins, else the
           highest synced number. Sources are never added together.
```

### Why the app goes through the web API

The deployed Firestore rules let a client write only `sources.manual` on a
`dailyMetrics` day. A client write that touches `sources.apple_health` or
`sources.health_connect` is denied. The web's `POST /api/health/daily` is the
supported way in for synced sources: it validates each entry (0 to 100,000
steps, a real day, at most 31 entries per call), writes only that source's key,
and re-resolves the day with the same rule both apps use.

That API takes a **personal access token** (the same kind the MCP server
uses), not a Firebase ID token. So, on connect:

1. The app calls `POST /api/mcp/tokens` with the user's Firebase ID token (the
   same way the calendar feed calls `/api/calendar-feed`) and gets a token
   labelled "Built Daily app: Apple Health sync" (or Health Connect).
2. The token is kept in the Keychain / Keystore with `expo-secure-store`, per
   user.
3. Each sync posts the changed days with that token. If the API rejects it
   (revoked on the web, say), the app makes a new one once and retries.
4. Disconnect revokes it (`DELETE /api/mcp/tokens?id=<sha256 of the token>`).

### When it syncs

- After connecting: a first sync that reaches back 31 days, so a running
  monthly challenge fills in.
- When the app comes to the foreground, at most every 15 minutes
  (`useHealthAutoSync` in `src/app/(app)/_layout.tsx`). It reads the last 7
  days, so a missed night backfills, and sends only days whose number changed
  since this device last sent them.
- "Sync now" in Settings, any time.

The step challenge card and the log-steps sheet read the day docs live, so a
synced number shows up there as soon as the server writes it, with its source
("from Apple Health"). Typing a number for a day still wins over the sync, and
"Use the synced number" goes back to it.

### Disconnect

Disconnect deletes every number that source sent, then re-resolves each day
(the privacy rule in `STEP_CHALLENGE.md`). Because the rules don't let the app
remove a synced key in place, for each day that has one the app:

1. deletes the day doc (the rules allow the owner to),
2. writes back the typed number, if there was one (`sources.manual` only, which
   the rules allow), and
3. sends any other synced sources (an iOS Shortcut, the assistant) back through
   the API.

Then it revokes the token and forgets the connection on this device. This needs
a network connection; if a step fails, the connection stays so it can be tried
again.

Apps can't revoke their own HealthKit access. To stop sharing completely on
iPhone, turn off Steps in Health › Sharing › Apps › Built Daily. On Android,
"Open Health Connect" goes to Health Connect's own settings.

## Configuration

All native setup is in `app.json` through config plugins. `ios/` and `android/`
are generated (Continuous Native Generation) and are not committed.

| What | Where | Why |
| --- | --- | --- |
| `@kingstinct/react-native-healthkit` plugin | `plugins` | HealthKit entitlement and `NSHealthShareUsageDescription`. `NSHealthUpdateUsageDescription: false` (no write access) and `background: false` (no background-delivery entitlement until it's built). |
| `react-native-health-connect` plugin | `plugins` | The permissions-rationale intent filter (Android 13 and below) and the `ViewPermissionUsageActivity` alias (Android 14+). The library's bundled Expo module registers the permission delegate, so `MainActivity` isn't touched. |
| `android.permission.health.READ_STEPS` | `android.permissions` | The only Health Connect permission requested. |
| `expo-build-properties` → `android.minSdkVersion: 26` | `plugins` | Health Connect needs API 26. SDK 58's default is 24. |
| `expo-secure-store` (`faceIDPermission: false`) | `plugins` | Stores the ingest token. No biometrics are used, so no Face ID string. |
| `ios.bundleIdentifier`, `android.package` | `ios`, `android` | `com.devcorestudios.builtdaily` (the DevCore Studios convention: `com.devcorestudios.<projectname>`). They can't be changed after an app is published. |

## Make a development build

Health sync needs a development build: a debug build of this app with the
native modules compiled in. You still get fast refresh from `npx expo start`.

```bash
# One-time: log in to the Expo account that owns the project (owner "srich5").
npx eas-cli@latest login

# iPhone (a real device; registers it for internal distribution):
npx eas-cli@latest device:create
npx eas-cli@latest build --profile development --platform ios

# iOS Simulator (Apple Health works there; the Health app has no steps until
# you add some: Health › Browse › Activity › Steps › Add Data):
npx eas-cli@latest build --profile development-simulator --platform ios

# Android (a device or an emulator):
npx eas-cli@latest build --profile development --platform android
```

Install the build from the link EAS prints (or the QR code), then start the dev
server and open the app:

```bash
npx expo start --dev-client
```

Building locally works too, with Xcode or Android Studio installed:
`npx expo run:ios` or `npx expo run:android`.

`eas.json` profiles:

- `development`: development client, internal distribution.
- `development-simulator`: the same, as an iOS Simulator build.
- `preview`: a release build for internal testers (no dev client).
- `production`: store builds, with the build number kept by EAS
  (`appVersionSource: remote`, `autoIncrement`).

## Try it

1. Sign in, open Home › account menu › Settings › **Health data**.
2. Tap **Connect Apple Health** / **Connect Health Connect** and allow Steps.
3. You should see "Connected. Synced N days of steps." and a last-synced time.
4. Open Home: the step challenge card shows synced days with a dot, and the
   log-steps sheet says "Synced from Apple Health: 8,214".
5. Type a number for a day in the sheet: it wins. "Use the synced number" goes
   back.
6. Disconnect: the synced numbers disappear from the card, typed ones stay.

Testing notes:

- **iOS Simulator:** HealthKit is available. Add sample steps in the Health
  app. HealthKit never tells an app whether reading was allowed, so if you deny
  Steps the app just sees no data and says so.
- **Android:** Android 14 and later include Health Connect. On Android 13 and
  below, install the Health Connect app from the Play Store first. An emulator
  with Google Play works; add steps with a fitness app or Health Connect's
  developer tools. Without Health Connect, Settings says to install it.
- **Expo Go / web:** Settings › Health data explains that syncing needs the
  installed app. Nothing else changes.
- The web app must be reachable at `WEB_APP_URL` (`src/constants/links.ts`)
  with `FIREBASE_SERVICE_ACCOUNT` set, or the token and ingest calls fail (503)
  and Settings shows "Couldn't sync your steps."

## Store review

**App Store (Apple Health)**

- A privacy policy URL that covers health data, set in App Store Connect.
- App Privacy details: declare Health & Fitness data, linked to the user, used
  for app functionality, not for tracking or advertising.
- App Review guideline 5.1.3: health data can't be used for advertising or
  sold, and can't be stored in iCloud. Built Daily stores daily totals in
  Firestore, which is allowed with consent and a privacy policy.
- Explain in the review notes where steps show up (Home › step challenge) and
  how to connect (Settings › Health data). The usage string in `app.json` is
  what the permission sheet shows.
- If background delivery is added later, it needs the background-delivery
  entitlement (the plugin's `background: true`).

**Google Play (Health Connect)**

- Declare Health Connect data access in the Play Console (App content › Health
  apps), with the one permission used: `READ_STEPS`. Google reviews the
  declaration before the app can read Health Connect data in production. The
  library's README says approval can take up to 7 days, plus 5 to 7 business
  days for the allow-list to reach Health Connect.
- A privacy policy that covers health data, linked in the Play listing.
- The permissions-rationale screen: Health Connect opens the app when the user
  taps the privacy policy link in its permission dialog. The config plugin
  routes that intent to the main activity. **Follow-up:** show the privacy
  policy there (today the app just opens Home). Google checks for this.
- Fill in the Data safety form: health and fitness data, collected, not shared,
  for app functionality.

## Known limits

- **No background sync yet.** Steps sync when the app is opened. HealthKit
  background delivery (`subscribeToChanges` + `enableBackgroundDelivery` in
  the library, plus the entitlement) and Health Connect background reads (the
  `READ_HEALTH_DATA_IN_BACKGROUND` permission and a background task) are
  follow-ups.
- **Steps only.** More metrics (active minutes, distance) are a new entry in
  the web's metric list, its Firestore rules, and a new read here.
- **The ingest token is broad.** It's the same kind of token as the MCP
  server's, so it can do what an MCP token can. It's stored in secure storage
  and revoked on disconnect, and it shows in the web's token list as "Built
  Daily app: … sync". A narrower path would be for the web's
  `/api/health/daily` to also accept a Firebase ID token.
- **Disconnect needs a network connection.** It deletes and rewrites days on
  the server.
- **HealthKit permission status is a guess.** Apple doesn't reveal whether
  reading was allowed, so the card shows "Asked", not "Allowed".
- **Health Connect history.** Without the extra `READ_HEALTH_DATA_HISTORY`
  permission, Health Connect only returns data from up to 30 days before
  access was first granted, so the oldest day of the first sync may come back
  empty.
- **One device's view.** Each phone remembers its own connection. Two phones
  syncing the same source both write `sources.apple_health`; the server keeps
  the last write for the day.
