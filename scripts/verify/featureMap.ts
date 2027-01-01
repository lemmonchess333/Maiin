/**
 * The verify skill's feature map: what a person can see and do in Tropos,
 * where it lives in the code, how to reach it and what it should show.
 *
 * It is the skill's guide and its rubric (the verification article's
 * "feature map"). `npm run verify:app -- --diff origin/main` maps a change's
 * files onto these features through `sources`, drives each one's `steps`
 * against the emulator rig, and leaves a screenshot per step for a reviewer
 * to hold against `expected`.
 *
 * Rules for an entry:
 * - Every step waits on something the person sees (a role and name, a
 *   label, a test id), never on a timer or on `networkidle`, which the
 *   Firebase SDK never reaches.
 * - Names come from `src/test/journeyScreens.ts` where it has them, so a
 *   renamed button fails a unit test there before it fails here.
 * - The anchors are the ones the capture specs already wait on in CI
 *   (`e2e/screenshots/*.capture.spec.ts`), against the same seed chain.
 * - A negative step (`absent`) comes after a positive one on the same
 *   screen, or it passes on a blank page (CODING_STANDARDS: an absence
 *   needs an anchor).
 * - Read-only: a feature never saves, posts, follows or deletes, so the
 *   features can run in any order against one seeded emulator.
 *
 * `featureMap.test.ts` holds every route to a `path=` in `src/App.tsx` and
 * every source glob to at least one file.
 */
import {
  HOME,
  SETUP_OPTIONS,
  TABS,
  TRAIN,
  WORKOUT,
} from "@/test/journeyScreens";
import type { Account } from "./rigConfig";

/** What a feature needs from the rig before it can run. */
export type Needs =
  /** The built app alone; no account. */
  | "signed-out"
  /** The seeded account, which needs the Firestore emulator. */
  | "signed-in";

type Name = string | RegExp;

/** How a step finds an element, in Playwright's own terms. */
export type Target =
  | {
      role:
        | "button"
        | "dialog"
        | "group"
        | "heading"
        | "img"
        | "link"
        | "list"
        | "navigation"
        | "radio"
        | "region"
        | "slider"
        | "tablist";
      name?: Name;
      exact?: boolean;
      level?: number;
      /** A radio, checkbox or switch in this state (`aria-checked`). */
      checked?: boolean;
    }
  | { label: Name; exact?: boolean }
  | { text: Name; exact?: boolean }
  | { testId: string }
  | { css: string };

export type Step =
  /** Open a route under the app's base ("" is Home or the welcome). */
  | { goto: string }
  | { click: Target }
  | { fill: Target; value: string }
  /** Wait until the target is visible. */
  | { see: Target; timeoutMs?: number }
  /**
   * The target is not on the page, checked once, at once: it does not
   * wait. So it must follow a `see` on the same screen that proves the
   * screen has loaded, or it passes on a blank page
   * (`featureMap.test.ts` holds this).
   */
  | { absent: Target }
  /** Wait until the URL's path matches. */
  | { url: RegExp }
  /**
   * Close whatever opened over the screen (a badge seal, a sheet). Checks
   * once whether a dialog is open, so it must follow a `see` on something
   * only the loaded screen draws: before that, a dialog still on its way
   * is not there to close.
   */
  | { dismiss: true };

export interface Feature {
  id: string;
  title: string;
  needs: Needs;
  /** The seeded account a signed-in feature uses; `e2e` when unset. */
  account?: Account;
  /** Globs, from the repo root, of the code that draws this feature. */
  sources: string[];
  /** The route the feature starts on, as `App.tsx` writes it. */
  route: string;
  steps: Step[];
  /** What a reviewer should see in the last screenshot: the rubric. */
  expected: string;
}

/** The tab bar: drawn only inside the signed-in Layout. */
const mainNav: Target = { role: "navigation", name: TABS.navigation };

const settingsPage = (
  id: string,
  path: string,
  title: string,
  sources: string[],
  expected: string
): Feature => ({
  id,
  title: `Settings: ${title}`,
  needs: "signed-in",
  sources,
  route: `/settings/${path}`,
  steps: [
    { goto: `settings/${path}` },
    { see: { role: "heading", name: title, level: 1, exact: true } },
  ],
  expected,
});

