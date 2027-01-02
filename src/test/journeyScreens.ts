/**
 * What the E2E journeys (`e2e/journeys/`) find on the app's screens, in one
 * place, each pinned against the component that draws it by a unit test: a
 * renamed button fails in the unit suite in seconds, not weeks into a
 * journey in CI.
 *
 * - Setup's names: `Onboarding.test.tsx` walks setup by them, the
 *   health-details agreement's I agree included; Save your plan's and the
 *   trial offer's: `SaveYourPlan.test.tsx` and `TrialOffer.test.tsx`.
 * - The workout screen's: `WorkoutSessionCompletion.test.tsx` finishes a
 *   session by them.
 * - A planned run's: `StackedCTACards.test.tsx`, `RunLaunchCard.test.tsx`,
 *   `RunSetupModal.journeyNames.test.tsx` (the run type, the treadmill and
 *   its start), `RunSummary.savedRunState.test.tsx` and `WeekStrip.test.tsx`.
 * - Welcome back's: `LiftReturnSheet.test.tsx`, and the runner's:
 *   `RunReturnHero.test.tsx`.
 * - Train's rows, its Start workout, its two halves, the run week, the
 *   lift week's banners and the recovery count, "Why this run", Home's
 *   title and the tab bar: `journeyScreens.test.tsx`.
 * - A sport added or removed in Settings: `AddLiftingFlow.test.tsx`,
 *   `RunPlanSettings.test.tsx` and `ProgrammeSettings.test.tsx`.
 */
import { prescribedRepRange } from "@/features/program/programEngine";
import type { ProgramExercise } from "@/features/program/programTypes";
import { formatRepTarget } from "@/features/program/repTarget";
import { getExerciseById } from "@/lib/exercises";
import { runStripLabel } from "@/lib/runProgrammeViewModel";
import { liftWeekDayNames } from "@/lib/liftDayLabel";

/** Setup's screens (`Onboarding`). */
export const SETUP = {
  continue: "Continue",
  /** Setup's first question: the goals, photograph cards (owner, 30
   *  November 2026). */
  goals: "Training goal",
  activities: "Training activities",
  liftDays: "Lift sessions per week",
  liftMinutes: "Minutes per lift session",
  runningPlan: "Running plan",
  racePrep: "Race plan",
  runsPerWeek: "Runs per week",
  raceDistance: "Race distance",
  raceDate: "Race target date",
  /** Run9: asked of every distance goal, nothing chosen. */
  raceEntry: "Race or on your own",
  raceEntered: "A race I’ve entered",
  /** The running a race plan starts from (R5), asked of someone who runs
   *  already. */
  weekMinutes: "Minutes a week",
  longestRun: "Longest run, minutes",
  /** The running step's closed row: climb, leg sessions, a recent race and
   *  the days. */
  fineTune: "Fine-tune",
  legTrim: "Lighten leg sessions while your runs build",
  /** "What do you have?" beside a home gym, Minimal and no equipment. */
  pullUpBar: "A pull-up bar",
  /** Priv1 call 1: the agreement to store health details, asked before
   *  the first body question (a lifter's limitations, or About you). */
  healthDetails: "Your health details",
  agreeHealth: "I agree",
  noInjuries: "None",
  weight: "Weight (kg)",
  height: "Height (cm)",
  sex: "Sex",
  /** App1 (Q57): the year of birth that replaced the age range. */
  birthYear: "Year of birth",
  name: "What should we call you?",
  start: "Start my plan",
  /** Signed out, the review's button: Save your plan comes next, where
   *  the account is made (A6). */
  saveNext: "Save my plan",
} as const;

/** Save your plan (A6), where setup makes the account once its questions
 *  are answered: the email form's fields by their labels, its button, and
 *  the way to sign in instead (`SaveYourPlan.test.tsx`). */
export const SAVE_PLAN = {
  heading: "Save your plan",
  apple: "Continue with Apple",
  google: "Continue with Google",
  email: "Email address",
  password: "Password",
  create: "Create account",
  signInInstead: "Sign in",
} as const;

/** The trial offer that ends setup (A6 call 2): its kicker, the 7-day
 *  heading, Continue, and Not now, which goes Home (`TrialOffer.test.tsx`).
 *  The e2e build sells (`vite.config.ts`), so the heading is the trial's. */
