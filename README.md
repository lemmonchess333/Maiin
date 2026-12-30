# Tropos / Maiin

An adaptive fitness tracker for hybrid athletes — combines food, lifting,
running, and progress tracking in one app. Ships as a native iOS app via
Capacitor, and as a React PWA (Firebase Hosting, with GitHub Pages as the
preview build). Android is planned, not built.

This file is the entry point for anyone touching the codebase. For
deep design context, see `CLAUDE.md` (project conventions + invariants).

---

## Quick start

```bash
nvm use         # if you use nvm; this repo targets Node 22 LTS
npm install
cp .env.example .env.local   # fill in the Firebase / Stripe / Vertex env vars
npm run dev
```

Hot-reload dev server runs on http://localhost:5173/Maiin/ (note the
`/Maiin/` base path — see the Vite config in `vite.config.ts`).

For artwork review, open http://localhost:5173/Maiin/exercise-library/ after
starting the dev server. The grid uses the approved exercise frames and full
form viewer, with larger previews, playback controls and review flags saved in
that browser. It is a standalone development page, outside the production app.

---

## Tech stack

- **Frontend:** React 19 + TypeScript 5.9 + Vite 8 (Rolldown)
- **Styling:** Tailwind CSS v4 via `@tailwindcss/vite`
- **Routing:** React Router v7
- **Backend:** Firebase 12 (Auth, Firestore, Cloud Functions, Storage)
- **AI:** Vertex AI / Gemini (food image + text parsing)
- **Charts:** Recharts 3
- **Maps:** MapLibre GL 6
- **Animation:** Framer Motion 14 (gated through `useReducedMotion`)
- **PWA:** custom service worker (`public/sw.js`) and registration (`src/lib/register-sw.ts`)
- **Native:** Capacitor 8 (iOS; Android planned)
- **Payments:** RevenueCat in-app purchases on iOS (ADR-0006); Stripe
  Checkout is server-side only and dormant
- **Testing:** Vitest 4 + React Testing Library + jsdom (unit),
  Playwright (E2E), Firebase Local Emulator Suite (rules and functions,
  `npm run test:rules`, run in CI)

Folder map and architectural notes live in `CLAUDE.md`.

---

## Environment variables

Copied to `.env.local` for dev, set via deploy environment for production.

### Firebase (web SDK)

```
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
```

### App Check

```
VITE_RECAPTCHA_V3_SITE_KEY=           # from Firebase console → App Check
VITE_APP_CHECK_DEBUG_TOKEN=           # optional, local dev only
```

App Check debug tokens work only with the local development server. Every Vite
build rejects a configured debug token, including values in `.env.local` and
custom-mode env files. Remove that value before building; never publish it.

Artwork preview/extraction scripts use the direct `sharp` development dependency.
PWA icons are committed assets; the build does not run an icon generator.

### Stripe (web + Android payments)

```
VITE_STRIPE_MONTHLY_PRICE_ID=         # client-side display + checkout
VITE_STRIPE_YEARLY_PRICE_ID=
VITE_STRIPE_CHECKOUT_URL=             # defaults to /api/create-checkout-session
```

### Vertex AI / Gemini (Cloud Functions only — set in functions config)

```
firebase functions:config:set vertex.location=us-central1
firebase functions:config:set vertex.project_id=$PROJECT_ID
```

### In-app purchases

App Store purchases and restores go through RevenueCat (ADR-0006); the
functions hold no App Store key. Setup, including the RevenueCat secrets,
is in `docs/iap/revenuecat-setup.md`.

### Stripe (Cloud Functions only — server-side keys)

```
firebase functions:secrets:set STRIPE_SECRET_KEY
firebase functions:secrets:set STRIPE_WEBHOOK_SECRET
# Plain variables (set in functions/.env or GitHub Actions repository variables):

# Server-side price allowlist (PR D — audit P0 #2). The CHECKOUT
# endpoint rejects any priceId not in this allowlist. Setting only
# the prices you actually sell here is the failsafe.
STRIPE_PRICE_ID_MONTHLY=price_xxxxx
STRIPE_PRICE_ID_YEARLY=price_xxxxx
STRIPE_PRICE_ID_LIFETIME=price_xxxxx   # optional
```

