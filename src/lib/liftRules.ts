/**
 * The plan's rules, on the sheet behind Train's ⓘ and "Why this session"
 * (Lift4 (3)): each one a thing the engine does, in the words a person
 * reads, and only the ones that apply to them. The numbers come from the
 * engine's own constants, so the sheet cannot promise what the plan does
 * not do.
 *
 * Owner call (4): a lift stuck inside its range gets nothing said; the
 * sheet carries "Stuck on a lift? A variation often gets it moving."
 */
import { lightLegDays } from "@/features/program/beforeRace";
import {
  AUTOMATIC_STEP_SHARE,
  BARBELL_STEP_KG,
  LOWERED_SHARE,
  MISSES_BEFORE_LOWERING,
  SMALL_PLATES_STEP_KG,
  BARBELL_STEP_LB,
  SMALL_PLATES_STEP_LB,
} from "@/features/program/loadSteps";
import {
  LIGHTER_WEEK_EVERY,
  lighterWeeksScheduled,
} from "@/features/program/weekPrescription";
import {
  EASE_BACK_SHARE,
  LONG_BREAK_DAYS,
  LONG_BREAK_EASE_BACK_SHARE,
  WELCOME_BACK_DAYS,
} from "@/features/program/liftLayoff";
import { RACE_REST_DAYS } from "@/features/program/raceRest";
import { legFreeDays } from "@/features/program/afterRace";
import type { Experience } from "@/features/program/programTypes";
import { liftUnitLabel, type LiftUnit } from "@/lib/liftLoad";
import type { LiftPurposeProgramme } from "@/lib/liftSessionPurpose";

export interface LiftRule {
  id: string;
  title: string;
  body: string;
}

export interface LiftRulesContext {
  experience?: Experience;
  /** The plan's lift days. */
  liftDays: number;
  /** "I have small plates". */
  smallPlates: boolean;
  /** Whether a race plan runs. */
  racing: boolean;
  /** The plan's kit (Lift18): its steps are 5 lb and 2.5 lb. Kg when
   *  absent. */
  unit?: LiftUnit;
}

const WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];

/** A barbell's step on this kit, and with small plates (Lift18). */
function plateSteps(unit: LiftUnit): { step: number; small: number } {
  return unit === "lbs"
    ? { step: BARBELL_STEP_LB, small: SMALL_PLATES_STEP_LB }
    : { step: BARBELL_STEP_KG, small: SMALL_PLATES_STEP_KG };
}

/**
 * The line under "I have small plates", in setup and in Programme settings:
 * the step it changes wherever plates go, a barbell's and a belt's on a
 * bodyweight lift (`loadGridFor`, Pgm8 L6), from the engine's own steps, in
 * the lifter's kit.
 */
export function smallPlatesHint(unit: LiftUnit): string {
  const { step, small } = plateSteps(unit);
  const label = liftUnitLabel(unit);
  return `Barbell lifts and weight on a belt go up ${small} ${label} at a time instead of ${step} ${label}.`;
}

