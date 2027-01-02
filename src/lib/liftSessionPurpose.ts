/**
 * liftSessionPurpose — what a lift day's "Why this session" says.
 *
 * Home's and Train's cards show the session and its dose; the reason for
 * it sits one tap away in the day's details (the owner's daily-logging
 * direction in DESIGN_GUIDE.md). Runs have had that ("Why this run"), and
 * a lift day had nothing to open.
 * This writes it, in sentences, from what the programme stores and nothing
 * else, and returns null when there is no programme to read.
 *
 * Every sentence restates an engine rule, so each is read from the rule
 * rather than written from memory:
 *
 *  - The focus sentence says what the session is built for: the user's
 *    training focus, or the block's while a block owns the plan.
 *    `goalProfileFor` and `volumeLandmark` set the reps and the weekly sets
 *    it describes, and `liftSessionPurpose.test.ts` fails if either moves
 *    under the words. It explains the focus rather than naming it: Train's
 *    week row already names it in Settings' words ("Build muscle"), and a
 *    second name for one setting on the same screen is the two-vocabulary
 *    problem `programHeaderLine` was trimmed to avoid.
 *    A day the user built themselves (`isCustom`) gets no focus sentence:
 *    its reps are whatever they chose.
 *  - "A lighter week" only when `currentPhase` is "deload", which is set
 *    only once the lighter recipe has actually been applied (advanceWeek's
 *    `applyDeloadThisWeek`, or the applyDeloadWeek command). It replaces
 *    the focus sentence: "heavier main lifts" over a lighter week would
 *    say two things at once.
 *  - The week before a lighter one comes from `generateWeekPrescription`,
 *    or with a race plan from the run plan's step-back weeks
 *    (`isRunStepBackWeek`), where advanceWeek puts the lighter week then.
 *    advanceWeek withholds the lighter recipe after a week with no training
 *    in it, so the lighter week is "planned", never promised.
 *  - No hold sentence: an "Easing back in" block held its weights for two
 *    weeks until Eng1 call 8 (28 November 2026) made Welcome back the one
 *    way back, so there is no held week to say.
 */
import {
  generateWeekPrescription,
  lighterWeeksScheduled,
  raceBlockWeek,
  type RaceBlockWeek,
} from "@/features/program/weekPrescription";
import { isRunStepBackWeek } from "@/features/program/runPlanTiming";
import { legCaution, legWork } from "@/features/program/painAdjustedLift";
import {
  besideCarriedNote,
  isCarriedOn,
} from "@/features/program/carriedLifts";
import { loadsTheLegs } from "@/features/program/easierToday";
import {
  lastRaceWas,
  legFreeSessionLine,
  legsAtHalf,
  legsComingBack,
  usualWeightLine,
} from "@/features/program/afterRace";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { isDemandingScheduledRun, isLongScheduledRun } from "@/lib/runSpacing";
import { RUN_TEMPLATES, isScheduledRaceRunDay } from "@/lib/workoutTemplates";
import { formatWeekdayDayMonth } from "@/utils/formatters";
import type {
  Experience,
  PrimaryGoal,
  ProgramState,
  WorkoutDay,
} from "@/features/program/programTypes";
import { blockWeekOf } from "@/features/program/trainingBlock";

export type LiftPurposeProgramme = Partial<
  Pick<
    ProgramState,
    | "weekNumber"
    | "currentPhase"
    | "primaryGoal"
    | "trainingBlock"
    | "workouts"
    | "runPlan"
    | "raceWeek"
    | "raceRun"
    | "runDays"
    | "settings"
  >
>;

