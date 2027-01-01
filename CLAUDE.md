# Tropos — Adaptive Fitness App

## Quick Reference

```bash
npm run dev          # Start local dev server (Vite)
npm run build        # TypeScript check + Vite production build
npm run lint         # ESLint (TS/TSX only, functions/ ignored)
npm run test         # Vitest unit tests
npm run test:watch   # Vitest watch mode
npm run test:e2e     # Playwright E2E tests
npm run test:e2e:ui  # Playwright E2E tests (interactive UI)
npm run test:e2e:auth # Signed-in E2E against the emulator, one test at a time (as CI)
npm run test:e2e:journeys # Journeys: one person through weeks of the app, against the emulator
npm run verify       # Everything CI's unit job blocks a merge on: run before pushing
npm run verify:app   # The verify skill: drive the features a change touches on the emulator rig
```

## What the code does not say

The stack, the folders, each page and each module are in the code, and
`docs/codebase-map.md` explains the ones with a history. Read its section
before you add, rename or remove a page or a route, change routing at
sign-in, or move a section of Home.

- **The iPhone app is the product.** GitHub Pages (`/Maiin/`) is the
  preview, and troposfit.com is a marketing site built from `src/website/`,
  not the app.
- **Two sources of payment, one provider:** RevenueCat, for the App Store
  and the web. The Stripe Checkout functions still deployed are dormant.
- **Maps:** the OpenFreeMap credit stays on every map; its licence asks.
- **Route on `profileLoad`, not on `profile === null`:** a profile that
  could not be read is not an account without one, and setup replaces the
  programme.
- **The iPhone's tab bar is UIKit's** (`TroposTabBarPlugin.swift`), drawn
  from `TabIcons.tsx`. Changing an icon means redrawing the phone's:
  `npx tsx --tsconfig tsconfig.app.json scripts/ios/tab-icons.ts`.
- **Wide screens (iPhone Duo):** read `docs/ios/iphone-duo.md` before you
  touch safe areas or the `split` variant.

## Data Model

- **Firestore collections:** `users/{uid}`, `users/{uid}/meals`, `users/{uid}/workouts`, `users/{uid}/runs`, `users/{uid}/programState`, `users/{uid}/hiddenPosts` (the posts a person hid from their feed, owner-only, App1 Q38), `users/{uid}/public/profile` (cross-user projection; incl. the opt-in `trainingForSpaceId` race identity), `activities` (public), `goalSpaces`, `challenges`, `challenges/{id}/participants`, `spaces/{id}/members`, `spaces/{id}/posts` (+ `posts/{id}/likes` and `posts/{id}/comments` — both SERVER-written via callables; clients read only), `friendsBoard/{uid}` (retired with the friends board, Trim1 call 3(a), 12 November 2026: nothing writes or reads it, the rules refuse it, and a week stored before then is deleted with its account and by `functions/scripts/purgeFriendsBoardDocs.js`)
- **Auth:** Firebase Auth (Email, Google, Apple Sign-In)
- **User profile:** Defined in `src/lib/auth.tsx` as `UserProfile` interface
- **Feed items:** Defined in `src/hooks/useSocialFeed.ts` as `FeedItem` / `ActivityData`

**Read `docs/data-model.md` before you change a collection, a field,
`firestore.rules`, a callable or a trigger, or build a screen that shows
other people's data.** It holds each data
contract: who may write the data (often the server alone), who may read
it, and what it must never show. Its contracts, in its order:

- **Sessions and rooms:** a circuit saved as a workout; the community
  goal; medals; badges; leagues; rooms shown small with "Filling up";
  plan groups; the live pulse; a Space's sessions and week; segments;
  lift boards; runs added from Apple Health; a goal-race run's race id;
  the answer about each swap; the marathon behind a race plan; a calf
  raise taken out; a pace kept under resting burn.
- **People:** blocks; reports filed once; health details on agreement;
  email verified after the plan; public text read first; photos checked and
  handed out; shared routes cut by today's privacy zones; one person's saves
  kept off the next person's account; verified email for public writes;
  shared posts a day, under the account's own name; comments taken down;
  a photo and name a moderator removes; restricted accounts; followers you
  accept; shared cards; follow counts.
- **Messages:** notification switches and the pushes that follow them;
  the push budget and reminders that stay on; one switch and time per
  reminder; the 14-day and cancellation emails; email updates and their
  consent.
- **Circles:** meet-ups, reminders and repeats, renaming, handing on.
- **Identity and analytics:** copied names and photos; analytics only
  after its line; the first run's events; the five launch numbers.