const word = (n: number) => WORDS[n] ?? String(n);
const capitalised = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);
const percent = (share: number) => `${Math.round(share * 100)}%`;
const weeks = (days: number) => `${word(days / 7)} weeks`;
const ordinal = (n: number) => (n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

/** What the rules read from the person's plan and level. */
export function liftRulesContext(
  programme: LiftPurposeProgramme | null | undefined,
  experience: Experience | undefined
): LiftRulesContext {
  return {
    experience,
    liftDays: programme?.workouts?.length ?? 0,
    smallPlates: programme?.settings?.smallPlates === true,
    racing: programme?.runPlan?.mode === "race_prep",
    ...(programme?.settings?.loadUnit === "lbs"
      ? { unit: "lbs" as const }
      : {}),
  };
}

/**
 * When the plan's lighter weeks come, in the rules sheet's words: the
 * "Lighter weeks" rule without its last line (taking one from Train's
 * menu). Your plan says it under the plan's weeks.
 */
export function lighterWeeksLine(ctx: LiftRulesContext): string {
  const scheduled = lighterWeeksScheduled(ctx.experience, ctx.liftDays);
  return !scheduled
    ? ctx.experience === "intermediate" || ctx.experience === "advanced"
      ? `Your plan schedules none on ${word(ctx.liftDays)} lift ${ctx.liftDays === 1 ? "day" : "days"} a week.`
      : "Your plan schedules none while you’re new to lifting."
    : ctx.racing
      ? "Your lighter weeks fall on your run plan’s easier weeks, with fewer sets at the same weights."
      : `Every ${ordinal(LIGHTER_WEEK_EVERY)} week you train is lighter, with fewer sets at the same weights.`;
}

/** The rules that apply to this person, in the order the sheet shows them. */
/** The rules sheet's Adding weight, in its own first words: what setup's
 *  plan reveal says of how a lift climbs (DS12 call 3), so the two can
 *  never say different things. */
export const CLIMB_FIRST_LINE =
  "When every set hits its target, the weight goes up a step next time.";
export const BODYWEIGHT_CLIMB_LINE =
  "A bodyweight lift, such as pull-ups, climbs in reps instead.";

/** How a plan's lifts climb, said on setup's plan reveal: the rule's first
 *  line, and a range's reps first, or a bodyweight plan's reps alone. */
export function climbSummary(hasLoadedLifts: boolean): string {
  return hasLoadedLifts
    ? `${CLIMB_FIRST_LINE} On a range, such as 8–12 reps, the reps climb to the top first.`
    : "Every lift climbs in reps as you make them.";
}

export function liftRules(ctx: LiftRulesContext): LiftRule[] {
  const unit = ctx.unit ?? "kg";
  const steps = plateSteps(unit);
  const step = `${ctx.smallPlates ? steps.small : steps.step} ${liftUnitLabel(unit)}`;
  const takeOne = "You can take one any time from the ⋯ menu on Train.";
  const rules: LiftRule[] = [
    {
      id: "climb",
      title: "Adding weight",
      // Pgm8 L6: the plan follows the weight added to a bodyweight lift and
      // steps it a plate on a belt (`loadGridFor`), always taken.
      body: `${CLIMB_FIRST_LINE} Where the target is a range, such as 8–12 reps, the reps climb to the top first, then the weight goes up and the reps start again at the bottom. ${BODYWEIGHT_CLIMB_LINE} With weight added, on a belt or a vest, it goes up like any other lift, ${step} at a time.`,
    },
    {
      id: "steps",
      title: "How big a step is",
      body: `A step is ${step} on a barbell, the next pair of dumbbells, or the next weight on a machine. A step of more than ${percent(AUTOMATIC_STEP_SHARE)} of the weight is never taken for you: the range stretches instead, and your plan follows when you lift the heavier weight.`,
    },
    {
      id: "follow",
      title: "The weight you lift",
      body: "Your next session starts from the weight you lifted, heavier or lighter. Any number is one tap from changed.",
    },
    {
      id: "misses",
      title: "Missed reps",
      body: `Fewer reps in total than planned, at the planned weight, is a miss, and the weight stays. ${capitalised(word(MISSES_BEFORE_LOWERING))} misses in a row make the lift ${percent(LOWERED_SHARE)} lighter, and it climbs back a step a session to where it was. After a long or hard run the day before, a miss on a leg lift counts half.`,
    },
    {
      id: "lighter",
      title: "Lighter weeks",
      body: `${lighterWeeksLine(ctx)} ${takeOne}`,
    },
  ];
  if (ctx.racing) {
    rules.push({
      id: "race",
      title: "Your race",
      body: `The last two weeks before your race are lighter. Race week is one short session with nothing heavy for your legs, at least ${word(RACE_REST_DAYS + 1)} days before the race: the ${word(RACE_REST_DAYS)} days before it have no lifting. Leg lifts are at about half weight in the final ${word(lightLegDays("5k"))} days before a 5K or 10K, ${word(lightLegDays("half"))} before a half marathon and ${word(lightLegDays("marathon"))} before a marathon or longer. The week after is light, with nothing heavy for your legs for ${word(legFreeDays("half"))} days after a half marathon, or ${word(legFreeDays("marathon"))} after a marathon or longer. After a marathon or longer your leg lifts then start ${percent(EASE_BACK_SHARE)} lighter, and each session with every set inside its rep range closes half the gap to the weight you had before the race. Your leg lifts have a third fewer sets from the build weeks until those two lighter weeks, unless you turn that off in Run plan.`,
    });
  }
  rules.push(
    {
      id: "return",
      title: "Coming back after a break",
      body: `After ${weeks(WELCOME_BACK_DAYS)} or more away, Welcome back offers to ease you back in: ${percent(EASE_BACK_SHARE)} lighter, or ${percent(LONG_BREAK_EASE_BACK_SHARE)} after more than ${weeks(LONG_BREAK_DAYS)}, with a set fewer in your first week, then back up a step a session.`,
    },
    {
      id: "swap",
      title: "Swaps and skips",
      body: "Swap an exercise for today, or skip it, from its menu in a session. When you finish, you choose whether a swap stays in your plan.",
    },
    {
      id: "stuck",
      title: "Stuck on a lift?",
      body: "A variation often gets it moving.",
    }
  );
  return rules;
}