export const FEATURES: Feature[] = [
  /* ── Signed out ─────────────────────────────────────────────── */
  {
    id: "welcome",
    title: "Welcome screen",
    needs: "signed-out",
    sources: [
      "src/pages/Login.tsx",
      "src/components/auth/**",
      "src/assets/welcome/**",
    ],
    route: "*",
    steps: [
      { goto: "" },
      {
        see: {
          role: "heading",
          name: "Run. Lift. Or do both.",
        },
      },
      { see: { role: "button", name: "Build my week", exact: true } },
      { see: { role: "button", name: "Sign in", exact: true } },
    ],
    expected:
      "A full-screen athlete photograph under the heading “Run. Lift. Or do both.”, " +
      "with Build my week and Sign in below it.",
  },
  {
    id: "sign-in-form",
    title: "Sign-in form, and Forgot password over it",
    needs: "signed-out",
    sources: ["src/pages/Login.tsx", "src/components/auth/**"],
    route: "*",
    steps: [
      { goto: "" },
      { click: { role: "button", name: "Sign in", exact: true } },
      /* The two forms share their fields, so the heading and the submit
         button are what tell them apart: a Sign in that opened sign-up
         passed the fields alone (planted 2026-11-18). */
      { see: { role: "heading", name: "Welcome back", level: 1 } },
      { see: { css: "#login-email" } },
      { see: { css: "#login-password" } },
      { see: { css: 'button[type="submit"]' } },
      { absent: { role: "button", name: /create account/i } },
      { absent: { css: '[role="alert"]' } },
      /* With no address typed it asks for one, on a screen of its own over
         the form; nothing is sent. */
      { click: { role: "button", name: "Forgot password?" } },
      { see: { role: "heading", name: "Reset your password", level: 1 } },
      { see: { css: "#reset-email" } },
    ],
    expected:
      "The drawn lifter facing the reader, the email and password fields " +
      "and a Sign in button, with no error text before anything is typed. " +
      "Then Forgot password’s own screen: Reset your password, one email " +
      "field with the cursor in it, and Send reset link at the foot.",
  },
  {
    /* Get started opened a sign-up form until A6 (#3487, 2026-11-22): it
       now opens setup signed out, and the account is made at setup's end,
       on Save your plan. This map's old `sign-up-form` caught the change
       the first time it ran against it. Save your plan itself needs setup's
       answers planted first (e2e/helpers/auth.ts `openSaveYourPlan`),
       which this map's steps cannot do yet. */
    id: "setup-start",
    title: "Build my week opens setup, signed out",
    needs: "signed-out",
    sources: [
      "src/pages/Login.tsx",
      "src/pages/Onboarding.tsx",
      "src/components/onboarding/**",
    ],
    route: "/setup",
    steps: [
      { goto: "" },
      { click: { role: "button", name: "Build my week", exact: true } },
      { url: /\/setup$/ },
      {
        see: {
          role: "radio",
          name: SETUP_OPTIONS.activities[0],
          exact: false,
        },
      },
      { absent: { css: "#login-email" } },
      {
        click: {
          role: "radio",
          name: SETUP_OPTIONS.activities[0],
          exact: true,
        },
      },
      { see: { role: "radio", name: SETUP_OPTIONS.aims[0], exact: true } },
    ],
    expected:
      "Setup opens before sign-in. Picking Strength first reveals the lifting " +
      "goals on the same screen.",
  },
  {
    id: "public-pages",
    title: "Privacy policy, terms and support, signed out",
    needs: "signed-out",
    sources: [
      "src/pages/PrivacyPolicy.tsx",
      "src/pages/TermsOfService.tsx",
      "src/pages/Support.tsx",
      "src/lib/reportMail.ts",
    ],
    route: "/privacy",
    steps: [
      { goto: "privacy" },
      { see: { role: "heading", name: "Privacy Policy", level: 1 } },
      { goto: "terms" },
      { see: { role: "heading", name: "Terms of Service", level: 1 } },
      { goto: "support" },
      { see: { role: "heading", name: "Support", level: 1, exact: true } },
      { see: { role: "link", name: "Report by email" } },
      { see: { role: "link", name: "Report an intimate image" } },
    ],
    expected:
      "Each page readable without signing in: the policy and the terms " +
      "with their “Last updated” lines, and the support page (the App " +
      "Store's Support URL) with a way to get in touch and to report " +
      "something without an account.",
  },

  /* ── Home ───────────────────────────────────────────────────── */
  {
    id: "home",
    title: "Home: today's session and the day's cards",
    needs: "signed-in",
    sources: [
      "src/pages/Home.tsx",
      "src/components/home/**",
      "src/lib/todaySession.ts",
      "src/lib/homeHero.ts",
      "src/components/WeekPulse*.tsx",
      "src/features/streaks/StreakScreen.tsx",
      "src/features/streaks/streakCalendar.ts",
      "src/components/ui/OverlayScreen.tsx",
    ],
    route: "/",
    /* seed-e2e-user.ts makes every day but tomorrow a lift day, and no
       seeded workout is dated today (seed-rich-user.ts: two and five days
       back each week), so today's hero is always an unstarted lift:
       Start workout inside "Today’s training" (Home.tsx, LiftCTACard). */
    steps: [
      { goto: "" },
      { see: mainNav },
      { see: { role: "button", name: /add water/i } },
      { dismiss: true },
      { see: { role: "group", name: "Today’s training", exact: true } },
      { see: { role: "button", name: WORKOUT.start, exact: true } },
      // The flame opens the streak's page, over Home, and it closes.
      { click: { role: "button", name: /-day streak, show the days$/ } },
      { see: { role: "dialog", name: "Your streak" } },
      { see: { role: "button", name: /, today(, logged|, rest day)?$/ } },
      { click: { role: "button", name: "Close", exact: true } },
      { see: { role: "heading", name: HOME.heading, level: 1 } },
    ],
    expected:
      "The date as a kicker, today's session as the hero with one Start, " +
      "the week card, then energy, water and weight. Nothing overlaps the " +
      "tab bar.",
  },
  {
    id: "home-week",
    title: "Home: the week strip",
    needs: "signed-in",
    sources: [
      "src/components/home/WeekStrip.tsx",
      "src/components/home/WeekSessions.tsx",
      "src/components/home/WeekSummary.tsx",
      "src/components/home/DayPeekCard.tsx",
      "src/lib/trainingWeek.ts",
      "src/lib/layOutWeek.ts",
    ],
    route: "/",
    steps: [
      { goto: "" },
      { see: mainNav },
      { see: { role: "group", name: /^Week of / } },
      { dismiss: true },
      { click: { role: "button", name: /\(today\)$/ } },
      { see: { role: "group", name: /^Week of / } },
    ],
    expected:
      "Seven equal day segments, today outlined and now selected, the " +
      "week's count of sessions above them and what it is made of below.",
  },

  /* ── Food ───────────────────────────────────────────────────── */
  {
    id: "food",
    title: "Food: the day's diary and the composer",
    needs: "signed-in",
    sources: [
      "src/pages/Food.tsx",
      "src/components/food/**",
      "src/components/nutrition/**",
      "src/lib/foodDay.ts",
      "src/lib/nlFoodParser.ts",
    ],
    route: "/food",
    steps: [
      { goto: "food" },
      { see: { role: "button", name: "Enter manually" } },
      { see: { label: "What did you eat" } },
      { see: mainNav },
    ],
    expected:
      "The calories wheel and macros for today, the composer (“What did " +
      "you eat”, the camera, Enter manually) and the diary's meals.",
  },
  {
    id: "food-manual",
    title: "Food: enter a meal by hand (opened, not saved)",
    needs: "signed-in",
    sources: [
      "src/components/ManualFoodLogger.tsx",
      "src/components/food/FoodComposerCard.tsx",
    ],
    route: "/food",
    steps: [
      { goto: "food" },
      { click: { role: "button", name: "Enter manually" } },
      { see: { role: "dialog" } },
      { see: { label: "Meal name" } },
    ],
    expected:
      "The manual entry sheet over Food with its name and calorie fields " +
      "empty; nothing saved.",
  },

  /* ── Train ──────────────────────────────────────────────────── */
  {
    id: "train-lift",
    title: "Train: the lift plan's day and Start workout",
    needs: "signed-in",
    sources: [
      "src/pages/Program.tsx",
      "src/components/program/**",
      "src/features/program/**",
    ],
    route: "/program",
    steps: [
      { goto: "program" },
      { see: { role: "heading", name: "Train", level: 1 } },
      { see: { role: "button", name: WORKOUT.start, exact: true } },
    ],
    expected:
      "Train on its Lift half: the day's exercises, each with sets, reps " +
      "and weight, and Start workout.",
  },
  {
    id: "train-run",
    title: "Train: the run week",
    needs: "signed-in",
    sources: [
      "src/pages/Program.tsx",
      "src/components/program/**",
      "src/features/program/runScheduler.ts",
      "src/lib/runProgrammeViewModel.ts",
    ],
    route: "/program",
    /* Unified Train has no Lift | Run radio switch; ?tab=run opens on the
       unified week strip and mounts "Run training" (ProgrammeRunSection):
       a freeform hero for the seeded lifter, the run session for a plan. */
    steps: [
      { goto: "program?tab=run" },
      { see: { role: "heading", name: "Train", level: 1 } },
      { see: { role: "tablist", name: TRAIN.trainingWeek, exact: true } },
      { see: { role: "region", name: "Run training", exact: true } },
    ],
    expected:
      "Train opened via ?tab=run: the unified training week strip and the " +
      "Run training section (freeform hero or scheduled run).",
  },
  {
    id: "lift-session",
    title: "A lift session, opened and left unsaved",
    needs: "signed-in",
    sources: [
      "src/components/WorkoutSession.tsx",
      "src/components/workout/**",
      "src/components/session/**",
      "src/lib/liftCompletion.ts",
      "src/hooks/useWorkoutCoach.ts",
      "src/features/program/liftCues.ts",
    ],
    route: "/program",
    steps: [
      { goto: "program" },
      { click: { role: "button", name: WORKOUT.start, exact: true } },
      { see: { role: "button", name: WORKOUT.logSet }, timeoutMs: 20_000 },
      { see: { role: "button", name: "Coach", exact: true } },
    ],
    expected:
      "The workout screen: the set in hand with its weight and reps and " +
      "its Log set button, the rest timer, and the coach's button beside " +
      "Close; nothing saved.",
  },
  {
    id: "lift-day-page",
    title: "A lift's own page, opened by its address",
    needs: "signed-in",
    sources: [
      "src/pages/LiftSession.tsx",
      "src/components/program/LiftSessionView.tsx",
      "src/components/program/LiftSessionOverlays.tsx",
      "src/features/program/useLiftSession.ts",
    ],
    route: "/program/lift/:day",
    steps: [
      { goto: "program/lift/0" },
      { see: { role: "button", name: WORKOUT.start, exact: true } },
      /* A day the plan does not have redirects to /program, which also
         draws Start workout: the address is what proves this page. */
      { url: /\/program\/lift\/0$/ },
    ],
    expected:
      "The plan's first lift alone: its card with Start workout, why it is " +
      "in the week, and its exercises; no day strip.",
  },
  {
    id: "circuit",
    title: "Circuit mode: the picker",
    needs: "signed-in",
    sources: [
      "src/pages/Circuit.tsx",
      "src/components/circuit/**",
      "src/features/circuit/**",
    ],
    route: "/circuit",
    steps: [
      { goto: "circuit" },
      { see: { role: "heading", name: "Circuit", level: 1 } },
      /* The list is busy while the circuit history is read; a circuit's
         button inside it once it is not is the loaded screen. */
      {
        see: { css: 'ul[aria-label="Circuits"][aria-busy="false"] li button' },
      },
    ],
    expected:
      "Circuit full screen, without the tab bar: the built-in circuits, " +
      "each with its first move's picture, its shape and its rung.",
  },
  {
    id: "plan-week",
    title: "Your plan: the combined training week",
    needs: "signed-in",
    sources: ["src/pages/TrainingPlan.tsx", "src/lib/layOutWeek.ts"],
    route: "/program/plan",
    steps: [
      { goto: "program/plan" },
      { see: { role: "heading", name: "Your plan", level: 1 } },
      /* Drawn once the programme has loaded (TrainingPlan.tsx). */
      { see: { role: "region", name: "This week’s plan", exact: true } },
    ],
    expected:
      "The week's lifts and runs laid out by day, with the next lift named.",
  },
  {
    id: "empty-workout",
    title: "Empty workout",
    needs: "signed-in",
    sources: [
      "src/pages/EmptyWorkout.tsx",
      "src/features/program/emptyWorkout.ts",
    ],
    route: "/empty-workout",
    steps: [
      { goto: "empty-workout" },
      { see: { role: "button", name: WORKOUT.addExercise } },
    ],
    expected: "A lift with no exercises yet and Add exercise.",
  },
  {
    id: "run-start",
    title: "Run: the start screen (no run recorded)",
    needs: "signed-in",
    sources: [
      "src/pages/Run.tsx",
      "src/components/run/**",
      "src/features/run/**",
      "src/hooks/useGPS.ts",
    ],
    route: "/run",
    steps: [
      { goto: "run" },
      {
        see: {
          role: "button",
          name: /free run|^start( run)?$/i,
        },
        timeoutMs: 20_000,
      },
    ],
    expected:
      "The full-screen run start, with no tab bar: the map or its " +
      "placeholder, the run's type and a Start; nothing recorded.",
  },
  {
    id: "run-guided",
    title: "Run: a guided run picked on the start screen",
    needs: "signed-in",
    sources: [
      "src/components/run/CoachedRunRow.tsx",
      "src/components/run/RunTilePicker.tsx",
      "src/lib/coachedRun.ts",
      "src/lib/coachPlayer.ts",
    ],
    route: "/run",
    steps: [
      { goto: "run" },
      {
        see: { role: "button", name: "Guided run: Off", exact: true },
        timeoutMs: 20_000,
      },
      { click: { role: "button", name: "Guided run: Off", exact: true } },
      { see: { role: "dialog", name: "Guided run" } },
      { click: { role: "button", name: /^Easy half hour/ } },
      {
        see: {
          role: "button",
          name: "Guided run: Easy half hour",
          exact: true,
        },
      },
      /* The space before the dot is a non-breaking one (`joinFacts`). */
      { see: { text: /^30\smin\s·\s/ } },
    ],
    expected:
      "The run start with Easy half hour on the Guided run row, Easy " +
      "picked and 30 min under the title; nothing recorded.",
  },

  /* ── Progress ───────────────────────────────────────────────── */
  {
    id: "progress",
    title: "Progress: the overview",
    needs: "signed-in",
    sources: [
      "src/pages/History.tsx",
      "src/components/analytics/**",
      "src/components/progress/**",
      "src/lib/progressStory.ts",
      "src/lib/progressStoryWords.ts",
      "src/lib/progressStoryMemory.ts",
      "src/lib/historyFigures.ts",
      "src/lib/analytics.ts",
      "src/components/muscles/**",
      "src/lib/muscleReadings.ts",
      "src/lib/muscleMapRegions.ts",
    ],
    route: "/history",
    steps: [
      { goto: "history" },
      { see: { role: "heading", name: "Progress", level: 1 } },
      { see: { css: "[data-story]" }, timeoutMs: 30_000 },
      { see: { css: '[data-read="ok"]:has-text("Lifting")' } },
      { see: { css: '[data-read="ok"]:has-text("Food")' } },
      { see: { role: "heading", name: "Performance" } },
      { click: { role: "button", name: "Fitness and form" } },
      {
        see: {
          css: 'button[aria-expanded="true"]:has-text("Fitness and form")',
        },
      },
    ],
    expected:
      "Progress's overview opening on one sentence about the person over " +
      "a picture of their own sessions, the four rows into its pages, the " +
      "numbers the sentence rests on, then the last 7 days, the range pills and its figures, past their " +
      "skeletons; and Fitness and form opening in place under Performance.",
  },
  {
    id: "progress-pages",
    title: "Progress: the Lifting, Running, Body and Food pages",
    needs: "signed-in",
    /* The season athlete: the e2e account has no weigh-ins, no daily
       targets and no run with splits, so three of these pages would show
       their empty states. Each anchor is the one
       analytics.season.capture.spec.ts waits on, for the same reason:
       it draws only when the page's data is there. */
    account: "season",
    sources: [
      "src/pages/History.tsx",
      "src/components/analytics/**",
      "src/components/progress/**",
      "src/utils/weightTrend.ts",
      "src/utils/calorieBalance.ts",
    ],
    route: "/history",
    steps: [
      { goto: "history?view=lifting" },
      { see: { role: "heading", name: "Lifting", level: 1, exact: true } },
      /* The muscle card's line (MuscleWeekCard), in each of its forms. */
      {
        see: {
          text: /^(\d+ of \d+ muscles? on target\.|All \d+ muscles on target\.$|Both muscles on target\.$|Your 1 muscle is on target\.$|First full week\. Volume ranges settle after 2 weeks\.$|You’ve trained )/,
        },
        timeoutMs: 30_000,
      },
      { goto: "history?view=running" },
      {
        see: { role: "heading", name: "Fastest kilometres" },
        timeoutMs: 30_000,
      },
      { goto: "history?view=body" },
      { see: { role: "heading", name: "Your rate" }, timeoutMs: 30_000 },
      { goto: "history?view=food" },
      {
        see: { role: "heading", name: "How the days went" },
        timeoutMs: 30_000,
      },
    ],
    expected:
      "Sixteen weeks drawn on each page: sets per muscle against their " +
      "ranges, the fastest kilometres, the rate of weight change, and the " +
      "days against their targets; no chart past the screen's edge.",
  },
  {
    id: "your-routes",
    title: "Your routes: the shapes of the runs with a map",
    needs: "signed-in",
    sources: [
      "src/pages/YourRoutes.tsx",
      "src/components/analytics/RouteWall.tsx",
      "src/lib/routeShape.ts",
    ],
    route: "/history/routes",
    steps: [
      { goto: "history/routes" },
      { see: { role: "heading", name: "Your routes", level: 1 } },
    ],
    expected:
      "A drawing of each saved run that has a route, newest first, each a " +
      "link to its run; with none, a line that says where they come from.",
  },
  {
    id: "training-history",
    title: "Training history: saved lifts and runs",
    needs: "signed-in",
    sources: [
      "src/pages/TrainingHistory.tsx",
      "src/lib/savedRuns.ts",
      "src/lib/savedWorkouts.ts",
    ],
    route: "/history/sessions",
    steps: [
      { goto: "history/sessions" },
      { see: { role: "heading", name: "Training history", level: 1 } },
      { see: { role: "region", name: "Saved sessions" } },
    ],
    expected:
      "The saved sessions, newest first, each a link with its date, kind " +
      "and figure, under the period and sport filters.",
  },
  {
    id: "exercise-history",
    title: "An exercise's history (Bench Press)",
    needs: "signed-in",
    sources: [
      "src/pages/ExerciseHistory.tsx",
      "src/components/analytics/ExerciseProgressChart.tsx",
      "src/lib/lineDrawing.ts",
      "src/lib/setResult.ts",
      "src/lib/prTracking.ts",
    ],
    route: "/history/exercise/:name",
    /* The h1 is the URL's own name, so it draws on any name; the two
       cards below draw only from saved sessions (ExerciseHistory.tsx:
       "No sessions logged yet" otherwise). seed-rich-user.ts saves Bench
       Press twice a week for nine weeks, 4×8 climbing 2.5 kg a week, so
       each session is one line of four equal sets, and with 8 reps alone
       there are no bests by reps to compare. */
    steps: [
      { goto: "history/exercise/Bench%20Press" },
      { see: { role: "heading", name: /Bench Press/, level: 1 } },
      {
        see: { role: "heading", name: "Recent sessions", exact: true },
        timeoutMs: 30_000,
      },
      { see: { text: /^4\s?sets · [\d.]+\s?kg\s?×\s?8$/ } },
      /* A tap on the middle of the line chooses the session there, and it
         stays chosen: the way back to the latest is offered. */
      { click: { css: '[data-testid="exercise-progress-scrub-surface"]' } },
      { see: { role: "button", name: "Latest", exact: true } },
    ],
    expected:
      "Bench Press's estimated max on the session tapped in the middle of " +
      "its line, that point ringed and lit with its date in a pill, the " +
      "row under it naming the same day, and recent sessions, one line " +
      "each (4 sets · 60 kg × 8), with a gold Best on the one that stands.",
  },
  {
    id: "form-guide",
    title: "A lift's form guide, moving (Barbell Squat)",
    needs: "signed-in",
    sources: [
      "src/components/ExerciseFormContent.tsx",
      "src/components/ExerciseFormFrames.tsx",
      "src/components/ExerciseRigDemo.tsx",
      "src/hooks/useFormClip.ts",
      "src/hooks/useOnScreen.ts",
      "src/hooks/useSheetLoad.ts",
      "src/lib/formMotion*.ts",
      "src/lib/formGuides*.ts",
      "public/form-art/motion/**",
    ],
    route: "/history/exercise/:name",
    /* Drives run under Reduce Motion, where the guide rests on its
       drawings and has no Pause: `--motion` plays the flipbook. These
       steps hold either way. */
    steps: [
      { goto: "history/exercise/Barbell%20Squat" },
      { click: { role: "radio", name: "Form", exact: true } },
      { see: { role: "region", name: "Barbell Squat form guide" } },
      { see: { role: "img", name: /^Barbell Squat, / } },
      { click: { role: "button", name: "Next frame", exact: true } },
      { see: { role: "slider", name: "Barbell Squat rep position" } },
      { see: { role: "img", name: /^Barbell Squat, / } },
    ],
    expected:
      "The squat on the dark stage, resting on a step, with the bars, the " +
      "step's name and Previous and Next under it (Play and Normal too with " +
      "--motion), then the written cues.",
  },
  {
    id: "workout-detail",
    title: "A saved workout",
    needs: "signed-in",
    sources: [
      "src/pages/WorkoutDetail.tsx",
      "src/components/workout/SessionMuscleMapCard.tsx",
      "src/components/muscles/**",
      "src/lib/sessionMuscleMap.ts",
      "src/lib/muscleReadings.ts",
      "src/lib/muscleMapRegions.ts",
      "src/hooks/useLiftWeek.ts",
    ],
    route: "/workout/:workoutId",
    steps: [
      { goto: "workout/rich-w0" },
      /* Share is drawn only once the workout has loaded: an h1 alone
         would pass on an error card. */
      { see: { role: "button", name: "Share", exact: true } },
      { see: { role: "heading", level: 1 } },
      /* The muscles it worked, main work and helping (Hist7 call 2). */
      { see: { role: "heading", name: "Muscles worked", exact: true } },
      // Equal sets in a row, said once.
      { see: { text: /^\d × [\d.]+ kg × \d+$/ } },
    ],
    expected:
      "A saved lift: its name, date, exercises and sets, with the delete " +
      "action in its menu, and the muscles it worked in its week.",
  },
  {
    id: "run-detail",
    title: "A saved run, and its 3D flyover",
    needs: "signed-in",
    sources: [
      "src/pages/RunDetail.tsx",
      "src/lib/gps.ts",
      "src/components/run/RunFlyoverModal.tsx",
      "src/components/run/PlayerHud.tsx",
      "src/components/run/Flight*.tsx",
      "src/hooks/useFlight*.ts",
      "src/hooks/useFlyoverMap.ts",
      "src/lib/flyover/**",
      "src/lib/flyoverStyle.ts",
      "src/lib/runFlyover.ts",
    ],
    route: "/run/:runId",
    steps: [
      { goto: "run/rich-r0" },
      { see: { role: "button", name: "Share", exact: true } },
      { see: { role: "button", name: "Run this route again" } },
      /* Under Reduce Motion the flyover opens on the whole route at rest,
         with no Pause and no speed. */
      { click: { role: "button", name: "3D flyover", exact: true } },
      { see: { role: "slider", name: "Flyover timeline" } },
      { see: { testId: "flight-distance" } },
      { see: { role: "button", name: "Overview", exact: true } },
      { click: { role: "button", name: "Close flyover", exact: true } },
      { click: { role: "button", name: "Export run", exact: true } },
      { see: { role: "button", name: /^GPX file/ } },
    ],
    expected:
      "A saved run: the route on its map (with the map's credit), the " +
      "distance, time and pace, the splits, and Share; then one button to " +
      "run it again over a list of the rest, and the sheet its Export row " +
      "opens, with a GPX and a TCX file. Its flyover, on the dark stage in " +
      "both themes: the name and the way out at the top; at the foot the " +
      "distance in white, its time, pace and climb, the timeline in coral " +
      "and Overview.",
  },

  /* ── Social ─────────────────────────────────────────────────── */
  {
    id: "social-together",
    title: "Social: Together, and the inbox over it",
    needs: "signed-in",
    sources: [
      "src/pages/Social.tsx",
      "src/components/social/**",
      "src/features/challenges/**",
      "src/features/goalSpace/**",
      "src/lib/fillingUp.ts",
      "src/hooks/useNotifications.ts",
      "src/hooks/useFollowRequests.ts",
      "src/hooks/useInboxDetails.ts",
      "src/lib/inbox*.ts",
      "src/lib/notificationTarget.ts",
    ],
    route: "/social",
    steps: [
      { goto: "social?tab=together" },
      { see: { role: "heading", name: "Social", level: 1 } },
      { see: { role: "region", name: "Together" }, timeoutMs: 30_000 },
      { see: { role: "link", name: /^Weekly league\b/ } },
      { click: { role: "button", name: /^Notifications/ } },
      { see: { role: "button", name: "Notification settings" } },
      /* The seeded account has no news and nobody waiting. */
      { see: { text: "Nothing new yet" } },
    ],
    expected:
      "Together under its inbox: Notifications, a gear and a close button, " +
      "and Nothing new yet, with what will come here. The screenshots before " +
      "it show the Circles, this week's challenges, and Discover with one " +
      "quiet row for the weekly league at its end, past their skeletons.",
  },
  {
    id: "social-feed",
    title: "Social: the Explore feed and the Feed's Spaces",
    needs: "signed-in",
    sources: [
      "src/pages/Social.tsx",
      "src/components/social/**",
      "src/hooks/useSocialFeed.ts",
      "src/hooks/useDiscoverFeed.ts",
      "src/features/spaces/**",
    ],
    route: "/social",
    /* Every seeded public post is Maya Chen's (seed-rich-user.ts), and
       she is also the one person the account follows, so her name alone
       would pass on Following. The CHECKED Explore source is what proves
       the feed=explore link was honoured (the radio is drawn on both
       sources; feed-activity-cards.screens.capture checks the same
       aria-checked), and her "Morning run" that Explore read the public
       posts: the account has no fan-out feed docs for Following to show. */
    steps: [
      { goto: "social?tab=feed&feed=explore" },
      {
        see: { role: "radio", name: /^Explore/, checked: true },
        timeoutMs: 30_000,
      },
      { see: { text: "Morning run" }, timeoutMs: 30_000 },
      /* seed-rich-user.ts puts the account in these two, with posts in
         both. */
      { goto: "social?tab=feed&feed=communities" },
      {
        see: { role: "link", name: "Open Women's Running" },
        timeoutMs: 30_000,
      },
      { see: { role: "link", name: "Open Hybrid Training" } },
      { see: { role: "heading", name: "Join another", level: 2 } },
      { click: { role: "button", name: "Write a post in Women's Running" } },
      { see: { role: "button", name: "Post to Women's Running" } },
    ],
    expected:
      "Explore's posts from the seeded athletes (Maya Chen's morning run " +
      "and push day among them), each card with its map or lifts and its " +
      "props. Then Spaces: a card for each of the two Spaces the account " +
      "is in, with its photo, its newest post, Write a post and Open, over " +
      "the Spaces to join; and the sheet to write a post in Women's Running.",
  },
  {
    id: "profile",
    title: "Your profile as others see it",
    needs: "signed-in",
    sources: [
      "src/pages/UserProfile.tsx",
      "src/components/social/SharedTraining.tsx",
      "src/components/social/TrainingGrid.tsx",
      "src/lib/sharedWeeks.ts",
      "src/hooks/useUserProfileData.ts",
      "src/pages/settings/SettingsProfile.tsx",
      "src/features/streaks/BadgeShelf.tsx",
    ],
    route: "/user/:uid",
    steps: [
      { goto: "settings/profile" },
      { click: { role: "button", name: "See your profile as others do" } },
      { url: /\/user\// },
      /* The seeded account's public name (`seed-e2e-user.ts`). */
      { see: { role: "heading", name: /^E2E Test/, level: 1 } },
      { see: { role: "heading", name: "Shared training", level: 2 } },
    ],
    expected:
      "The profile others see: name and photo with the ring in the colours " +
      "of what they share, the follow counts, twelve weeks of shared " +
      "training with this week open under them, badges, medals and posts.",
  },
  {
    id: "activity-post",
    title: "One shared session, with its props",
    needs: "signed-in",
    sources: [
      "src/pages/ActivityPost.tsx",
      "src/lib/liftPost.ts",
      "src/lib/postMoments.ts",
    ],
    route: "/activity/:activityId",
    steps: [
      { goto: "activity/rich-feed-push" },
      { click: { role: "button", name: /props, show list$/ } },
      { see: { text: "Jordan Reyes" } },
    ],
    expected:
      "Maya's push day as one post (the page the tray's props and comment " +
      "rows open), with the list of who gave props open.",
  },
  {
    id: "follow-lists",
    title: "Your followers and following",
    needs: "signed-in",
    sources: ["src/pages/FollowList.tsx", "src/hooks/useFollowState.ts"],
    route: "/followers",
    /* The heading draws before the list loads, and over its error card
       too, so each list is anchored on what only a loaded list shows:
       its rows, or the empty state. seed:rich makes the account follow
       one person (Maya) and gives it no followers. */
    steps: [
      { goto: "followers" },
      { see: { role: "heading", name: "Followers", level: 1, exact: true } },
      { see: { text: "No followers yet", exact: true } },
      { goto: "following" },
      { see: { role: "heading", name: "Following", level: 1, exact: true } },
      { see: { role: "list", name: "Following" } },
    ],
    expected:
      "Followers' empty state (the seeded account has none) and the one " +
      "person it follows, Maya, as a row that opens her profile.",
  },
  {
    id: "league",
    title: "The weekly league",
    needs: "signed-in",
    sources: ["src/pages/League.tsx", "src/features/league/**"],
    route: "/league",
    steps: [
      { goto: "league" },
      { see: { role: "button", name: "Join the league" }, timeoutMs: 30_000 },
    ],
    expected:
      "For the seeded account, which has not joined: the five badges, how " +
      "points work, what joining shows and Join the league.",
  },
  {
    id: "space",
    title: "A Space (Women's Running)",
    needs: "signed-in",
    sources: [
      "src/pages/Space.tsx",
      "src/pages/SpacePost.tsx",
      "src/features/spaces/**",
    ],
    route: "/space/:spaceId",
    steps: [
      { goto: "space/womens-running" },
      { see: { role: "heading", name: "Women's Running", level: 1 } },
      { goto: "space/womens-running/post/seed-maya" },
      { see: { role: "link", name: "Women's Running" } },
    ],
    expected:
      "The Space's hero, Join or Leave, its week line and its posts; then " +
      "Maya's post on its own page, with a link back to the Space.",
  },

  /* ── Settings, review, Pro ──────────────────────────────────── */
  {
    id: "settings",
    title: "Settings: the section list",
    needs: "signed-in",
    sources: ["src/pages/SettingsIndex.tsx", "src/components/settings/**"],
    route: "/settings",
    steps: [
      { goto: "settings" },
      { see: { role: "heading", name: "Settings", level: 1 } },
      { see: { text: "Lift plan", exact: true } },
      { see: { text: "Support & legal", exact: true } },
      /* Diagnostics is hidden and unlinked (docs/codebase-map.md's Pages table). */
      { absent: { css: 'a[href$="/diagnostics"]' } },
    ],
    expected:
      "The person's own row, then twelve in three groups: Lift plan, Run " +
      "plan, Nutrition, Shoes; Notifications, Coach voice, Units & " +
      "appearance, Social & privacy, Apple Health, Widgets; Account, " +
      "Support & legal. No link to Diagnostics.",
  },
  settingsPage(
    "settings-lift-plan",
    "lift-plan",
    "Lift plan",
    ["src/pages/settings/SettingsLiftPlan.tsx"],
    "The lift plan's days, minutes and equipment, the rest timer, and " +
      "Reset programme at the foot."
  ),
  settingsPage(
    "settings-run-plan",
    "run-plan",
    "Run plan",
    ["src/pages/settings/SettingsRunPlan.tsx"],
    "The run plan's goal and days, and the voice cues."
  ),
  settingsPage(
    "settings-nutrition",
    "nutrition",
    "Nutrition",
    ["src/pages/settings/SettingsNutrition.tsx", "src/lib/tdee.ts"],
    "Calorie and macro targets, adaptive TDEE, and the way into My foods and recipes."
  ),
  {
    id: "settings-sections",
    title: "Settings: every other section opens",
    needs: "signed-in",
    sources: [
      "src/pages/settings/SettingsAccount.tsx",
      "src/pages/settings/SettingsHealth.tsx",
      "src/pages/settings/SettingsWidgets.tsx",
      "src/pages/settings/SettingsHiddenPosts.tsx",
      "src/pages/settings/SettingsNotifications.tsx",
      "src/pages/settings/SettingsPantry.tsx",
      "src/pages/settings/SettingsPrivacy.tsx",
      "src/pages/settings/SettingsProfile.tsx",
      "src/pages/settings/SettingsRecentlyDeleted.tsx",
      "src/pages/settings/SettingsShoes.tsx",
      "src/pages/settings/SettingsSupportLegal.tsx",
      "src/pages/settings/SettingsCredits.tsx",
      "src/lib/credits.ts",
      "src/pages/settings/SettingsCoachVoice.tsx",
      "src/pages/settings/SettingsUnitsAppearance.tsx",
      "src/lib/zonePreview.ts",
    ],
    route: "/settings/profile",
    steps: [
      ...(
        [
          ["profile", "Profile"],
          ["account", "Account"],
          ["notifications", "Notifications"],
          ["coach-voice", "Coach voice"],
          ["units-appearance", "Units & appearance"],
          ["privacy", "Social & privacy"],
          ["widgets", "Widgets"],
          ["hidden-posts", "Hidden posts"],
          ["health", "Apple Health"],
          ["shoes", "Shoes"],
          ["pantry", "My foods and recipes"],
          ["recently-deleted-meals", "Recently deleted meals"],
          ["support-legal", "Support & legal"],
          ["credits", "Credits and licences"],
        ] as const
      ).flatMap(([path, title]): Step[] => [
        { goto: `settings/${path}` },
        { see: { role: "heading", name: title, level: 1, exact: true } },
      ]),
      /* Opened and left: nothing is saved without Save. */
      { goto: "settings/privacy" },
      { click: { role: "button", name: "Add a zone" } },
      { see: { label: "Map. Drag it to place the zone." } },
      { see: { role: "button", name: "Save 500 m zone" } },
    ],
    expected:
      "Each section opens on its own heading, with no error card: Profile, " +
      "Account, Notifications, Coach voice, Units & appearance, " +
      "Social & privacy, Widgets, Hidden posts, Apple Health, Shoes, My foods and recipes, Recently deleted " +
      "meals, Support & legal, Credits and licences. Then adding a privacy zone: a map with the " +
      "zone still in the middle, its name, four sizes and Save, or that " +
      "the phone could not be placed.",
  },
  {
    id: "weekly-review",
    title: "The weekly review",
    needs: "signed-in",
    sources: ["src/pages/WeeklyReview.tsx", "src/components/review/**"],
    route: "/review",
    steps: [
      { goto: "review" },
      // The week by its name, or "Your week" with no training in it.
      {
        see: {
          role: "heading",
          name: /^(Week \w+|(Last|Your|Your first) week)$/,
        },
      },
      { see: { role: "button", name: "Looks good" } },
    ],
    expected:
      "Last week's recap, page by page: its name, its numbers and its " +
      "sessions on a photograph, the muscles its lifts worked, and the " +
      "week ahead, where it is agreed.",
  },
  {
    id: "upgrade",
    title: "Pro: pricing and purchase",
    needs: "signed-in",
    sources: [
      "src/pages/Upgrade.tsx",
      "src/components/paywall/**",
      "src/lib/proExamples.ts",
      "src/lib/proJobs.ts",
      "src/lib/subscription.ts",
      "src/lib/purchaseProvider.ts",
    ],
    route: "/upgrade",
    steps: [
      { goto: "upgrade" },
      // The job that leads suits the person (`proJobs.ts`): for this
      // account, which has not let AI read its meals, the calorie target.
      {
        see: {
          role: "heading",
          name: "Your calorie target, kept up to date",
          level: 1,
        },
      },
      { see: { role: "list", name: "Also in Pro" } },
      // Until their numbers are read the card holds its place, empty.
      { see: { css: "[data-pro-lead]:not([aria-busy])" } },
    ],
    expected:
      "The Pro offer led by the account's own calorie target, the other " +
      "jobs with a picture each, the price with what the year comes to a " +
      "month, and one way to start; no Stripe SDK loaded.",
  },
  {
    id: "diagnostics",
    title: "Diagnostics (hidden, by URL only)",
    needs: "signed-in",
    sources: ["src/pages/Diagnostics.tsx"],
    route: "/diagnostics",
    steps: [
      { goto: "diagnostics" },
      { see: { role: "heading", name: "Diagnostics", level: 1 } },
    ],
    expected:
      "The operator page: push, service-worker update and App Check state.",
  },
];

/**
 * The pages no feature drives, and why. `featureMap.test.ts` fails on a
 * page that is in neither the map nor this list, so a new page is a
 * choice: map it, or say here why the rig cannot.
 */
export const NOT_DRIVEN: Readonly<Record<string, string>> = {
  "src/pages/TrialOffer.tsx":
    "Shown once, at setup's end, to a new account that can take a trial; " +
    "the journeys reach it by saving a plan signed out.",
  "src/pages/RunSession.tsx":
    "A run's page needs the date of a planned run, which the seeded week " +
    "moves with the clock; train-run drives the Run tab it opens from.",
  "src/pages/AdminModeration.tsx":
    "For the owner and moderators, and the seeded account is neither; " +
    "e2e/moderatorAccess.auth.spec.ts and moderationDecisions.auth.spec.ts " +
    "make one and open it.",
  "src/pages/PublicPost.tsx":
    "A public post seen signed out needs seeded data without a session; " +
    "the map's signed-out features run without the Firestore emulator.",
  "src/pages/Routine.tsx":
    "A saved routine runs the same WorkoutSession that lift-session opens.",
  "src/pages/RunSummary.tsx":
    "Reached only by finishing a recorded run; run-finish.capture drives it.",
  "src/pages/Segment.tsx":
    "Needs a segment made by the createSegment callable; none is seeded.",
  "src/pages/dev/**": "Developer labs, not product surfaces.",
};

/** What runs when a change reaches the app but no feature claims it. */
export const SMOKE: readonly string[] = [
  "welcome",
  "sign-in-form",
  "home",
  "food",
  "train-lift",
  "progress",
  "social-together",
  "settings",
];

/**
 * Code every screen depends on. A change here runs the smoke set: it can
 * break any feature, and running every feature for it is the slow answer.
 */
export const SHARED_SOURCES: readonly string[] = [
  "src/App.tsx",
  "src/main.tsx",
  "src/index.css",
  "src/styles/**",
  "src/components/ui/**",
  "src/components/Layout.tsx",
  "src/components/BottomNavigation.tsx",
  "src/lib/auth.tsx",
  "src/lib/firebase.ts",
  "src/lib/firebaseApp.ts",
  "src/lib/theme.ts",
  "index.html",
  "vite.config.ts",
  "public/**",
  "package-lock.json",
  /* A dependency or an npm script: the same reach as the lockfile. */
  "package.json",
  /* The emulator does not enforce composite indexes, so the rig cannot
     catch a missing one; the smoke set runs so the change is at least
     seen against the app. */
  "firestore.indexes.json",
];

/**
 * What every signed-in feature reads through: the seeded data and the
 * rules the Firestore emulator enforces on it (`firebase.json` points the
 * emulator at `firestore.rules`). Every signed-in anchor in the map is
 * seeded data read through those rules, so a change here can break any
 * feature, and the whole map runs (under a minute a round once the rig is
 * warm). Changing the rules themselves is not this skill's business; it
 * only shows what a change does to the screens.
 */
export const DATA_SOURCES: readonly string[] = [
  "firestore.rules",
  "scripts/seed-*.ts",
  "functions/lib/challengeDefs.js",
];
