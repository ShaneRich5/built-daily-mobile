# Production readiness

Audit of what stands between `main` and an internal test build (TestFlight /
Play Internal Testing), then a store release. Taken **Dec 21, 2026** against
`main` at `2671297`. #46 is the step-by-step submission checklist for the
DevCore Studios account; this file is the evidence behind it and the ranking.
Update the status column as items land.

**Ranks:** **Blocker**: no internal test build, or App Review rejects it.
**Should**: fix before testers rely on it or before the public release.
**Nice**: worth doing, not on the critical path.

## How it was checked

| Check | Result |
|---|---|
| `npm run typecheck` | ✅ passes |
| `npm run lint` | ✅ passes |
| `npm test` | ✅ 76 suites, 1,104 tests |
| `npx expo export --platform ios` | ✅ bundles (5.6 MB Hermes bytecode) |
| `npx expo-doctor` | 18/20. The two failures are the online checks (config schema, React Native Directory), which need network access this audit didn't have. Re-run locally. |
| `npm audit --omit=dev` | 20 findings (2 critical, 1 high, 15 moderate, 2 low). See [Dependencies](#dependencies). |
| gitleaks 8.30.1 over all branches and history (56 commits) + the working tree | ✅ no leaks. `.env` is ignored; only `.env.example` (empty values) is committed. |
| CI (`.github/workflows/ci.yml`) | Typecheck, lint and Jest on every PR and push to `main`. Last 5 runs on `main` green. |

`npm ci` fails on npm 10 (Node 22's default) with "lock file out of sync"
because of how npm 10 resolves the `overrides` in `package.json`. CI uses
Node 24 / npm 11, where it works. Use Node 24 locally, as CI does.

## Blockers

| # | Area | Finding | Who | Status |
|---|---|---|---|---|
| B1 | Identity | `ios.bundleIdentifier` / `android.package` are `com.shanerich5.builtdaily`; the convention is `com.devcorestudios.builtdaily`, and it can't change after the first upload. Display name is `built-daily-mobile`. | Code | PR #51 (open) fixes both |
| B2 | App icon | `assets/images/icon.png` and `assets/expo.icon` are the **Expo starter icon** (blue chevron). The Android adaptive icon is the starter too (background `#E6F4FE`). App Review rejects placeholder icons, and testers will see it on their home screen. | Owner (artwork), then code | Open |
| B3 | Account deletion | Apps that let users create an account must let them delete it in-app (Guideline 5.1.1(v)). Neither the web nor mobile can. Needs a server route on the web (Admin SDK) that removes `users/{uid}` and its subcollections, group memberships, calendar feed token, public profile, MCP tokens and the Auth user; then Settings → Delete account here. | Web first, then mobile | Open (#46) |
| B4 | Privacy policy | No privacy policy or support page exists (the web app has no `/privacy` route). Required by App Store Connect, the Play listing, HealthKit (5.1.3) and Health Connect's permission dialog. | Owner (content), web (route) | Open |
| B5 | Production env | `EXPO_PUBLIC_FIREBASE_*` live only in a local `.env`. An EAS build without them throws at startup (`assertConfigured` in `src/services/firebase.ts`). Add them as EAS environment variables for `preview` and `production`. | Owner | Open |
| B6 | Store records | App ID and App Store Connect record for the final bundle ID; Play Console app; `submit.production` in `eas.json` has no `ascAppId` yet. | Owner | Open |
| B7 | Privacy manifest | No `ios.privacyManifests` in `app.json`. Apple needs every required-reason API declared; it doesn't reliably read the manifests inside static CocoaPods, so Expo recommends copying them into app config. | Code | **Fixed in this pass** (see below) |

## Should

| # | Area | Finding | Who | Status |
|---|---|---|---|---|
| S1 | Crash reporting | Nothing reports crashes or JS errors from a build (no Sentry or similar). TestFlight's crash logs miss JS exceptions. `@sentry/react-native` has an Expo config plugin; it needs a Sentry project and an auth token as an EAS secret. | Owner (account), then code | Open |
| S2 | Sign in with Apple | Required only if Google sign-in ships (Guideline 4.8, #3). Email/password alone is fine for v1. | Decide | Open |
| S3 | Dependencies | See [Dependencies](#dependencies): the runtime findings are in Firebase's and Metro's transitive packages and are fixable without SDK changes. | Code | Partly fixed (see below) |
| S4 | Health permissions | HealthKit read text is set; `NSHealthUpdateUsageDescription: false` (read only) is right. Health Connect's rationale intent opens Home instead of the privacy policy (`docs/HEALTH_SYNC.md`). Play reviews the Health apps declaration before production reads work (up to ~2 weeks). | Code after B4; Owner (Play form) | Open |
| S5 | Workout timer | The owner wants the workout timer back, accurate across backgrounding. Both apps removed it (web `55cec3c`). | Code | **PR in this pass** (see below) |
| S6 | OTA updates | No `expo-updates`, so every JS fix needs a new store build. Add it with a `runtimeVersion` policy before the public release. | Code + owner (EAS) | Open |
| S7 | Demo account | App Review needs a login with a few workouts, a template and a group. | Owner | Open |
| S8 | Expo project | `app.json` `owner` is now `devcore-studios` (merged in #52). Check that the EAS project id (`fc3dd95b…`) belongs to that org, or builds fail to resolve credentials. | Owner | Check |
| S9 | Commit authorship | Several commits on `main` (e.g. #49, #50) are authored as an AI identity. Harmless for the build; only matters if the history should read as yours. | Owner | Note |

## Nice

| # | Area | Finding |
|---|---|---|
| N1 | Firebase App Check | Not enabled on web or mobile; the Firestore rules are the only gate. Worth adding once the app is public (needs a native module, so a dev build). |
| N2 | Offline | The Firestore JS SDK on React Native uses a memory cache, so a cold start offline shows nothing. Fine for testers; the web's offline goal isn't met on mobile. |
| N3 | E2E | No Maestro flows yet (AGENTS.md). A sign-in → log a set → finish flow on EAS Workflows would catch native regressions. |
| N4 | README | Still the `create-expo-app` template text. |
| N5 | iPad | `supportsTablet` isn't set (defaults to iPhone only). Decide before submission: iPad support adds screenshot requirements. |

## Details

### App config (`app.json`)

- **Versioning:** `version` `1.0.0`; `eas.json` uses `appVersionSource: remote`
  with `autoIncrement` on `production`, so build numbers are managed by EAS. ✅
- **EAS profiles:** `development`, `development-simulator`, `preview`
  (internal), `production`. ✅ No `env` per profile; see B5.
- **Permissions:** Android declares only `health.READ_STEPS`. HealthKit
  plugin: read-only, no background delivery. `expo-secure-store` Face ID text
  disabled (not used). ✅
- **Splash:** `#047857` with `splash-icon.png`. The image is 228×213; fine for
  the splash plugin, but check it is the Built Daily mark and not the starter.
- **Scheme:** `builtdailymobile` (join links use it). See #46 for the rename
  decision.
- **Encryption export compliance:** `usesNonExemptEncryption: false` is added
  by PR #51.

### Auth

Email/password through Firebase Auth, persisted with AsyncStorage
(`initializeAuth` + `getReactNativePersistence`). No Google or Apple sign-in
(#3). The only credential the app stores (the health ingest token) goes to
the Keychain / Keystore via SecureStore. ✅

### Data sync and security rules

The app writes the same Firestore documents as the web, and the web's
`firestore.rules` is the only enforcement. Checked against the web repo's
rules on Dec 21:

- `validWorkoutSessionWrite` requires the full key set (`hasAll`) and checks
  types and limits. Mobile's `fromNewSession` writes every key, and patches go
  through `updateDoc`, so the merged document still has them all. ✅
- `activeDurationSec` must be `null` or an **integer** from 0 to 86,400. The
  timer PR rounds and clamps to that range, with tests.
- Deleting (not discarding) workouts matches the rules, which reject a
  `discarded` status. ✅
- Rules changes are tested on the web (`tests/rules/`); mobile has no rules
  tests of its own and relies on the web's. Keep any new mobile-written field
  in step with a web rules test.

### Dependencies

`npm audit --omit=dev` on Dec 21:

| Package | Severity | Where it comes from | Runtime? | Fix |
|---|---|---|---|---|
| `websocket-driver` ≤0.8.2 | critical | `firebase` → `@firebase/database` → `faye-websocket` | Bundled, but the advisories are about parsing a server handshake / client frames; the app is a client | `npm audit fix` (lockfile only) |
| `cross-spawn` 7.0.0–7.1.0 | critical | build tooling | No (Windows-only spawn issue) | `npm audit fix` |
| `ws` 7.x / 8.x | high | Metro, React Native dev tools | No (dev server only) | `npm audit fix` |
| `terser`, `node-forge`, `minimatch` | moderate/low | build tooling | No | `npm audit fix` |
| `glob` via `jest` 30.5 | moderate | tests | No | Wait for a Jest release; the suggested fix is a Jest downgrade |
| `css-what` / `css-select` via `react-native-svg` | moderate | `react-native-svg`, `lucide-react-native`, `react-native-body-highlighter` | Parses SVG CSS selectors from the app's own icons only | No fix upstream; `react-native-svg` is SDK-pinned. Accept. |

Per AGENTS.md, SDK packages move only with `npx expo install --fix`; never
`npm audit fix --force`.

### What only the owner can do

1. Final app icon and adaptive icon artwork (B2).
2. Privacy policy and support URL content (B4), and the App Privacy label /
   Play Data safety form: health & fitness, account info, user content; linked
   to the user; no tracking.
3. EAS environment variables for Firebase (B5); register the iOS/Android apps
   in the Firebase console with the new bundle ID.
4. App Store Connect and Play Console records (B6), Health apps declaration
   (S4), demo account (S7), Sentry project (S1).
5. Run `eas build` / `eas submit` (never run from automation here).
6. Verify on a physical iPhone: the timer across lock/unlock and app switch,
   sign-in, finishing a workout and seeing it on the web.