## Conventions

- **Components:** Default exports, PascalCase filenames
- **Hooks:** Named exports, `use` prefix, camelCase filenames
- **Lib functions:** Named exports, camelCase filenames
- **Tests:** Colocated in `__tests__/` directories, `*.test.ts` suffix
- **Styling:** Tailwind utility classes, `THEME` object from `src/lib/theme.ts` for chart colors
- **Icons:** our own for what the app is about (a run, a lift, rest, food, water, the macros: `src/components/icons/TroposIcons.tsx`), lucide-react (individual imports) for tools and arrows; DESIGN_GUIDE section 6 says which idea takes which. The tab bar has its own set (`TabIcons.tsx`, an outline and a filled form each); the brand mark is `ui/BrandMark.tsx`
- **Toasts:** sonner (`toast.success()`, `toast.error()`)
- **UI patterns:** Drawer (vaul), bottom sheets, pressable cards
- **Class names:** `clsx()` + `twMerge()` for conditional/merged Tailwind classes
- **Drag & drop:** @dnd-kit for sortable exercise lists
- **Firestore writes:** `addDocGuarded` / `setDocGuarded` /
  `updateDocGuarded` / `deleteDocGuarded` from `src/lib/firestoreWrite.ts`,
  never the raw SDK — `firestoreWriteGuard.test.ts` bans the raw calls.
- **Dates:** en-GB day-before-month ("22 Aug", "Saturday 23 August") via the
  `src/utils/formatters.ts` helpers. Locale-less `toLocaleDateString` follows
  the DEVICE (renders "Aug 22" on a US phone) and month-first date-fns
  patterns ("MMM d") are the same bug in disguise. The `tropos/date-treatment`
  lint rule refuses both, a short month or a weekday with a year asked of
  Intl at the site ("4 Sept", "Friday, 23 October"), a day-first pattern written outside
  `formatters.ts`, and a stored day key ("2026-10-17") printed as stored.
  Chart-axis "22/8" numerals are their own compact register and exempt.
- **Times:** 24-hour "HH:mm" ("07:10", "13:13") via `formatTimeOfDay` in
  `src/utils/formatters.ts`. A clock pattern written at the site (date-fns
  "h:mm a", even "HH:mm"), an Intl time (`toLocaleTimeString`, an `hour`
  option) and AM/PM in copy are refused by `tropos/time-treatment`.
  Durations and paces ("23:41", "5:18 /km") are not times of day.
