# Codebase map

What is where in Tropos, and why it is shaped that way. It was the middle
of `CLAUDE.md` until 21 December 2026, and every session loaded it whether
it needed it or not.

**Read the section for the area before you:** add, rename or remove a page
or a route, change how someone is routed at sign-in, move a section of
Home, or add a module, hook or Cloud Function whose neighbours you do not
know. For "where is X", search the code: this file is not checked against
it, and the code is right when they disagree. When you change what a row
here describes, change the row in the same pull request.

## Tech stack

- **Frontend:** React 19 + TypeScript 5.9 + Vite 8 (Rolldown)
- **Styling:** Tailwind CSS v4 (via @tailwindcss/vite plugin)
- **Routing:** React Router v7
- **Backend:** Firebase 12 (Auth, Firestore, Cloud Functions, Storage)
- **Charts:** Recharts 3
- **Maps:** MapLibre GL 6, with OpenFreeMap's tiles (`src/lib/basemap.ts`; the credit must stay on every map)
- **Animation:** Framer Motion 12
- **PWA:** a hand-written service worker, `public/sw.js`, registered by `src/lib/register-sw.ts` (Pages and the iPhone app; troposfit.com serves `scripts/website/retired-sw.js` at its address, which clears the caches and unregisters)
- **Native:** Capacitor (iOS; Android is planned, with no `android/` yet)
- **Payments:** RevenueCat for both: native IAP (`@revenuecat/purchases-capacitor`, ADR-0006) and the website's checkout, RevenueCat Billing on Tropos's own Stripe account through a hosted Web Purchase Link (App1, 13 Nov 2026; `docs/iap/revenuecat-setup.md` Part W). Since App1 Q52 troposfit.com serves no app to start that checkout from, so the website sells nothing until the owner chooses how (the backlog's Part W rows). The older Stripe Checkout functions are dormant until that has worked, then retired — the client loads no Stripe SDK
- **Drag & Drop:** @dnd-kit (sortable exercise lists)
- **Barcode:** @zxing/browser (food barcode scanning)
- **Utilities:** clsx + tailwind-merge, date-fns 4, html-to-image, canvas-confetti
- **Testing:** Vitest 4 + React Testing Library + jsdom (unit), Playwright (E2E)

## Architecture notes

- **All pages are lazy-loaded** via `lazyRetry()` wrapper in App.tsx (handles stale cache)
- **Pinned chunks** in vite.config.ts (Rolldown `codeSplitting` groups): firebase-auth, firebase-db, firebase-messaging, firebase-analytics, firebase-installations, charts, vendor, maplibre, motion, date-fns, barcode, body-highlighter. `check-dist-size` also holds which chunks `index.html` preloads, and no lazy one may join them
- **Path alias:** `@/` maps to `src/`
- **Base path:** `/Maiin/` (for GitHub Pages deployment)
- **Offline support:** `src/lib/offlineQueue.ts` queues writes when offline
- **Error boundaries:** `RouteErrorBoundary` (page-level) and `SectionErrorBoundary` (card-level)
- **Tab preloading:** `BottomNavigation` calls `preloadTab()` (`src/lib/preloadTab.ts`) to load a tab's page as the person reaches for it
- **Focus follows what opens** (`src/lib/focusPlace.ts`), as VoiceOver and a keyboard do. A page gives it to its h1, and one gone back to gives it to the row it was left by (`RouteFocus`, beside the routes in App.tsx); `useScreenFocus` does the same where one screen replaces another at the same address. `BottomSheet` and `useFocusTrap` (dialogs, full-screen panels) take it as they open and give it back as they close. A new page needs one h1, a new route outside Layout `id="main-content"` for the skip link (`fullScreenSafeArea.test.ts`), and a page that is only an error or an empty state `pageTitle`. Held on the real app by `e2e/focusFollows.auth.spec.ts`
- **The tab bar on iPhone is UIKit's** (`NativeTabBar` → `ios/App/App/TroposTabBarPlugin.swift`, DESIGN_DECISIONS §14z): the page decides, the phone draws. The web, Android and every capture keep `BottomNavigation`. Change a tab icon in `TabIcons.tsx`, then redraw the phone's with `npx tsx --tsconfig tsconfig.app.json scripts/ios/tab-icons.ts`
- **Train's one engine:** `/program` is a layout route (`ProgramEngineRoute`) holding one `useProgram()` for Train and a session's own page (`/program/lift/:day`, `/program/run/:date`, TrainWk1 call 2), read through `useProgramEngine`. `Layout` keys the three alike (`layoutKey`, `src/lib/sessionPages.ts`), so the engine stays mounted between them and a change made on a session's page is the one Train shows
- **Auth routing:** Four route sets — unauthenticated (Login, and setup at `/setup`: A6 puts sign-up at the end of setup, so a signed-out person answers its questions with the answers kept on the phone, and Save your plan makes the account), onboarding incomplete (Onboarding; a sign-in from Save your plan takes the phone's answers and builds the plan at once, `src/lib/setupSave.ts`; any other account and a sign-out delete them, and answers picked up cold ask for the health agreement again, as does setup left open two days after I agree or two hours in the background), set up without the health-details agreement (`HealthConsentRoutes`: the agreement, Account for Delete account, and the legal and support pages; Priv1 call 1), authenticated (full app). Route on `profileLoad` (`auth.tsx`), not on `profile === null`: an account with no profile yet is `missing` and goes to Onboarding, while one whose profile could not be read is `failed` and gets `ProfileUnavailable` (it reads again by itself for a few seconds as if still loading, then says so with Try again and Sign out), because finishing setup replaces the programme. An account that already has a plan is never set up again: a sign-in from Save your plan that reaches one keeps its plan, drops the answers and says so on Home, setup reads the account from the server before it writes, and `completeOnboarding` refuses an account with a plan (`already-exists`), which the app takes as keeping it. The agreement's routes read the account once more before asking, so a copy on the device from before the person agreed elsewhere never flashes the question
- **An iPhone in Lockdown Mode** gives the app's web view no IndexedDB, WebGL, WebAssembly, Web Audio, Web Locks or fast JavaScript (owner's phone, 30 December 2026). So the session is kept in localStorage when IndexedDB is missing (`firebaseApp.ts`), Firestore holds its copy in memory for that launch (meals, workouts and runs saved offline wait in `offlineQueue.ts`'s localStorage), and every map is made by `createMap.ts`, which says when there is none. Nothing the app needs to open, sign in, record or save may rest on one of those alone
- **App version:** Defined via `__APP_VERSION__`, read from `package.json` at build time
- **Wide screens (iPhone Duo):** `--safe-left` and `--safe-right` keep the shell, the tab bar, every full-screen layer, every route outside Layout and a phone-width sheet clear of the Duo's side status-bar column (0 on a portrait iPhone; `fullScreenSafeArea.test.ts`). The `split` variant in `src/index.css` (a touch screen 800 px wide, the inner display open) lays a page in `ui/TwoPanes` out in two panes, whose `data-two-panes` marker widens Layout's column; Home is the first. Phones are unchanged. Read `docs/ios/iphone-duo.md` and `docs/DESIGN_DECISIONS.md` §14aa first

## Project Structure

```
src/
├── components/         # Shared UI components
│   ├── analytics/      # Performance charts & stats
│   ├── home/           # Home screen cards & widgets
│   ├── nutrition/      # Nutrition UI (HealthScore, Water, Barcode, Serving)
│   ├── program/        # Workout program builder (ExercisePicker, CustomDayBuilder)
│   ├── progress/       # Progress tracking charts (TrendWeight, Energy, CalorieBalance)
│   ├── run/            # Running feature components
│   ├── settings/       # Settings sections
│   └── social/         # Social feed, activity cards
├── features/           # Feature modules (see "Feature Modules" below)
│   ├── challenges/     # Challenge system
│   ├── circuit/        # Circuit mode: moves, built-in circuits, the ladder (Circ1)
│   ├── goalSpace/      # Goal Spaces / Circles
│   ├── league/         # Weekly leagues: Together's row, the page, the reveal (Soc15 call 3)
│   ├── program/        # Workout program engine (engine, templates, scheduler)
│   ├── run/            # Run-surface feature modules
│   ├── spaces/         # Space definitions (incl. race spaces)
│   └── streaks/        # Streaks & badges
├── hooks/              # Custom React hooks
│   └── __tests__/      # Unit tests for hooks/
├── lib/                # Pure business logic & utilities
│   └── __tests__/      # Unit tests for lib/
├── pages/              # Route-level page components
├── styles/             # CSS tokens, component styles, animations
├── utils/              # Helpers (calorie balance, formatters, weight trend)
│   └── __tests__/      # Unit tests for utils/
├── website/            # troposfit.com: the marketing site, a post's and a card's page, legal (App1 Q52, docs/website/)
└── App.tsx             # Router + error boundary + lazy loading
functions/              # Firebase Cloud Functions (plain JS, CommonJS)
e2e/                    # Playwright specs; screenshot capture specs in e2e/screenshots/
```

## Pages (src/pages/)

Every `path=` in `src/App.tsx` is named here (`/dev/*` as one family),
and every file named here exists. Nothing checks this since #3815 removed
its test: add the row with the route, and remove it with the page.

| Page                                   | Route                              | Description                                                                                 |
| -------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------- |
| `Home.tsx`                             | `/`                                | Main dashboard — WeekStrip, hero cards, energy, insights                                    |
| `Food.tsx`                             | `/food`                            | Food/meal logging with camera, NL parsing, barcode                                          |
| `History.tsx`                          | `/history`                         | Progress: opens on one story, with Lifting / Running / Body / Food (`?view=`)               |
| `TrainingHistory.tsx`                  | `/history/sessions`                | Saved lifts and runs, with period, sport and name filters                                   |
| `YourRoutes.tsx`                       | `/history/routes`                  | Every run's route as a shape, newest first (G-3)                                            |
| `ExerciseHistory.tsx`                  | `/history/exercise/:name`          | Progress, Form, and on a barbell lift a Leaderboard of who you follow                       |
| `Program.tsx`                          | `/program`                         | Train; it and the session pages share one engine (`ProgramEngineRoute`)                     |
| `TrainingPlan.tsx`                     | `/program/plan`                    | Combined training week, rotation-based next lift and reviewed one-off run moves             |
| `LiftSession.tsx`                      | `/program/lift/:day`               | A lift's own page: the Lift tab's session alone (TrainWk1 call 2)                           |
| `RunSession.tsx`                       | `/program/run/:date`               | A run's own page: what the day sheet held for it, from the run card's ⋯                     |
| `Routine.tsx`                          | `/routine/:routineId`              | Saved-routine workout runner (reuses `WorkoutSession`)                                      |
| `EmptyWorkout.tsx`                     | `/empty-workout`                   | A lift with no plan day, built with Add exercise (Mob1); saves, moves no plan               |
| `WorkoutDetail.tsx`                    | `/workout/:workoutId`              | Saved lift session detail; the delete action lives here (ADR-0012)                          |
| `Run.tsx`                              | `/run`                             | Active GPS run tracking (full-screen, no nav); Finding GPS is on its map (§14bc)            |
| `Circuit.tsx`                          | `/circuit`                         | Circuit mode (Circ1): pick a built-in circuit, run it on the clock, save it                 |
| `RunSummary.tsx`                       | `/run-summary`                     | Post-run stats and map; a run just done opens on its flight (`FinishFlight`)                |
| `RunDetail.tsx`                        | `/run/:runId`                      | Historical run detail view                                                                  |
| `WeeklyReview.tsx`                     | `/review`                          | Last week’s recap, ending where the week ahead is agreed (App1 Q36)                         |
| `Social.tsx`                           | `/social`                          | Social feed, Circles/Spaces, leaderboards                                                   |
| `Space.tsx`                            | `/space/:spaceId`                  | Community Space — hero, join/leave, post list + composer                                    |
| `SpacePost.tsx`                        | `/space/:spaceId/post/:postId`     | One Space post with its props and comments (the tray's Space post rows)                     |
| `UserProfile.tsx`                      | `/user/:uid`                       | A person's profile: twelve weeks of shared training, badges and medals (yours: all), posts  |
| `FollowList.tsx`                       | `/followers`, `/following`         | Your own followers and following, from your profile's counts; Remove follower               |
| `League.tsx`                           | `/league`                          | The weekly league: what a league is and Join, then your group's standings, zones, countdown |
| `Segment.tsx`                          | `/segment/:segmentId`              | A segment: its line, your best and your efforts, the board of who you follow                |
| `ActivityPost.tsx`                     | `/activity/:activityId`            | One shared session with its props and comments (the tray's props/comment rows)              |
| `Upgrade.tsx`                          | `/upgrade`                         | The Pro offer, led by the job that suits the person, then the plans                         |
| `TrialOffer.tsx`                       | `/trial-offer`                     | The trial offer that ends setup, then Home; skipped once a trial was had (A6)               |
| `SettingsIndex.tsx`                    | `/settings`                        | Settings section list — iOS nested-page IA                                                  |
| `settings/SettingsProfile.tsx`         | `/settings/profile`                | Profile — photo, name, body metrics in the chosen units                                     |
| `settings/SettingsAccount.tsx`         | `/settings/account`                | Account — plan, sign-in, exports, deleted meals, sign-out, account deletion                 |
| `settings/SettingsLiftPlan.tsx`        | `/settings/lift-plan`              | Lift-plan editor, or Add lifting; Stop lifting and the reset at its foot                    |
| `settings/SettingsRunPlan.tsx`         | `/settings/run-plan`               | Run-plan editor or Add running (Train's Run tab deep-links here)                            |
| `settings/SettingsNutrition.tsx`       | `/settings/nutrition`              | Nutrition section — targets, adaptive TDEE, the way into Your pantry                        |
| `settings/SettingsPantry.tsx`          | `/settings/pantry`                 | Your pantry — edit or remove the saved foods Food offers again (F2d)                        |
| `settings/SettingsRecentlyDeleted.tsx` | `/settings/recently-deleted-meals` | Deleted meals, restorable until removed for good 30 days on (F5c, `mealPurge`)              |
| `settings/SettingsHealth.tsx`          | `/settings/health`                 | What Tropos reads from Health, and writes there; what is waiting (ADR-0007, §14ba)          |
| `settings/SettingsWidgets.tsx`         | `/settings/widgets`                | Widgets — the three drawn from Home's last figures, and how to add one                      |
| `settings/SettingsShoes.tsx`           | `/settings/shoes`                  | Running shoes                                                                               |
| `settings/SettingsNotifications.tsx`   | `/settings/notifications`          | One switch and time per reminder, badges, and a switch per activity (S3)                    |
| `settings/SettingsPrivacy.tsx`         | `/settings/privacy`                | Privacy — visibility, blocked users, hidden posts, privacy zones placed on a map (§14bc)    |
| `settings/SettingsHiddenPosts.tsx`     | `/settings/hidden-posts`           | Hidden posts — the posts hidden from your feed, each with Unhide (App1 Q38)                 |
| `settings/SettingsCoachVoice.tsx`      | `/settings/coach-voice`            | Who the coach is, and whether they speak on runs and in workouts                            |
| `settings/SettingsUnitsAppearance.tsx` | `/settings/units-appearance`       | Units and theme                                                                             |
| `settings/SettingsSupportLegal.tsx`    | `/settings/support-legal`          | Support, legal links, app version, and the moderation queue for who may moderate            |
| `settings/SettingsCredits.tsx`         | `/settings/credits`                | Credits: maps, elevation, food, weather, and the open-source licences the build writes      |
| `AdminModeration.tsx`                  | `/admin/moderation`                | Moderation, for the owner and the moderators the owner adds; its callables check again      |
| `Diagnostics.tsx`                      | `/diagnostics`                     | Operator diagnostics (push, SW update, App Check state) — hidden, unlinked                  |
| `dev/*.tsx`                            | `/dev/*`                           | Developer labs (brand bake-off, form-motion lab) — not product surfaces                     |
| `Onboarding.tsx`                       | `/setup`, `*` (fallback)           | Setup: signed out at `/setup`, ending on Save your plan (A6); signed in, `*`                |
| `Login.tsx`                            | `*` (fallback)                     | Welcome whenever signed out (Get started opens setup), then Sign in                         |
| `PrivacyPolicy.tsx`                    | `/privacy`                         | Legal — reachable signed-out                                                                |
| `TermsOfService.tsx`                   | `/terms`                           | Legal — reachable signed-out                                                                |
| `Support.tsx`                          | `/support`                         | Public support page (App Store Support URL) — reachable signed-out                          |
| `PublicPost.tsx`                       | `/activity/:activityId`            | Signed out, a public post's card, a run's map with its ends cut off (App1 Q51)              |

`ExerciseHistory.tsx` has a second address, `/program/exercise/:name`,
for an exercise opened from Train: under Train's engine route, so Train's
tab stays lit and Back finds the plan on screen (owner's recording, 29
November 2026).

The Settings list has ten rows: Lift plan, Run plan, Nutrition, Shoes;
Notifications, Units & appearance, Social & privacy, Apple Health; Account,
Support & legal.

## Key Business Logic (src/lib/)

| File                    | Purpose                                                        |
| ----------------------- | -------------------------------------------------------------- |
| `performanceEngine.ts`  | Load bands, week keys; a mirror of the server index, for tests |
| `tdee.ts`               | Base TDEE calculation                                          |
| `phaseNutrition.ts`     | Day-type specific macro adjustments (lift/run/rest)            |
| `savedRuns.ts`          | The one saved-run reader: query, parse, Lift3 day, queued runs |
| `savedWorkouts.ts`      | The one saved-workout reader: query, parse, day, queued ones   |
| `gps.ts`                | Haversine, pace, splits, elevation, Kalman filter, GPX export  |
| `paceTrends.ts`         | Running pace trend detection (PR/improving/consistent)         |
| `guidedRun.ts`          | A run step's kinds and colours, and a stored guided workout    |
| `weather.ts`            | Weather API integration for runs                               |
| `privacyZones.ts`       | GPS privacy zone detection for runs                            |
| `prTracking.ts`         | Personal record tracking system                                |
| `liftRecordsStore.ts`   | Best-lift map: load or rebuild, checked commit, invalidation   |
| `liftLoad.ts`           | Lifting loads in the lifter's unit: stored kg, shown kg or lb  |
| `scheduleUtils.ts`      | Weekly schedule generation (lift/run/rest)                     |
| `exercises.ts`          | Exercise database                                              |
| `workoutTemplates.ts`   | Workout template library                                       |
| `nlFoodParser.ts`       | Natural language food parsing                                  |
| `everydayFoods.ts`      | UK foods, piece weights and packs, with where values come from |
| `typedMealCheck.ts`     | A typed meal: when to ask before it saves, and what to ask     |
| `offSearch.ts`          | Open Food Facts search: asked for, spaced out, both platforms  |
| `socialApi.ts`          | Firestore social operations (feed, kudos, follow)              |
| `fillingUp.ts`          | Social at small numbers: a small room says it is filling up    |
| `shareCardGenerator.ts` | Share card image generation (html-to-image)                    |
| `analytics.ts`          | Analytics computation                                          |
| `historyFigures.ts`     | Analytics range figures: window, range before, join-day clamp  |
| `trainingWeek.ts`       | The week done and planned, which every week count reads        |
| `layOutWeek.ts`         | The week laid out, lifts that slide: Home's card, strip, peek  |
| `firstWeekPicture.ts`   | Progress on day one: this week's sessions, or next week's      |
| `progressStory.ts`      | The one true sentence Progress opens with, and its evidence    |
| `progressStoryWords.ts` | That story's words, in the person's units                      |
| `foodDay.ts`            | A food day: 800 kcal or more, the one rule every count reads   |
| `trainingKind.ts`       | Lifts, runs or both, read from the plan, not setup's answer    |
| `sportChange.ts`        | A sport added or removed: the plan's input and profile fields  |
| `todaySession.ts`       | Home's session card: which card a day gets, tomorrow's name    |
| `liftCompletion.ts`     | Finishing a lift: the saved workout, the save and its receipt  |
| `circuitCompletion.ts`  | Finishing a circuit: its workout, saved as a lift is (Circ1)   |
| `liftPost.ts`           | A lift's feed post, built from what was done, and its reader   |
| `circuitPost.ts`        | A circuit's feed post: rounds, interval, moves; and its reader |
| `postMoments.ts`        | A post's moments (Soc15): the pure rules and the stored shape  |
| `runCompletion.ts`      | Finishing a run: the saved run, the save resumed by id, a post |
| `healthRunImport.ts`    | Runs from Apple Health: which to add, saved as the person's    |
| `healthRunFlow.ts`      | Runs from Apple Health: the offer, the question, Home's line   |
| `subscription.ts`       | Pro subscription handling                                      |
| `setupSave.ts`          | Save your plan's mark: answers taken, or an existing plan kept |
| `trialOffer.ts`         | The trial offer that ends setup: who meets it, its words       |
| `flowVariant.ts`        | Which version of a first-run flow shows: the A/B test seam     |
| `healthConsent.ts`      | The health-details agreement: its words, version and reading   |
| `proReport.ts`          | What Pro did: the review's month card, the yearly recap        |
| `firebase.ts`           | Firebase app initialization & Firestore/Auth/Storage exports   |
| `auth.tsx`              | AuthProvider, useAuth hook, UserProfile interface              |
| `api.ts`                | API client helpers                                             |
| `haptic.ts`             | Haptic feedback utility (Capacitor)                            |
| `offlineQueue.ts`       | Queues Firestore writes when offline, flushes on reconnect     |
| `errorReporting.ts`     | Error reporting utilities                                      |
| `logger.ts`             | Structured logging                                             |
| `notifications.ts`      | Local reminders (meal, workout, streak), scheduled on device   |
| `pushNotifications.ts`  | Push: the device's token, web or native, and its binding       |
| `reminderChoices.ts`    | A reminder's one switch and time, and whether phone or push    |
| `types.ts`              | Shared TypeScript type definitions                             |
| `performanceTypes.ts`   | Performance engine type definitions                            |
| `macroConstants.ts`     | Macro/nutrition constants                                      |
| `accountList.ts`        | A list a person adds to, kept in the account with a phone copy |
| `export.ts`             | The CSV exports and the Tropos backup                          |
| `backupFormat.ts`       | What a Tropos backup holds, for the export and the restore     |
| `importExisting.ts`     | What an import finds in the account already, to leave alone    |
| `importDates.ts`        | Which way round a file writes its dates, for its whole length  |
| `exerciseDemo.ts`       | Exercise demo/animation data                                   |
| `firestoreGuards.ts`    | Firestore data validation guards                               |
| `funComparisons.ts`     | Fun stat comparison generators                                 |
| `purchaseProvider.ts`   | In-app purchase provider (Capacitor)                           |
| `register-sw.ts`        | Service worker registration                                    |
| `timeAgo.ts`            | Relative time formatting                                       |
| `theme.ts`              | THEME object for chart colours & design tokens                 |
| `utils.ts`              | General utility functions                                      |

## Feature Modules (src/features/)

### goalSpace/ · spaces/ · run/

`goalSpace/` owns Goal Spaces (Circles) — membership,
invites, weekly focus, check-ins. `spaces/` owns the space definitions,
including the race spaces a `raceGoal.eventSpaceId` binds to. Searching
Spaces by name, city or tagline runs on the device over those definitions
(`spaceSearch.ts`), and Share hands a Space's link (`publicSpaceUrl`) to the
share sheet or copies it (`shareSpace.ts`, Run27 call 11). The Feed's
Spaces (`SpacesFeed.tsx`) draw a card for each Space the person is in, six
at most: its photo, who trained today, its week and its newest post. Under
them are the Spaces to join, then the posts those cards left over.
`useSpacesFeed.ts` holds what the tab reads, `splitSpacePosts.ts` which post
goes where, and `trainedToday.ts` the line about today.
`run/` holds run-surface feature modules. Partner streaks (`partnerStreak/`,
a 1:1 bond and a shared-day streak) went on 12 November 2026 (Trim1 call
3(b)): two people who train together use a Circle, which keeps no streak.
Nothing writes or reads `partnerBonds/{bondId}`, the rules refuse it, and a
bond stored before then is deleted with either member's account and by
`functions/scripts/purgePartnerBondDocs.js`.

### league/

Weekly leagues (Soc15 call 3): `LeagueRow.tsx` (the one quiet row last on
Together, the way into the page), `LeagueIntro.tsx` (the page's
first screen: the five badges, how points work, Join or what you are waiting
for), `LeagueResultGate.tsx` / `LeagueResultReveal.tsx` (the Monday result,
once per device, over the league page), `TierBadge.tsx` (the five drawn
tiers), `useLeague.ts` (the figure, the membership, the group's standings)
and `leagueRules.ts`, the client's copy of `functions/lib/leagueRules.js`
(pinned by `__tests__/leagueRules.cross.test.ts`). The page is
`src/pages/League.tsx`. Together had a big card and the finish screens a
league line until 24 December 2026; neither is drawn.

### challenges/

- `useChallenges.ts` — Challenge data hook
- `ChallengeList.tsx` / `ChallengeCard.tsx` — Challenge UI components
- `WeeklyChallengeCard.tsx` / `WeeklyChallengeCardSkeleton.tsx` — the week's challenge and its loading shape, drawn in the same boxes (`challengeBoxes.ts`); `WeekTop.tsx` holds the place of This week while memberships are read
- `__tests__/useChallenges.test.ts`

### streaks/

- `useStreaks.tsx` — Streak calculation & management; reads the earned badges, writes none
- `restDays.ts` — the plan's rest days, which keep the streak without a log (App1 Q32), and the days held for being ill or hurt, which it stands still over (D2); a person with no plan has neither
- `badges.ts` — The badge catalogue (names, tiers, art); `badgeProgress.ts` draws a ring from `badgeEarning.ts`, the client copy of the server's rules
- `BadgeGrid.tsx` / `BadgeEarnedModal.tsx` — Badge display & celebration UI
- `BadgeShelf.tsx` — a profile's badges, above its medals (`TrophyCase`): the newest few on anyone's, and on your own "See all" opens `BadgeGrid` in place (`?badges=all`, spelled by `src/lib/badgeShelfLink.ts`). It was a tab under Analytics until Trim1 call 3(c)
- `__tests__/badges.test.ts`

### program/

- `programEngine.ts` — Periodized workout program generation
- `programTypes.ts` — TypeScript interfaces for program state
- `useProgram.ts` — Program state management hook
- `variationBank.ts` — Exercise variation database
- `runScheduler.ts` — Goal-driven run scheduling engine (race prep, its recovery, the starter goal)
- `matchTemplate.ts` — Equipment and injury swaps on a plan (`injurySubstitutions.ts` lists what each injury option promises)

### circuit/

Circuit mode (Circ1): a way of lifting measured in work per minute, saved
as a workout with `format: "circuit"`, never a third sport (ADR-0002's two
kinds stand). Pure logic, no Firestore: `circuitTypes.ts` (the vocabulary),
`circuitMoves.ts` (the move pool: released art ∩ kit tier ∩ injuries, each
high or low impact), `builtInCircuits.ts` (six per kit tier: 10, 20 and 30
minutes, standard 40/20 and low impact 30/30, named from their own
seconds), `circuitSteps.ts` (the timer's steps as `useSessionPlayer`
segments, and what of them was really run), `circuitDose.ts` (the
Easy / Right / Hard ladder: more work, then harder moves, never a longer
circuit), `circuitRules.ts` (the 7-minute rule, the Compendium burn) and
`savedCircuit.ts` (the stored shape and its checked reader,
`workoutCircuit`). A circuit's moves live in `workout.circuit.moves` and
its `exercises` stay empty (Circ1 (B)). v1 runs timed intervals only.

## Custom Hooks (src/hooks/)

**Data & State:**
`useFirestore`, `useMeals`, `useWorkouts`, `useWaterLog`, `useShoes`, `useFoodFavourites`

**Running & GPS:**
`useGPS`, `useRunTimer`, `useRunningStats`, `useSavedRuns` (runs on `useSavedSessions`, the one live engine for saved runs and workouts; `savedSessionsReaderGuard.test.ts` keeps their readers the only ones), `useSessionPlayer`, `usePrivacyZones`, `useAudioCues`, `useWakeLock`

**Social:**
`useSocialFeed`, `useDiscoverFeed`, `useNotifications` (the inbox, and the Social tab's dot: its unread, cleared when the inbox is opened), `useInboxDetails` (what each of its rows is about, read from the post), `useBlockedUsers`, `useFollowState` (one follow record shared by every Follow control), `useUserProfileData`, `usePulse` (today's sessions across Tropos, live)

**Performance & Analytics:**
`usePerformance`, `useFirstWeek` (Progress before the first session: Home's week, read once)

**Nutrition:**
`useFoodAnalysis`, `useMealReminders`

**UI & UX:**
`useGuideHint`, `useCountUp`, `useReducedMotion`, `useFocusTrap`, `useScreenFocus`, `useOnlineStatus`, `useRememberedHeight` (the height a block last had, for the placeholder that holds its place: DESIGN_GUIDE §10a)

**Payments:**
`useProCheckout`

## Cloud Functions (functions/)

Runtime: **Node 22** | Language: **Plain JS (CommonJS)**

The table below is a SELECTION, not the inventory — it names 10 of the
functions `functions/index.js` exports. The Pages table above claims
completeness; this one does not, so do not read a function's absence here
as evidence it does not exist. The authoritative list is
`grep -oE "^exports\.[A-Za-z0-9_]+" functions/index.js`.

| Function                        | Trigger                     | Purpose                                                                                            |
| ------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------- |
| `completeOnboarding`            | HTTPS callable              | Onboarding profile + program setup via Admin SDK (bypasses security rules)                         |
| `analyzeFood`                   | HTTPS request               | Vertex AI image-based food analysis                                                                |
| `analyzeFoodText`               | HTTPS request               | Vertex AI text-based food analysis (Pro feature)                                                   |
| `computePerformanceWeek`        | HTTPS callable              | Manual performance rollup                                                                          |
| `weeklyPerformanceRollup`       | Scheduled (Sun 23:15 UTC)   | Automated weekly rollup for active users (30-day window)                                           |
| `dailyPerformanceRefresh`       | Scheduled (daily 02:10 UTC) | Daily performance refresh for recently active users (14-day window)                                |
| `onWorkoutCreated`              | Firestore trigger           | Post-workout: updates lastActiveAt, syncs challenge progress, recomputes performance               |
| `onRunCreated`                  | Firestore trigger           | Post-run: updates lastActiveAt, syncs km challenges, recomputes performance                        |
| `sendPasswordResetLinkCallable` | HTTPS callable (unauthed)   | Forgot-password: Admin-minted set-password link emailed via Resend (works for OAuth-only accounts) |
| `sendVerificationEmailCallable` | HTTPS callable (authed)     | Email verification: Admin-minted verify link for the caller's own email, emailed via Resend        |

Helper: `syncChallengeProgress()` — auto-updates challenge participant progress (workout_count, total_volume, total_km)

## Component architecture

- **Pages:** src/pages/ — route-level, lazy-loaded
- **Home screen built from:** the header (the date as a kicker, with the
  plan's position or a first session beside it, then the streak chip and
  the avatar; "Today" is the h1 for screen readers only, DS4) →
  StackedCTACards, the hero (LiftCTACard / RunCTACard / RestDayCard /
  FirstMealCard drawn by SessionHero on a photograph of the day's kind of
  session, which runs up behind the header and the status bar: the facts,
  the session's name, one line against last time, one neutral Start; a
  day's second session is a compact card under it. `homePhotos.ts` picks
  the photograph and, in the light theme, its daylight partner,
  `usePhotoCover.ts` measures how far it runs, and the words are
  `homeHero.ts`'s; a workout under way takes the hero whole,
  `HeroInProgress.tsx`) → the week card: "This week" and its count
  (WeekSessions) over WeekStrip's seven segments, then WeekSummary
  (what the count is made of, and the days with food logged) beside
  WeeklyReviewEntry (a link while a review waits). On a day with something
  to say about the person the card opens with one line of it instead,
  HomeMomentRow, and the summary steps aside: a streak that missed
  yesterday, last week on a Monday until its review is opened, yesterday's
  first or best. `homeMoment.ts` picks it and words it, `useHomeMoment.ts`
  decides whether the card waits for it, and a first or a best is the
  finish screen's own note (`lastReward.ts`), never worked out on Home
  (§14be) → DayPeekCard (the
  tapped day) →
  StarterDoneCard (the starter goal reached: Done, and what comes next
  offered once: Build to 5K, Keep fit or a 5K) →
  FirstWeekCard (a new account's first seven days from setup; one or two
  rows, the first workout and the first run) → NewBadgeRow (a
  waiting badge, opened on tap; badges never open over Home by
  themselves) → HealthRunsRow (runs from Apple Health: the one offer to
  a plan with running, the question, then a line for runs added since;
  Run31) → YearRecapRow (the week before a yearly Pro renewal, the
  year and what Pro did, opened on tap; App1 Q56) → WidgetsRow (the
  widgets, offered once from the third session; last in the education
  lane) → VerifyEmailBanner (until the address is verified) →
  TodayEnergy → WaterCard → WeightTile →
  HomeProOffer (the page's one Pro offer, under everything else: owner,
  28 November 2026; the store trial's charge reminder, `TrialEndingStrip`,
  stays at the top, since it sells nothing). Home says the week once and
  carries no performance score (Trim1 call 1, 2026-11-11): the "This
  week" card that closed the page, with its Performance row, is gone,
  and the score is on Progress. Nor does it carry a steps count (App1
  Q31, 2026-11-13): steps feed the activity level offer under Food's
  day card (`stepActivity.ts`, phone only), and Home asks to connect
  Health only where they can change the target.
  Nothing checks this line against the page since #3815 removed its
  test, so re-read it against `src/pages/Home.tsx` when you add, rename
  or move a section of Home.
- **First week and first-use guide (FV1, owner 2026-10-04; App1,
  2026-11-13):** every account takes one first-week journey, XB1's v2
  (App1, whole-app grill Q27, ended the comparison group and removed the
  older journey). Setup's About you chapter opens on the agreement to
  store health details (Priv1 call 1), before any body question, so a
  lifter's setup is the sport (Strength first, Running first or Run +
  strength, asked first since DS12), goal, week (with a screen for the race or the ongoing
  plan where one is chosen), kit, the agreement, limitations,
  numbers (which open on the name, since 24 December 2026) and the review. Since A6 (owner, 22 November 2026) the welcome's Get
  started opens setup before any account, and setup ends on Save your plan
  (Apple, then Google, then email), then the plan, then the trial offer
  (`TrialOffer.tsx`, Biz1 call 3, Q72) for an account that can take a
  trial, then Home; the day-14 offer (Q87) stays for those who skip it.
  Home has no walk. Home leads with today's session, and the first-week card counts
  seven days from setup (`onboardingCompletedAt`) and has one or two
  rows, "Finish your first workout" when the plan has lifts and "Go for
  your first run" when the person runs (`firstWeek.ts`), each opening
  that session (`firstWeekAction.ts`). `completeOnboarding` still stamps
  `activationJourneyVersion: 2` on every new account, for the activation
  report, but the app reads no account's version, so one stamped 1 or none gets
  the same Home. `GuideHint` turns up once in each place it is used
  (Train's order, the first set, Food's composer, the first run), with
  nothing to meet first. The Tropos mark is the guide (no character; the
  house voice holds). Rules and words are in `firstGuide.ts`. It never
  shows under automation unless a capture spec sets
  `tropos-guide-under-automation` to `on` in localStorage, so specs that
  don't ask for it never meet it.
- **Icons:** lucide-react (individual imports only), except the drawn set in `src/components/icons/` (the tab bar's icons, the avocado) and `ui/BrandMark.tsx`
- **Toasts:** sonner
- **Charts:** Recharts (bar charts, line charts in History)
- **Animations:** Framer Motion (AnimatePresence, motion.div, whileTap)
- **Body diagram:** the muscle maps (a workout's Muscles worked, Progress's Muscles each week; Hist7) draw `AnatomyFigure`, the exercise drawings' own man (`src/lib/anatomyPaths.ts`; his outline and muscle shapes are generated into `anatomyFigure.data.ts`, his ink is `src/assets/muscles/`), lit from the plan's judgement muscles by `muscleMapRegions.ts`; react-body-highlighter draws the exercise form demos