/** What a session built for each focus asks of the lifting. */
export const FOCUS_PURPOSE: Record<PrimaryGoal, string> = {
  strength:
    "This session is built for strength: heavier main lifts for lower reps.",
  /* No rep claim (Lift8 (3)): a heavier day's main lifts sit at 4–8, and
     the heavier and lighter days are not named (N9), so "higher reps" was
     false over half the week. The weekly sets hold on every day. */
  hypertrophy:
    "This session is built for muscle growth: more weekly sets for each muscle.",
  fat_loss:
    "This session is built to keep your strength and muscle while you lose fat.",
  general:
    "This session is built for general fitness: a balanced mix of reps and sets.",
  running:
    "This session is built to support your running: heavy main lifts and fewer sets, so the lifting doesn’t compete with your runs.",
};

const NUMBER_WORDS = ["no", "one", "two", "three", "four"];

function count(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

/** Weeks a lighter week comes after, read from the engine's cadence. */
function buildWeeks(): number {
  let week = 1;
  while (!generateWeekPrescription(week).deload) week += 1;
  return week - 1;
}

export const LIGHTER_WEEK =
  "This is a lighter week, with fewer sets at the same weights, so the fatigue of recent weeks can clear.";

/* Lift4 (10): the race's final weeks, each a lighter week for its own
   reason. */
export const RACE_TAPER =
  "Fewer sets this week, at the same weights, so you start the race fresh.";

/* The same week with the race close behind it (`layBeforeRace`): a session
   whose leg lifts are light, and one that has none on those days. */
export const RACE_TAPER_LIGHT_LEGS =
  "Fewer sets this week so you start the race fresh, and this session’s leg lifts are at about half weight because the race is close.";
export const RACE_TAPER_OTHER_DAY =
  "Fewer sets this week, so you start the race fresh.";

/** The same week while the session's leg lifts are still on the way back from
 *  the race before (`legsComingBack`): they are not at the same weights. */
export const RACE_TAPER_LEGS_BACK =
  "Fewer sets this week so you start the race fresh, with your leg lifts a little lighter after your last race.";

export const RACE_WEEK =
  "This is race week: one short session, with nothing heavy for your legs.";

export const RACE_AFTER =
  "This is a lighter week after your race, with fewer sets while you recover.";

/** The same week before the race is logged, when the plan knows only that its
 *  day has passed. */
export const RACE_DAY_AFTER =
  "This is a lighter week after your race day, with fewer sets.";

/** And once the plan says the race wasn't run (`lastRaceWas`). */
export const RACE_NOT_RUN = "This is a lighter week, with fewer sets.";

const AFTER_LINE = {
  run: RACE_AFTER,
  past: RACE_DAY_AFTER,
  "not-run": RACE_NOT_RUN,
} as const;

/* The second week after a marathon or an ultra (`legsBackIn`). */
export const RACE_LEGS_BACK =
  "Your leg lifts start lighter after your race, with one set fewer this week, and climb back from there.";

/** The weeks after that, until each is back where it was: leg lifts at 65 kg
 *  that had been 100 had no word of why (25 December 2026). */
export const RACE_LEGS_CLIMBING =
  "Your leg lifts are still climbing back after your race.";

/** Lift4 (10): a leg session the day before a long run or a key session,
 *  and (Run27 (19)) an ultra's back-to-back run. */
export const legsBefore = (run: string) =>
  `Your ${run} is the next day, and heavy leg work can leave your legs tired for it.`;

/* Lift4 (10): a build week's leg trim, on for everyone with a race until
   they turn it off (Eng1 call 4). */
export const RACE_BUILD_LEGS =
  "Your leg lifts have fewer sets in the build-up to your race. Change it in Run plan.";

/** The run the day after a session, when it is a long run or a key
 *  session (`isDemandingScheduledRun`), or (Run27 (19)) an ultra's
 *  back-to-back run, which the lifting treats as a long run
 *  (`isLongScheduledRun`), named as the note below names it. The plan
 *  leaves a leg session before one where it is: the person decides (Lift4
 *  (10)). */
function demandingRunNextDay(
  programme: LiftPurposeProgramme,
  date: string
): string | null {
  const day = parseLocalDate(date);
  if (Number.isNaN(day.getTime())) return null;
  const next = localDateString(addLocalDays(day, 1));
  const run = programme.runDays?.find(
    (rd) =>
      rd.date === next &&
      (isDemandingScheduledRun(rd) || isLongScheduledRun(rd))
  );
  if (!run) return null;
  if (isScheduledRaceRunDay(run)) return "race";
  const effective = RUN_TEMPLATES.find(
    (template) => template.id === (run.userOverride || run.templateId)
  );
  if (effective?.config.backToBack) return "back-to-back run";
  const type =
    RUN_TEMPLATES.find((template) => template.id === run.userOverride)?.type ??
    run.type;
  return type === "long"
    ? "long run"
    : type === "tempo"
      ? "tempo run"
      : type === "intervals"
        ? "interval session"
        : "hard run";
}

/** Whether the race build's trim took sets off one of the day's leg lifts
 *  (a lift of two sets keeps them). */
function legsTrimmed(day: Partial<Pick<WorkoutDay, "exercises">>): boolean {
  return (day.exercises ?? []).some(
    (ex) =>
      loadsTheLegs(ex) && ex.baseSets !== undefined && ex.sets < ex.baseSets
  );
}

/** The weeks before race week: every weight is the plan's, unless a race
 *  early in the next week has the leg lifts of its last days light. */
function raceTaperLine(
  programme: LiftPurposeProgramme,
  day: Partial<Pick<WorkoutDay, "exercises">>
): string {
  if (legsAtHalf(programme, day)) return RACE_TAPER_LIGHT_LEGS;
  if (legsComingBack(day)) return RACE_TAPER_LEGS_BACK;
  return programme.workouts?.some((d) => legsAtHalf(programme, d))
    ? RACE_TAPER_OTHER_DAY
    : RACE_TAPER;
}

/** Race week's last day to lift: three days before the race. */
function raceWeekCutoff(targetDate: string | undefined): string | null {
  if (!targetDate) return null;
  const race = parseLocalDate(targetDate);
  return Number.isNaN(race.getTime())
    ? null
    : formatWeekdayDayMonth(addLocalDays(race, -3));
}

export const LAST_FULL_WEEK =
  "This is the last full week before a lighter one, planned for next week.";

export const CYCLE = `Your plan builds for ${count(buildWeeks())} weeks, then a lighter week follows.`;

export const RACE_CYCLE =
  "Your lighter weeks fall on your run plan’s easier weeks.";

/** Whether a later week of the race block is one of the run plan's
 *  step-back weeks. */
function stepBackAhead(race: RaceBlockWeek): boolean {
  for (let w = race.weekIndex + 1; w < race.totalWeeks; w++) {
    if (isRunStepBackWeek(w, race.totalWeeks, race.distance)) return true;
  }
  return false;
}

/** What a full week says of the lighter weeks to come: that the next week
 *  is one, or how they come, or nothing on the week the calendar marks as
 *  one that came full. */
function lighterWeeksAhead(
  programme: LiftPurposeProgramme,
  week: number
): string | null {
  const race = raceBlockWeek(programme.runPlan);
  if (race) {
    const { weekIndex, totalWeeks, distance } = race;
    if (
      weekIndex + 1 < totalWeeks &&
      isRunStepBackWeek(weekIndex + 1, totalWeeks, distance)
    ) {
      return LAST_FULL_WEEK;
    }
    return stepBackAhead(race) &&
      !isRunStepBackWeek(weekIndex, totalWeeks, distance)
      ? RACE_CYCLE
      : null;
  }
  if (generateWeekPrescription(week + 1).deload) return LAST_FULL_WEEK;
  return generateWeekPrescription(week).deload ? null : CYCLE;
}

/**
 * @param date the day's local YYYY-MM-DD — the date the session falls on
 *   where the surface has one, today on Train's split-ordered lift tab.
 * @param experience the person's level, which with the plan's day count
 *   decides whether the calendar brings lighter weeks at all
 *   (`lighterWeeksScheduled`).
 */
export function liftSessionPurpose(
  programme: LiftPurposeProgramme | null | undefined,
  day:
    | (Pick<WorkoutDay, "isCustom"> & Partial<Pick<WorkoutDay, "exercises">>)
    | null
    | undefined,
  date: string,
  experience?: Experience
): string | null {
  const week = programme?.weekNumber;
  if (!programme || !day || week === undefined) return null;
  if (!Number.isInteger(week) || week < 1) return null;

  const block = programme.trainingBlock;
  const blockWeek = block ? blockWeekOf(block, date) : null;
  if (
    legCaution(programme.runPlan?.pause?.kind) &&
    day.exercises?.some(legWork)
  )
    return "Leg work is lighter while you ease back into running. Skip any movement that hurts. Your usual targets are saved.";
  const sentences: string[] = [];
  // A leg lift added to a race's lighter week is at its usual weight.
  const heavyLegs = usualWeightLine(programme, day);

  // On the Monday Sunday's long run is done on (`withLegsBesideCarried`).
  const beside = isCarriedOn(programme, date)
    ? besideCarriedNote(day, programme)
    : null;
  if (beside)
    sentences.push(`${beside} Your usual weights are back next time.`);

  if (programme.currentPhase === "deload") {
    const raceWeek = programme.raceWeek;
    if (raceWeek === "race") {
      sentences.push(RACE_WEEK);
      const cutoff = raceWeekCutoff(programme.runPlan?.raceGoal?.targetDate);
      sentences.push(
        cutoff
          ? `Lift by ${cutoff}, three days before the race.`
          : "Lift at least three days before the race."
      );
      // The week's other sessions stay at their own weights, and are skipped.
      if (heavyLegs && legsAtHalf(programme, day)) sentences.push(heavyLegs);
    } else {
      sentences.push(
        raceWeek === "taper"
          ? raceTaperLine(programme, day)
          : raceWeek === "after"
            ? AFTER_LINE[lastRaceWas(programme)]
            : LIGHTER_WEEK
      );
      // One added by hand to a session with light legs is not, until the week
      // is next laid from today (`relaidBeforeRace`).
      const legs =
        raceWeek === "after"
          ? legFreeSessionLine(programme, day, date)
          : raceWeek === "taper" && legsAtHalf(programme, day)
            ? heavyLegs
            : null;
      if (legs) sentences.push(legs);
    }
  } else {
    if (!day.isCustom) {
      const focus =
        (block?.owned && blockWeek !== null
          ? block.focus
          : programme.primaryGoal) ?? "general";
      sentences.push(FOCUS_PURPOSE[focus] ?? FOCUS_PURPOSE.general);
    }
    if (programme.raceWeek === "build" && legsTrimmed(day)) {
      sentences.push(RACE_BUILD_LEGS);
    }
    if (programme.raceWeek === "back" && legsTrimmed(day)) {
      sentences.push(RACE_LEGS_BACK);
      if (heavyLegs) sentences.push(heavyLegs);
    } else if (legsComingBack(day)) {
      sentences.push(RACE_LEGS_CLIMBING);
    }
    if (lighterWeeksScheduled(experience, programme.workouts?.length ?? 0)) {
      const ahead = lighterWeeksAhead(programme, week);
      if (ahead) sentences.push(ahead);
    }
  }
  // Heavy legs the day before a long run or a key session stay the
  // person's choice: said once, here, and nothing moves (Lift4 (10)). Not in
  // race week, nor where the days before or after a race have the leg lifts
  // at half weight, nor beside Sunday's long run: none has anything heavy for
  // the legs.
  if (
    !beside &&
    programme.raceWeek !== "race" &&
    !(
      (programme.raceWeek === "after" || programme.raceWeek === "taper") &&
      legsAtHalf(programme, day) &&
      !heavyLegs
    ) &&
    (day.exercises ?? []).some(loadsTheLegs)
  ) {
    const run = demandingRunNextDay(programme, date);
    if (run) sentences.push(legsBefore(run));
  }
  return sentences.length > 0 ? sentences.join(" ") : null;
}