---

## Test commands

| Command               | Scope                                                    |
| --------------------- | -------------------------------------------------------- |
| `npm run lint`        | ESLint over TypeScript + TSX                             |
| `npx tsc --noEmit`    | TypeScript type check (project + functions are separate) |
| `npm run test`        | Vitest unit tests (`src/**`)                             |
| `npm run test:watch`  | Vitest watch mode                                        |
| `npm run test:e2e`    | Playwright E2E (requires `npm run preview` server)       |
| `npm run test:e2e:ui` | Playwright interactive UI                                |
| `npm run build`       | Production Vite build (also runs `tsc -b`)               |
| `npm run verify`      | `lint && build && test` — the standard pre-handback gate |

Functions tests are excluded from the root Vitest run by
`vitest.config.ts:21`. Cloud Function unit tests are a separate
infrastructure ticket (audit P0 #1 follow-up).

---

## Firebase setup

### First-time configuration

1. Create the Firebase project (or use the existing
   `adaptive-fitness-af8bb`).
2. Enable Authentication providers: Email/Password, Google, Apple
   (the Apple provider needs the Services ID + Team ID registered
   in Apple Developer).
3. Create the Firestore database (production mode).
4. Enable Cloud Storage.
5. Deploy Firestore + Storage rules:
   ```bash
   firebase deploy --only firestore:rules,storage
   ```
6. Deploy Cloud Functions:
   ```bash
   cd functions && npm install && cd ..
   firebase deploy --only functions
   ```

### App Check setup

See `docs/app-check-rollout.md` for the full staged-rollout plan.
Today web uses reCAPTCHA v3; native attestation is unwired
(audit P0 #6 — code-side injection point shipped in PR F, plugin
install + enforcement flip are the remaining manual steps).

### Local emulator

Recommended for safe iteration on rules / Cloud Functions / payment
webhooks without touching production.

```bash
npm install -g firebase-tools
firebase emulators:start
```

Connects automatically from `src/lib/firebase.ts` when
`VITE_USE_FIREBASE_EMULATOR=true` is set in `.env.local`.

---

## Capacitor — iOS / Android builds

### iOS

Requires macOS + Xcode 16.3+ (the Swift package declares
swift-tools-version 6.1).

```bash
npm run build:ios        # the native build (CAPACITOR_BUILD) + cap sync ios
npx cap open ios         # opens Xcode workspace
```

A plain `npm run build` is the web build, with the Pages base path; opened
in the app it is a white screen (`deploy-ios.yml` explains).

In Xcode:

- "Signing & Capabilities" → your team must be selected.
- App Attest, Push Notifications, Sign in with Apple and HealthKit are
  already in `App.entitlements`.
- Build → Archive → Distribute via TestFlight. CI does this without a Mac
  (`deploy-ios.yml`, `docs/ios-release.md`).

### Android — PLANNED, not yet reproducible

There is **no `android/` platform directory in this repository** (iOS
only). The Android app is planned; until `npx cap add android` output is
committed, configured, and CI-built, treat every Android mention here as
roadmap, not shipped capability. `npm run build:android` fails fast with
this explanation (2026-07-11 repo audit batch 5 — release claims must be
reproducible from the repository).

When Android is added for real, this section must gain: platform commit,
signing/CI workflow, per-plugin verification (notifications, background
geolocation, purchases, deep links), and store release docs.

### Native plugins

`cap sync` links every plugin in `package.json` into the native project,
so a plugin nothing imports still ships, and still answers to App Review.
Keep this list and the dependencies the same.

- `@capacitor/core`, `@capacitor/app` — platform detection, app state,
  the back button.
- `@capacitor/local-notifications` — meal / workout / streak reminders.
- `@capacitor-firebase/messaging` — push.
- `@capacitor-firebase/authentication` — Google and Apple sign-in.
- `@capacitor-firebase/app-check` — App Attest
  (`docs/app-check-rollout.md`).
- `@capacitor-firebase/analytics` — analytics, without the ad id.
- `@capacitor-community/background-geolocation` — run tracking with the
  screen locked.
- `@revenuecat/purchases-capacitor` — in-app purchases and entitlement
  (ADR-0006). The only StoreKit path. `cordova-plugin-purchase` was
  removed rather than left beside it: `cap sync` re-wires every plugin in
  `package.json` into the native project, so keeping the dependency meant
  shipping two StoreKit observers that race to finish a transaction.
- `@capgo/capacitor-health` — HealthKit steps (ADR-0007). It replaced
  `capacitor-health` on 13 November 2026 because it can also read sleep,
  resting heart rate, heart rate variability and weight, which the old one
  could not. It has no iOS settings link, so the app's own `WatchRun` plugin
  opens the app's page in Settings.
- `capacitor-live-activities` — the run's Live Activity.
- `@capacitor/filesystem` — meal photos kept on the device (Food9).
- `@capacitor/haptics`, `@capacitor/splash-screen`,
  `@capacitor/status-bar`, `@capacitor/text-zoom` — the app shell.

---

## Release checklist

1. **Before you push:** `npm run verify`, everything the required `unit`
   check blocks on.
2. **Server, rules, website, preview:** merging to `main` releases them, by
   Deploy production and nothing else (`docs/agents/ci-cd.md`). Nobody runs
   `firebase deploy` from their own machine.
3. **iPhone app:** the version is `version` in `package.json` (it is also
   `__APP_VERSION__`). `deploy-ios.yml`, run by hand, makes the TestFlight
   build (`docs/ios-release.md`). What has to be true before it goes to
   Apple is `docs/qa/launch-list.md`.

---

## Incident runbook

Something is broken, or has to stop now:
[`docs/ops/undo-a-release.md`](docs/ops/undo-a-release.md) says which switch
turns off what, how to put a release, the rules, the website or a bad iPhone
build back, how to restore the database, and how long each takes. People's
data was lost or seen by the wrong person:
[`docs/legal/breach-plan.md`](docs/legal/breach-plan.md), which has a
72-hour limit. An intimate picture of someone has to come down:
[`docs/ops/take-down-an-image.md`](docs/ops/take-down-an-image.md), which has
a 48-hour one.

### Symptom: cost spike on Vertex AI

1. Firestore console → `config/flags` (create the doc if it is not there) →
   **boolean** field `geminiEnabled` = `false`. The text `"false"` leaves AI
   on. Within about 60 s `analyzeFood` and `analyzeFoodText` answer 503
   before they call Vertex.
2. Take one photo of a meal in the app: the scan says it is unavailable.
3. Find out why. A daily limit that cannot be read refuses the request
   (`functions/lib/aiScanQuota.js`), so a spike is many accounts or a bug:
   each account's reads today are in `scanUsage/{uid}`, field `ai`.

### Symptom: user reports lost Pro entitlement

1. Look up the user's uid in Firestore → `users/{uid}`.
2. Inspect `subscriptionTier`, `subscriptionUpdatedAt`,
   `stripeSubscriptionId` / `subscriptionSource`.
3. Cross-reference against the relevant webhook history:
   - Stripe → `stripeEvents/{event.id}` (PR D dedup records).
   - RevenueCat (App Store) → `revenueCatEvents/{event.id}`, and the
     customer's history in the RevenueCat dashboard.
4. If a stale `subscription.deleted` event downgraded an active
   user, manually flip `subscriptionTier: "pro"` on the user doc
   and write `subscriptionUpdatedAt: <now-as-unix-seconds>` so
   the next legitimate event isn't rejected as stale.
5. Open a support ticket with Stripe / RevenueCat if the event ordering
   itself looks wrong.

### Symptom: notification permission won't grant on iOS

1. Settings → Notifications → Tropos → check granted.
2. If granted but reminders don't fire: in-app diagnostics
   (Settings → Notifications) → "Send test" button (PR I).
3. If test fires but real reminders don't: check the relevant
   reminder hook's `schedule.at` payload via
   `getPendingNotifications()` from `src/lib/notifications.ts`.
4. Common cause: iOS Focus / DND filter applied to Tropos. Ask
   the user to whitelist.

### Symptom: App Check rejection rate spikes after enforcement flip

1. Firebase console → App Check → Recent requests → filter by
   "rejected".
2. Identify the version cohort (web v1.x.x / iOS build YYY).
3. If a single old build is the offender: don't roll enforcement
   back; let them upgrade.
4. If across multiple builds: rollback per
   `docs/app-check-rollout.md` Phase 4.

### Pause account deletions

1. Firestore console → `system/config` (create the doc if it is not
   there) → field `deletionExecutorEnabled` = `false`. A boolean or the
   string `"false"` both work (`functions/accountDeletion.js`,
   `readsAsDisabled`); anything else leaves deletions running.
2. Cloud Logging: the next deletion logs `deleteAccount.kill_switch_trip`
   and fails with `executor-disabled`. A `kill_switch_malformed` line means
   the value was not read as a pause.
3. To resume, delete the field or set it to `true`.

### Stop an old build being used

1. Firestore console → `config/client` → string field
   `minSupportedVersion`, e.g. `"1.3.0"`.
2. Every build below it shows an update screen (the App Store on the
   iPhone app, Reload on the web). Any error or a malformed value lets the
   app open (`src/lib/versionGate.ts`).

### Suspend an account

1. The moderation page
   (<https://lemmonchess333.github.io/Maiin/admin/moderation>; the preview
   has it, troposfit.com does not) → the report → **Restrict user**. They
   can still log and see their own things, but nothing they do reaches
   anyone else (posts, comments, follows, joins). **Lift** on the Restricted
   accounts list undoes it.
2. To suspend outright, as Terms §7 allows: Firebase console →
   Authentication → the user's row → Disable account. They cannot sign in
   again; a session already open lasts until its token expires, up to an
   hour.

### Roll back a release

[`docs/ops/undo-a-release.md`](docs/ops/undo-a-release.md) covers the server,
the rules, the website and the iPhone app. For Android, once it exists: Play
Console → release dashboard → halt the rollout and promote the previous
release again.

---

## Audit-driven follow-ups

`docs/audit-improvements.html` (PR A from the May 2026 audit cycle)
lists prioritised production-hardening work. PRs C through J of
that cycle have shipped at the time of writing; known deferred
items:

- Authenticated E2E coverage via seeded auth fixture (audit PR B
  follow-up).
- Functions-side test runner (audit P0 #1 / #2 / #3 emulator tests).
- App Check enforcement flip (see `docs/app-check-rollout.md`).
- Active-run draft recovery (audit P1 #8).
- Firestore rules tests + challenge write hardening (audit P1 #11).
- Repeating native notification schedules (audit P1 #10
  enhancement).
- Settings optimistic-revert wiring at every consumer (audit P1
  #7 follow-up — contract is in place, callsites untouched).
- Food AI text portion preservation (audit P1 #15).
- Operator diagnostics route (audit P2 #17).
- Design-system long-tail sweep (audit P2 #18).

Each is its own ticket. The audit doc is the source of truth for
priority / acceptance criteria.

---

## Branch + collaboration workflow

The repo uses a simple branch-per-task model. Two assistants
(Claude + Codex) plus a human owner contribute via PRs.

### Codespaces / fresh checkout

```bash
git checkout work
git remote add origin git@github.com:lemmonchess333/Maiin.git
git push -u origin work
```

### Day-to-day loop

```bash
git checkout -b claude/<task-shortname>   # or codex/, or your name
# ... make changes ...
git add .
git commit -m "your message"
git push -u origin claude/<task-shortname>
# open a PR from claude/<task-shortname> → main
```

### Resolving cross-branch conflicts

If two branches edit the same lines, Git raises a merge conflict
on the second one to merge. Convention: rebase the later branch
on `main` before merge, resolve in your editor, force-push with
`--force-with-lease`.

```bash
git checkout <your-branch>
git fetch origin
git rebase origin/main
git push --force-with-lease
```

---

## Project conventions

See `CLAUDE.md`. Key invariants enforced there:

- One Button / IconButton / Dialog / BottomSheet / Spinner /
  ErrorState / EmptyState primitive each — don't roll your own.
- `THEME` object in `src/lib/theme.ts` for chart colours.
- Numeric displays use `Archivo` (the numeral font) + `tabular-nums`.
- Reduced-motion guarded via `useReducedMotion` hook.
- Path alias: `@/` → `src/`.
- Base path: `/Maiin/` (for GitHub Pages).

---

## License

Private. All rights reserved.