export const TRIAL_OFFER = {
  kicker: "Your plan is ready",
  notNow: "Not now",
  trialTitle: "Try Pro free for 7 days",
  continue: "Continue",
} as const;

/** Setup's plan reveal, the review at the end of the questions
 *  (`Onboarding.test.tsx`, "the plan revealed at setup's end"). */
export const PLAN_REVEAL = {
  week: "Your first week",
  lifting: "Your lifting",
  weekRegion: "Your week",
} as const;

/** Food, as a launch journey logs a meal (`Food.tsx`). */
export const FOOD = {
  composer: "What did you eat",
  searchOnline: (query: string) => `Search online for “${query}”`,
  scan: "Scan a meal",
  barcode: "Barcode",
  meal: "Meal",
  typeNumber: "Type the number",
  barcodeNumber: "Barcode number",
  lookUp: "Look up",
  logFood: "Log food",
  logTo: /^Log to /,
  usualLog: "Log",
} as const;

/** Circles on Social → Together (`CirclesSection`). */
export const CIRCLE = {
  joinWithCode: "Join with code",
  inviteCode: "Invite code",
  join: "Join",
  joined: "You’re in.",
} as const;

/** Pro locks a free account meets (`FoodCameraModal`, `History`). */
export const PRO_LOCK = {
  photoScan: "Photo scanning is part of Pro",
  photoLogging: "Photo logging is part of Pro",
  scoreDetails: "Score details, Pro",
  sixMonths: /^6M\s*,\s*Pro$/,
  oneYear: /^1Y\s*,\s*Pro$/,
} as const;

/** The answers on setup's screens that the journeys give, by question.
 *  Each is a button or radio's name; a runner, the equipment and the
 *  experience are matched from the name's start (their buttons go on to
 *  describe themselves). An aim is a radio named by its label alone. */
export const SETUP_OPTIONS = {
  aims: [
    "Build muscle",
    "Get stronger",
    "Lose fat",
    "General fitness",
    "Support my running",
  ],
  /** Setup's first question since DS12 call 2. */
  activities: ["Strength first", "Running first", "Run + strength"],
  liftDays: ["2", "3", "4", "5", "6"],
  liftMinutes: ["30 min", "45 min", "60 min", "75+ min"],
  runners: ["New to running", "Occasional runner", "Regular runner"],
  raceDistances: ["5K", "10K", "Half", "Full"],
  equipment: ["Full gym", "Home gym", "Minimal", "No equipment"],
  experience: ["New to lifting", "Some experience", "Experienced"],
  sexes: ["Male", "Female"],
} as const;

export type SetupOption<Question extends keyof typeof SETUP_OPTIONS> =
  (typeof SETUP_OPTIONS)[Question][number];

/** A sport added or removed after setup (TrainWk1 step 6): Lift plan's Add
 *  lifting (`AddLiftingFlow`, setup's questions under `SETUP`'s names),
 *  Run plan's Add running, and each editor's Stop and its confirmation
 *  (`StopSportDialog`). */
export const SPORT_CHANGE = {
  liftPlan: "/settings/lift-plan",
  runPlan: "/settings/run-plan",
  addLiftingQuestion: "How often will you lift?",
  addLifting: "Add lifting",
  addRunningQuestion: "How much do you run now?",
  addRunning: "Add running",
  stopLifting: "Stop lifting",
  stopLiftingAsked: "Stop lifting?",
  stopRunning: "Stop running",
  stopRunningAsked: "Stop running?",
} as const;

/** The workout screen (`WorkoutSession`), from Train's Start workout. */
export const WORKOUT = {
  start: "Start workout",
  /** The choice a session longer than the person's minutes offers. */
  fullSession: /^Full session/,
  close: "Close workout",
  /** The screen's one button while a set is in hand ("Log set 2 · 60 kg
   *  × 8", "Log warm-up 1 · 20 kg × 5"), then Next exercise and Finish
   *  workout; the unit tests reach it through `src/test/workoutScreen.ts`. */
  logSet: /^Log (set|warm-up)\b/,
  /** Beside it for a few seconds after a set is logged, in the same bar
   *  (`[data-workout-bar]`): a journey pressing the bar's one button
   *  leaves it out. */
  undoSet: "Undo last set",
  nextExercise: "Next exercise",
  finish: "Finish workout",
  /** The session's own Add exercise, and its picker's title
   *  (`WorkoutSessionAddExercise.test.tsx`). */
  addExercise: "Add exercise",
  save: "Save workout",
  done: "Done",
} as const;