- **Units:** spaced — "60 kg", "5.2 km", "400 m", "2,633 kcal", a pace
  "5:34 /km", a duration "3 min" or "1 h 5 min", and a signed figure
  "−0.27" with the true minus (`withSign`). A set is "72.5 kg × 8", load
  first and the sign spaced; a rate is "3 days a week", a heading "Runs per
  week". `tropos/unit-treatment` refuses unspaced kg/km (the `${x}kg`
  template form included), a pace glued to its unit, "3min", "1h 05m",
  "days/week" and a sign written for the positive case only. Two named exceptions: grams on the food surface stay unspaced
  ("128g" — MacroColumn's documented house style), and
  `ShareCardRenderer`'s compact forms ("12.3km") are a deliberate
  space-constrained variant on the rasterised card.
- **The three `tropos/` rules** live in `scripts/eslint/tropos-rules.js`.
  An exception is an `eslint-disable-next-line` at its site with the
  reason; `npm run lint` fails on one that no longer disables anything.

## Testing

### Unit Tests (Vitest)

- Config: `vitest.config.ts`, setup: `src/test/setup.ts`
- Colocated in `__tests__/` beside the code: `src/lib/`, `src/hooks/`, `src/utils/`,
  and each `src/features/*` module. Hook tests drive Firestore through the one
  fake (ADR-0009) — `vi.mock("firebase/firestore")` bare, then `seedFirestore`.
  Seed documents with the fields the app really writes: the fake leaves out
  a document that lacks a field the query is ordered by, as Firestore does.
  It used to return them, and the runs query ordered by `createdAt`, which no
  saved run has, read nothing in production from May to October 2026 with
  its tests green.
- Deliberately NOT counted here. Every file count this document used to carry
  had drifted by 3–7× (87 components → 319, 31 hooks → 75, 46 lib modules →
  198). A number nothing checks is a claim that rots; prefer describing the
  shape, or add a test that pins the number.
- Property tests (`*.property.test.ts`) state what must hold for every input
  and let fast-check look for a counterexample: the week's layout and
  counts, the trace's distance and splits, moving time, the macro split,
  unit round trips, the weight grids. Call `assertProperty` from
  `src/test/property.ts`, which fixes the seed so CI never reddens at
  random; explore with `FC_SEED=7 FC_RUNS=2000`. A new property is done
  when a bug planted in the code it covers makes it fail.
- Run: `npm run test` (single run) or `npm run test:watch` (watch mode)

**CI runs the same suite five ways.** `unit` runs the whole suite on
every pull request. Four variants run on main every night (04:41 UTC)
and on a manual run of CI, never on a pull request (#3815): time zones
(Kiritimati, Midway, Auckland), locales (de-DE, fr-FR), the clock 90
days on, and shuffled order (seeds 23 and 5). A variant your change
breaks goes red the next morning, and a red nightly run opens or updates
one `ready-for-agent` issue naming the commits since the last green one.
What each variant caught, and how to read a shuffled run that will not
fail twice: `docs/agents/ci-variants.md`.

So: do not spell a thousands separator in an assertion
(`src/test/localeGrouping.ts` builds it), do not pin a fixture to a date
literal that some window has to contain (derive it from the clock), and
expect `unit-future` to go red a quarter BEFORE something expires rather
than on the day. A suite that fakes timers must settle framer's frame
loop while the fake clock is still installed (`src/test/setup.ts` cannot
do it for you): restore the clock with `restoreRealTimers()` from
`src/test/fakeTimers.ts`, which does both. When your change touches
dates, times, locale or test order, run the matching variant locally
before you push: `TROPOS_CLOCK_OFFSET_DAYS=90 npm run test` for the
future run, `TROPOS_CLOCK_AT=2026-10-18 npm run test` to pin the day
something breaks, `TZ=Pacific/Auckland` and `LC_ALL=de_DE.UTF-8` for the
others.

### E2E Tests (Playwright)

- Config: `playwright.config.ts`
- Specs in `e2e/`: `*.spec.ts` run signed out on the `chromium` and `mobile` projects; `*.auth.spec.ts` and `*.capture.spec.ts` run on `auth-emulator` against the emulator rig
- Run: `npm run test:e2e` or `npm run test:e2e:ui` (interactive)
- Signed-in specs locally: `npm run test:e2e:auth`, which runs them one at a time as CI does; in parallel they share one seeded account and fail with nothing wrong in the app
- Journeys (`e2e/journeys/*.auth.spec.ts`, the `journeys` project, CI's nightly `journeys` job): one new account through weeks of the app, its day moved with the app open (`e2e/helpers/journey.ts`), the callables answered by their real handlers (`realCallables.ts`), and a trigger's step a journey needs run in its process (`serverSteps.ts`; the rig runs no Functions). Run them with `npm run test:e2e:journeys` against the emulators, in UTC. The names they find on screen live in `src/test/journeyScreens.ts`, pinned against the components by unit tests: rename a button there, not in a spec
- Capture specs, the emulator rig and screenshot diffs: `docs/agents/capture-rig.md`
- `e2e/screenshots/largeText.capture.spec.ts` opens the main screens, every Settings section, a workout, a run, the detail pages, the Weekly review, sign-in, setup, Save your plan, the trial offer and Pro at 393 and 320 px with 1.35× and 2× text, and fails on anything past the screen or wider than its box. CI runs it only in the nightly `capture-specs` job, so run it on the rig yourself when you change a screen's layout. When it fails, fix the layout (wrap, give way, px for controls and margins), not the list: its `ACCEPTED` entries each carry a reason

## CI/CD

**Merging to `main` is a production release.** It deploys the website, the
preview and, when they changed, the Firestore rules, Storage rules and
Cloud Functions, straight away. So a merge waits for the owner's go, and an
agent never deploys from its own shell: CI is the one path. TestFlight
(`deploy-ios.yml`) is separate and manual, and starts only on the owner's
go.

`unit` and `emulator-tests` are the checks a merge needs. What each
workflow does, and why, is in `docs/agents/ci-cd.md`.

Before changing anything under `functions/`, a deploy workflow, or account deletion, read `docs/agents/functions-deploy.md`: the deploy gotchas that cost a day to find (bundle-hash dedup, mandatory `maxInstances`, 1st-gen imports, bound secrets and their accessor grants) and the deletion executor's safety rails.

## Design for the user base, not the current state

Tropos is pre-launch with one user. That is a temporary condition. Every UX, engineering, and architecture decision must be made for the eventual user base (1000+ users), not for the convenience of the current single-user reality.

- **Cold-start states are recurring for the user base.** Every new user lives in the cold-start window. "It's only one transient window for one user" is a fallacious framing — across 1000 users, the cold-start state is one of the most-seen states in the app. Design it as carefully as the steady state.
- **Edge-case user segments are real.** 3-day strength programmes, light-trainers (2-3 days/week), lapsed-and-returning users, vacation gaps, illness gaps — each represents a real user segment, not a rare exception. A design that locks any of them out of a feature is a bug.
- **Never use "pre-launch" or "I'm the only user" as justification to defer or skip a design decision.** If a decision is hard, it's hard. Solve it now while the surface area is small, not later when migration cost rises.
- **"Ship simple, iterate from real data" is not "ship broken, hope users tolerate it".** Ship the simplest thing that works correctly for the user base, not the simplest thing for the developer. The simplest correct answer is almost always more work than the easiest answer — that work is the actual job.
- **Reject reasoning that appeals to single-user transience.** If a stress-test argument rests on "it's only me for now" or "it's just for a few days," that argument is invalid by construction.
- **The past is the one exception (Compat1, owner, 19 December 2026).** Until the first App Store release, the code keeps nothing for old accounts, data saved in an older shape or older app builds. A stored shape that changes is counted read-only in production, converted once if anything holds it, and its reader goes; a rule or callable stops serving an older TestFlight build; a one-off script is deleted once it has run. What is new is still designed for the user base, and the exception ends at launch. The Compat1 row in the plan file lists what stays.

## Build for the iOS app, not just the web

Tropos ships as a native Capacitor iOS app (Android is planned) — that is the primary distribution channel, not the GitHub Pages web build. Every feature, integration, and infrastructure decision must work on the native app where it's technically possible, not just in the browser. A capability that only functions on the web — when the real users are on iOS — is wasted work, not a shipped feature.

- **Parity runs BOTH ways — the web build is the active development & preview surface.** Tropos is currently built and previewed on the web app, so every feature must render and be exercisable on web _and_ be wired to work on native iOS. Don't ship web-only (invisible to the real iOS users); equally, don't ship native-only (invisible in the web preview loop the developer is actually using). When a capability can only fully execute on-device (a Capacitor plugin, a native SDK), still leave a **web-visible path** — a fallback, a stub, or the same UI with the native call no-op'd — so the feature can be seen and reviewed on web _before_ it's pushed to iOS. "It only shows up once it's on a device" is a broken preview loop.

- **Default to platform parity.** When wiring a third-party SDK, browser API, or build-time integration, check up front whether it works inside the native WKWebView / Capacitor shell. If the web SDK won't run natively (e.g. Firebase Analytics web SDK, reCAPTCHA, anything depending on browser-only APIs), find the native equivalent (a Capacitor plugin, the native Firebase SDK via `GoogleService-Info.plist` / `google-services.json`, etc.) **as part of the same task** — don't ship the web half and call it done.
- **If native parity is genuinely deferred, say so loudly and leave the seam.** It's acceptable to land the web path first when the native path needs a plugin/native-project change that can't be done in the current environment — but only if (a) the limitation is stated explicitly to the user at decision time, not discovered later, and (b) the code leaves a native injection point (the `appCheck.ts` web/native split + `setNativeAppCheckProvider` seam is the reference pattern). A silent web-only implementation that reads as "done" is the failure mode to avoid.
- **Don't spend effort on web-exclusive polish for an iOS-first product.** Weigh the value of any web-only work against the fact that the audience is on the native app. "It works on the web build" is not the bar; "it works where the users are" is.
- **The analytics layer is the reference example of this rule done right.** The provider in `analyticsProvider.ts` delivers on BOTH platforms behind one seam: web via the `firebase/analytics` SDK, native via the `@capacitor-firebase/analytics` plugin → native Firebase SDK. Each loads in its own dynamic-import chunk so neither platform ships the other's code. Native reads its config from `GoogleService-Info.plist`, which `deploy-ios.yml` writes from a secret into every build (`docs/ios-release.md`); the web env var (`VITE_FIREBASE_MEASUREMENT_ID`) drives web, the plist drives native.

## Plan-file lock discipline

Locked decisions live in `.claude/plans/programme-run-followups.md`. Each row is the source of truth for one decision; future agents read it during audits, grills, and implementation work. **A lock that isn't on main is invisible to the next agent.**

Two-orphan investigation on 2026-05-24 surfaced this rule. Hist5 (`1aaa7bb`) and PI5 (`36fcf6e`) were both fully-articulated ~15KB lock rows — written, committed, and orphaned on ad-hoc branches that never merged. Their implementations shipped against those orphaned specs through PRs #590, #591, #638-#647. From main's perspective, the design tree appeared undocumented, and an audit had to re-derive the "what was decided?" question by reading code comments and reverse-engineering the design from PR titles. Recovery PR #720 cherry-picked both rows back to main with `STATUS 2026-05-24 — orphaned lock recovered` markers.

- **Lock commits go on their own branch and get pushed and PR'd immediately.** Not "after the next coding session," not "once I've thought it over more" — immediately, even if the PR is a single-commit. The branch name should be `claude/lock-<id>` (e.g. `claude/lock-hist5`) so the intent is identifiable from the branch listing, and the PR should be small enough that review is one read-through.
- **Never piggyback a plan-file lock on a branch named for an unrelated purpose.** Hist5 was orphaned on `claude/pr-k-taper-cap-and-label` — a branch about a taper/cap/label feature. The plan-file commit got smuggled into an unrelated branch and lost when the branch closed without merging. If you start a coding branch and realise mid-session you also want to lock a decision, switch to a fresh `claude/lock-<id>` branch for the lock; don't slip it into the coding PR.
- **Before ending a session that wrote a lock, make sure it reaches main.** It must be pushed with an open PR. Once that PR merges, check the row itself: `git fetch origin main && git show origin/main:.claude/plans/programme-run-followups.md | grep -cE '^\| *<ID> *\|'` prints 1. Don't test the lock commit's ancestry: main squash-merges, so `git merge-base --is-ancestor <lock-sha> origin/main` fails for every merged lock.
- **Locks are append-only.** Once a row is in the plan file, don't rewrite the body in place — add a `STATUS YYYY-MM-DD` line at the row tail (the pattern Run7 / Soc5 / Home2 / Hist5 / PI5 use). Inline edits destroy the record of what was originally decided vs what got iterated later, and they make the row impossible to diff against historical context.
- **If you discover an orphaned lock (a row missing from main's plan file, not a commit missing from main's history), recover it before doing other work in the affected arc.** Auditing or grilling against the orphan-implied state is wasted effort — the lock that was actually written is the truth, and re-deciding from scratch produces drift even when you arrive at the same conclusion. Search with `git log --all --oneline -- .claude/plans/programme-run-followups.md | head -30` before assuming a decision was never made.

## Coding standards

`CODING_STANDARDS.md` holds what a change is held to at review: the recurring-mistake rules mined from the repo's rework history, and the house voice for every word the app shows. Read the section for the area you are changing before you change it; `code-review-matt` reviews against the whole file.

`REVIEW.md` is the diff-triggered checklist built from those rules and the repo's incidents: each item has a trigger readable from a diff, a check, and the pull requests behind it, and a reviewer runs only the items a change triggers (`node scripts/review-triggers.mjs --base <sha>`). Read it from the base, never from the change under review (`git show <base>:REVIEW.md`), so a change cannot edit the list that judges it; `docs/agents/review.md` records which other checks read from a pull request's own branch, and `.github/gate-files.txt` names the gate files `guards-from-base.yml` watches.

## Meal photos are device-local — a standing invariant, not a preference

Locked as Food9 (2026-08-18), reinstating F3d after Food8 reversed it
silently. **Tropos never stores a meal photo on a server.** The AI-scan
capture is written to the device via `src/lib/foodPhotoStore.ts`
(`food-photos/{uid}/{mealId}.jpg`, `Directory.LibraryNoCloud`) and NO
photo field is persisted to Firestore. No meal photo is kept on a
server either: the app neither writes nor reads one (`parseMealDoc`
drops a meal's `photoUrl`, so the diary draws only the device's photo),
`storage.rules` closes `food-photos/` to every client, and none of the
photos builds before Food9 uploaded there is left (owner, 2026-11-21:
delete them all). The purge's dry run on 21 November 2026, Actions run
44951557005, found no photo under `food-photos/` and no meal holding
`photoUrl` or `photoPath`, so the script was removed (Compat1).

- **"Device-local" is about RETENTION, not transmission.** The photo is
  still sent to Gemini to be analysed; there is no on-device model. Copy
  that implies the photo never leaves the phone is as false as the copy
  this replaced. Name Google as the processor and the device as the only
  store — `PrivacyPolicy.tsx` and `FoodCameraModal.tsx` both do.
- **Retention is 90 days because `Food.tsx`'s `FOOD_TAP_BACK_DAYS` is 90.**
  Not a product guess. The diary row is the only surface that renders a
  photo and the diary cannot navigate further back, so anything older is
  unreachable. Move one and you must move the other;
  `foodPhotoStore.test.ts` fails until you do.
- **Nothing goes to Gemini without permission.** A meal photo or a Pro
  account's typed meal is sent only once the person has said yes, held
  in `profile.aiAnalysisEnabled` (undefined = not asked, true = allowed,
  false = off; `src/lib/aiConsent.ts`). The first request asks
  (`AiConsentSheet`), the Settings switch shows on only for true, and
  `analyzeFood` / `analyzeFoodText` refuse an explicit false
  (`functions/lib/aiConsent.js`, pinned by `aiConsent.cross.test.ts`).
  App Review Guideline 5.1.2(i) requires the question.
- **Eviction acts on positive evidence only.** `useMeals` paginates, so
  "this meal is not in the loaded set" NEVER means "this meal is gone".
  Any eviction rule phrased that way deletes live photos for exactly the
  heavy users the feature exists for.
- Reversing this is a lock-level decision. Read the Food9 row first — an
  audit that re-derives it is wasted effort even when it lands in the
  same place, and the last reversal happened by accident precisely
  because nobody read F3d.

## Common Gotchas

- **Typecheck with `tsc -b`, never `tsc --noEmit -p tsconfig.json`.** The
  latter exits 0 on this repo no matter what: the root config is a solution
  file whose work lives in its project references, so `-p` on it checks
  nothing. `npm run build` and CI both use `tsc -b`. Measured against a real
  missing import in `UserProfile.tsx` — `-p` exit 0, `-b` exit 2 with
  `TS2304`. An agent that "verified types" with the `-p` form has verified
  nothing, and CI is the only thing that will say so. `tsc -b` also
  covers `scripts/` and `e2e/` through `tsconfig.scripts.json`: a seed script
  importing a deleted `src/` export is a build error, not a capture-run
  surprise. `tsc -b` itself peaks near 3 GB. Node's default heap is about
  2 GB when V8 sizes it from a small RAM figure, and the process then dies
  with "JavaScript heap out of memory" rather than a type error. `npm run
  typecheck`, `npm run build` and `scripts/check.sh` start tsc with a 4096 MB
  heap; a bare `tsc -b` on such a machine needs the same
  (`NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b`).
- **`npm run lint`'s LAST line is not its verdict.** eslint ends with
  "0 errors and N warnings potentially fixable with the `--fix` option" —
  a count of what `--fix` could repair, which is `0 errors` even when the
  run failed. The verdict is the `✖ N problems (E errors, W warnings)`
  line above it, and the exit code. Read one of those two. Misreading the
  fixable line shipped a `no-irregular-whitespace` error to CI (a
  zero-width space used to stop a glob closing a block comment) on a
  branch whose lint had just been "checked". Same shape as the `tsc -p`
  row above and as `echo $?` after a pipe: a number that looks like the
  answer to the question you asked.
- **Gate a push on the checks in the same command with `&&`, never `;`.**
  `vitest … | grep …; git push` pushes whatever the tests said: a pipe's
  status is its last stage's, and `;` ignores it anyway. It pushed 28
  failing Home tests on 2026-11-09.
- **Adding an import to a component breaks any suite that mocks that module
  wholesale.** `vi.mock("@/lib/auth", () => ({ useAuth: … }))` makes every
  OTHER export `undefined`, and the failure surfaces at the call site
  (`No "X" export is defined on the … mock`), not at import — so it is
  invisible to a partial local run. Either fix the mock, or make it partial
  with `importOriginal`. Prefer `importOriginal` when the newly-imported
  symbol is a pure helper whose real behaviour the suite asserts: stubbing it
  turns those assertions into claims about the stub. Run the FULL unit suite
  before pushing a change that adds a cross-module import — the touched
  subset will not show it.
- **Never resolve a promise with a Capacitor plugin.** A plugin is a Proxy
  that answers EVERY property with a native call, `then` included, so
  `return mod.Purchases` from an async function, or
  `.then((m) => m.Health)`, asks it for `then`, calls a native method that
  does not exist (`"Purchases.then()" is not implemented on ios`) and never
  settles. The first TestFlight builds hung on exactly this: RevenueCat was
  never set up, App Check never answered, and checkout sat on "Starting
  checkout…". Hand back a holder (`{ plugin }`) as `haptic.ts`,
  `systemChrome.ts` and `revenuecat.ts` do, and mock the plugin in tests
  with `src/test/capacitorPlugin.ts`, which answers `then` as the bridge
  does, so the old shape hangs the test instead of passing.
- `react-body-highlighter` exports `Muscle` type — cast `mapMuscles()` return to `Muscle[]`
- Recharts v3 Tooltip props: let TypeScript infer `labelFormatter`/`formatter` parameter types
- `useRef` in strict mode requires an explicit initial value argument
- `functions/` is plain JS (CommonJS) — excluded from ESLint TS config
- Firestore `d.data()` returns `DocumentData` — always assert types at boundaries
- Run tracking pages (`/run`, `/run-summary`) render full-screen without the Layout nav wrapper
- Which card Home's session stack shows, and what it says, is decided in `src/lib/todaySession.ts` from one day key; `StackedCTACards.tsx` only draws the answer, so change the rules there and test them without rendering Home
- `WaterWave.tsx` + `WaterBubbles.tsx` move on the compositor: each wave is drawn once, two tiles wide, and slid by `Element.animate`, and each bubble is an `Element.animate` of transform and opacity. Do not put back an animation-frame loop, a rewrite of a path's `d`, or a framer `y`: the old loop cost about a fifth of the main thread on an idle Home. The tests stub `Element.animate` (jsdom has none)

## gstack

gstack (`.claude/skills/gstack`, a git submodule) is checked out only in local sessions; when it is installed, use its `/browse` for web browsing. In cloud sessions, drive the pre-installed Chromium with Playwright, as the capture rig (`docs/agents/capture-rig.md`) does. Never use `mcp__claude-in-chrome__*` tools.

## Tropos Design System

Read `DESIGN_GUIDE.md` before UI work (living reference; historical DS1–DS11 owner calls and specs live in `docs/DESIGN_DECISIONS.md`, illustration/photography rules in `docs/ART_DIRECTION.md`, and the live component gallery at `/dev/ui` in dev/test builds). It keeps one style across the app, and the style can move (owner, 5 December 2026): §8's accessibility floors, both themes and the whole user base are fixed, and everything else is the house style as it stands, which a change moves by rewriting the rule there, and its test, in the same change, never by a one-off on one screen. Since DS4 (2026-11-07) its rules are measured from the apps people come back to (`docs/design-rules-2026-11/`): one hero per screen holding its largest text, colour on the person's data within a budget, our own art as the pictures, full-screen rewards for firsts, bests, streaks and finished plans, and a full day 1. CODING_STANDARDS' house voice carries the measured words rules. DS5 (2026-11-10) adds eleven rules for what a flow does, counted from 168 screens of 51 apps (`rules-engagement.md`). DS6 (2026-11-10) defines surface elevation: dark cards, tiles, chips and pills take a lit edge through the shadow tokens, glass is allowed on what floats over scrolling content (tab bar, sheets, toasts) and never on a card of the person's data, a hero stands on the flat page with no light behind it, and neon stays out. DS8 (2026-11-11) covers signed-out screens (`src/assets/welcome/`). Wid2 (2026-11-12) covers Live Activities and widgets (`src/lib/liveActivityArt.ts`). A visual change starts as a mockup with before-and-after captures; a pass that only removes things has not done the job. Screenshot capture and the emulator rig are in `docs/agents/capture-rig.md`.

## Reference apps

When grilling a decision (`/grill-me`, `/grill-with-docs`), or when asked
what competitors do, read `docs/agents/reference-apps.md`: which apps to
look at for each area, and how to weigh what they do.

## Pre-launch QA backlog

Manual checks deferred from shipped work — device checks, deploy
verification, operator console steps — live in
`docs/qa/pre-launch-backlog.md`. Read its rows for an area before you
ship, deploy or verify there; tick a row when a run proves it; and add a
row when you ship something only a device or a console can confirm.
`docs/qa/launch-list.md` is the launch gate: the checks that must pass
before the App Store submission, cut from the backlog on 29 November 2026.
The backlog is the after-launch list; a new check that meets the launch
list's bar goes on both.

## Agent skills

### Issue tracker

GitHub Issues on `lemmonchess333/Maiin`. Local sessions use `gh`; cloud
sessions use `gh api` (REST only), or the GitHub MCP tools where the
session has them. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical vocabulary — `needs-triage` / `needs-info` /
`ready-for-agent` / `ready-for-human` / `wontfix`. Labels are
auto-created on first `/triage` use if absent on GitHub. See
`docs/agents/triage-labels.md`.

### Vendored skills

Most of `.claude/skills/` is copied from other repos. Where each skill came
from, its version and the local changes to carry into the next update are in
`docs/agents/vendored-skills.md`.

### Verification stamps

An agent's `git commit` says how it was verified: a `Verified:` line
(`unit, types`, `verify(home)`, or `none (<reason>)`), and a `Verify-gate:`
line a commit hook writes from what the session ran since its last edit.
A person's commit, `--no-verify` and a push through the GitHub tools are
unstamped. The gate is in observe mode and blocks nothing.
`docs/agents/verification-stamps.md`.

### Finishing a turn in the cloud

A cloud session that has changed code runs `scripts/check.sh` as it stops
(types, lint and the nearest tests, about 90 seconds) and is sent back if
it fails. Passing it is not a reason to push: `npm run verify` is. What
else holds a session nobody is watching, and the prompt to hand one a big
task, are in `docs/agents/long-sessions.md`.

### Reusable prompts

When the owner says a screen feels off, use the `screen-critique` skill: it
scores the screen against §14m (`npm run score:screens` on the emulator
rig), sets it beside the reference apps, finds the cause in the code and
ends in fixes for the owner to call. Together's Soc16 critique is its model.

Before committing a change the app shows, use `/verify` (the `verify` skill,
`npm run verify:app`): it boots the emulator rig, drives the features the
change touches from `scripts/verify/featureMap.ts`, and returns a report
with a screenshot per step. Incomplete is not a pass.

Prompts for whole passes, and what their last runs found, are in
`docs/agents/session-prompts.md`.

### Domain docs

Single-context. `GLOSSARY.md` at repo root holds the domain terms (its
"Domain glossary" section) and the reference-app research; ADRs are in
`docs/adr/`. See `docs/agents/domain.md`. It was `CONTEXT.md` until
2026-10-04, and plan-file rows and ADRs from before then still call it that.
Don't create a `GLOSSARY-MAP.md`: this repo has one context.

`docs/state-machines.md` lists every flow with more than two states: which
have them written down as a type or a graph, and which are flags and refs,
with a combination each can hold that it should not. Read it before changing
one of those flows, and add a row with a new one;
`stateMachinesDoc.test.ts` keeps its file and type names true.

Before any lift or run programming change, read the handoff for it, from
`docs/training-programming-claude-handoff.md`.

Read the relevant ADR before re-deciding something it already settled —
an audit that re-derives a locked decision is wasted effort even when it
lands in the same place (the plan-file lock rule, applied to ADRs):

| ADR  | Decision                                                                           |
| ---- | ---------------------------------------------------------------------------------- |
| 0001 | Domain depth lives in `src/lib` helpers — file size is NOT a depth signal          |
| 0002 | Dual scheduling ontology: runs are date-pinned, lifts are split-ordered            |
| 0003 | UI primitives contract (`Button` / `IconButton` / `Toggle`)                        |
| 0004 | Surface coordinator                                                                |
| 0005 | Profile-sanitizer drift is an observability seam, not a consolidation              |
| 0006 | Adopt RevenueCat for IAP                                                           |
| 0007 | HealthKit reconciliation                                                           |
| 0008 | Mirror parity must pin the RUNNING copy — reachability over prose                  |
| 0009 | One Firestore test fake; injecting the `db` handle buys nothing                    |
| 0010 | Volume currency — 1:1 is correct; the flip waits on landmark-aware builders        |
| 0011 | Programme command boundary stops at the week engine — 8 sites stay document writes |
| 0012 | Deleting a logged session reverses accumulators, not history                       |
| 0013 | Weekly bands judge a plan and do not shape it; time sizes a day (Lift21)           |

## Dynamic workflows & `ultracode` (when to escalate)

A workflow runs many subagents from a script; the user opts in with the word `workflow` or `/effort ultracode`. Suggest one for a Tropos task when:

- the change touches the correctness-critical engines: `performanceEngine`, `runScheduler` (race-prep, taper and recovery), `adaptiveTDEE`, `plateauDetection` or `phaseNutrition`;
- it is a cross-cutting sweep: a codebase-wide audit, a many-file migration, a security pass over the Firestore rules or callables, or a perf audit;
- it is a hard plan worth drafting from several angles, the `/grill-me` kind;
- it touches `functions/`: plan against `docs/agents/functions-deploy.md` first and verify the deployed source after.

Routine single-file edits, copy tweaks and product decisions stay conversational. Workflows resume only within the same session, and cloud containers are reclaimed when idle, so commit and push before a long run.

## graphify

`/graphify` can build a knowledge graph at `graphify-out/`. This repo has none unless `graphify-out/graph.json` exists, and building one is a deliberate act: `graphify update .` on a graph-less tree silently builds one, so run it only to refresh a graph that already exists. When a graph exists, its hook's "MANDATORY: run graphify first" nudge is a hint. Mirror-parity questions, `functions/` correctness and verification passes read the source files themselves.