/** A planned run done on a treadmill, from Home's card to the summary:
 *  Home's run card, whose Start goes straight into the run, and the GPS
 *  screen it starts on, whose "On a treadmill" moves the run there; the
 *  Run page's launch card and its setup (`RunLaunchCard`, `RunSetupModal`:
 *  the run's type, by its name, and the "On a treadmill" switch, which
 *  says where the run is done and leaves the type alone, Pgm8), the manual
 *  distance (`TreadmillMode`, labelled by `Run`) and the summary
 *  (`RunSummary`): the planned session's heading for a planned run done as
 *  planned, its Save, the "Yes, count it" a run of another type than the
 *  plan's is asked (`RunCountSheet`), and Done. */
export const RUN = {
  homeStart: "Start run",
  /** The question a first run asks (`CoachVoiceSheet`), and its button. */
  coachQuestion: "Who’s coaching you?",
  coachStart: "Start run",
  /** A row on the GPS screen (`FindingGps`), read out with its line. */
  gpsTreadmill: /^On a treadmill/,
  customise: "Customise",
  /** The setup's run type, by the type's name ("Easy run"). */
  runType: (typeName: string) =>
    `Selected run type: ${typeName}. Tap to change.`,
  /** A switch. */
  treadmill: "On a treadmill",
  startTreadmill: "Start on the treadmill",
  elapsedTime: "Elapsed time",
  distance: "Distance from treadmill",
  saveTreadmill: "Save treadmill run",
  /** The summary's heading, by the planned session's name ("Easy 30"). */
  summary: (sessionName: string) => `${sessionName} done`,
  save: "Save run",
  markPlannedDone: "Yes, count it",
  done: "Done",
} as const;

/** Home's greeting for a lifter back from two weeks or more away
 *  (`LiftReturnSheet`, Lift4 (11)). */
export const WELCOME_BACK = {
  sheet: "Welcome back",
  easeBack: /^Ease back in/,
  keep: /^Keep my old weights/,
} as const;

/** Home's greeting for a free runner back from two weeks or more away
 *  (`RunReturnHero`). A race plan's opens the fell-behind sheet instead. */
export const RUN_RETURN = {
  region: "Welcome back",
  easyRun: "Start easy run",
  /** E2: a ladder's own next session, named in the button. */
  session: /^Start Run-walk/,
  stagesBack: /^Start a few stages back/,
  leftOff: /^Where I left off/,
  notNow: "Not now",
} as const;

/** Home's week strip: the words a day's label ends on (`WeekStrip`). */
export const STRIP = {
  runDone: "completed run",
} as const;

/** Home, where a saved plan lands (`Home`'s page h1: for screen
 *  readers only since DS4, where the hero names the screen). */
export const HOME = {
  heading: "Today",
} as const;

/** Train's unified week strip (`UnifiedTrainWeekStrip`) and run-only week
 *  label (`ProgrammeWeekSelector` / `UnifiedTrainWeekStrip`). */
export const TRAIN = {
  mode: "Train mode",
  lift: "Lift",
  run: "Run",
  trainingWeek: "Training week",
  runWeek: "Run week",
  /** A planned day's card opens the run's own card (`ProgrammeRunSection`). */
  viewRun: "View run",
  /** Today's planned run starts from its card, straight into the run. */
  startRun: "Start run",
  /** Quick start's way into a workout with no plan day: its name starts
   *  with these words, the line under them follows
   *  (`EmptyWorkoutEntry.test.tsx`). */
  emptyWorkout: "Empty workout",
} as const;

/** A session's card (`SessionCommandCard`) is a region named by its
 *  eyebrow and its title, "Up next: Long 12K": found by the title, which
 *  ends the name. */
export function sessionCardName(title: string): RegExp {
  return new RegExp(`: ${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
}

/** Your plan (`TrainingPlan`): the next lift's card, headed by the day's
 *  name as Train shows it in its week, and started by its button. */
export const PLAN = {
  startNextLift: "Start workout",
} as const;

/** A plan day's name as Train and Your plan show it ("Full Body A"),
 *  never its stored name. */
export function shownLiftDayName(
  week: readonly string[],
  index: number
): string {
  return liftWeekDayNames(week)[index];
}

/** A run's name on Train's run week, from its template: the function
 *  `ProgrammeRunSection` labels each day's cell with (Run21 (2)). */
export const runWeekLabel = runStripLabel;

/** A day on Train's run week, by its name: the date's day of the month,
 *  which its circle shows until its run is done and which tells apart
 *  days whose runs share a name, then the run's short label
 *  (`runWeekLabel`), and whether the day is today or the run done. The
 *  number leads because it is the tab's visible text (WCAG 2.5.3). */
export function runWeekTabName(
  day: number | string,
  label: string,
  state?: "today" | "completed" | "skipped"
): string {
  const name = `${day}, ${label}`;
  return state ? `${name}, ${state}` : name;
}

/** The banner over Train's lift week in the weeks a race plan turns
 *  (`DeloadBanner`, Lift4 (9) and (10)), each a region named by its
 *  title. */
export const LIFT_WEEK_BANNER = {
  lighter: "Lighter week",
  taper: "Taper",
  race: "Race week",
  recovery: "Recovery",
} as const;

/** "Why this run" (`RunPurpose`), and the parts it says a run in
 *  (`RunAbout`, Run21 (3) and (2)). */
export const RUN_ABOUT = {
  open: "Why this run",
  what: "What it is",
  feel: "How it should feel",
  why: "Why it’s in your week",
  ifWrong: "If it feels wrong",
  alsoCalled: "Coaches also call this",
} as const;

/** Train's run half while the runner recovers from a race
 *  (`ProgrammeRunSection`): its banner counts the days left. */
export const RUN_RECOVERY = /^Recovering · \d+ days? left$/;

/** The tab bar (`BottomNavigation`, with `Layout`'s tabs). */
export const TABS = {
  navigation: "Main navigation",
  home: "Home",
  train: "Train",
  food: "Food",
  social: "Social",
  progress: "Progress",
} as const;

export type TabName = (typeof TABS)[Exclude<keyof typeof TABS, "navigation">];

/** Run9's starter goal: setup's option, and its Done on Home and Train
 *  (`StarterDoneCard`), with what comes next: the 5K, and the plans with
 *  no race date (Run24 (3)). */
export const STARTER = {
  setupOption: "Build to 30 min",
  goal: "30 minutes without stopping",
  done: "Done",
  offer: "Train for a 5K",
  buildTo5k: "Build to 5K",
  keepFit: "Keep fit",
  notNow: "Not now",
  /** Train's starter card once this week's runs are in. */
  weekDone: "This stage is complete. The next one starts on Monday.",
  /** A run-walk day's button, and the question it opens (E1). */
  markDone: "Mark as done",
  ranAll: "Did you run all of it?",
} as const;

/**
 * An exercise's line on Train (`ExerciseRowSummary`), as a person reads it:
 * "3 sets × 5 reps · 100 kg", "3 sets × 8–12 reps", "3 sets × 30s", and
 * "3 sets × 8 reps · +10 kg" for a bodyweight lift with load added (Pgm8
 * L6). No weight for a bodyweight lift with none, or an unloaded lift.
 */
export function trainRowText(
  exercise: Pick<
    ProgramExercise,
    "exerciseId" | "sets" | "reps" | "weight" | "repUnit"
  > &
    Parameters<typeof prescribedRepRange>[0]
): string {
  const bodyweight =
    getExerciseById(exercise.exerciseId)?.equipment === "Bodyweight";
  const unit = exercise.repUnit === "seconds" ? "" : " reps";
  const weight =
    exercise.weight > 0
      ? ` · ${bodyweight ? "+" : ""}${exercise.weight} kg`
      : "";
  return `${exercise.sets} sets × ${formatRepTarget(exercise)}${unit}${weight}`;
}
