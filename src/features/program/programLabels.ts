/**
 * Human-readable labels for the programme-shaping enums, as the onboarding
 * preview reads them back to the user ("Push / Pull / Legs", "Runs
 * 3x/week integrated"). Exhaustive switches: adding an enum member fails
 * the typecheck here until it has a label.
 *
 * programmeChanges.ts carries a second, deliberately different register
 * for the settings confirm modal.
 *
 * `goalLabel` is the exception: the goals have one set of names everywhere
 * (Lift4 (4)), the same as Train's and Settings' (`FOCUS_LABELS` in
 * trainingBlock.ts). They are read back on onboarding's own review screen,
 * over a choice the user made from `GOALS` in the same file — so a goal
 * picked as "Build muscle" summarised itself as "Hypertrophy focus".
 * `GOALS` takes its copy from here, which is why these read as the user's
 * own words rather than in the "… focus" register of their neighbours.
 */
import type {
  Equipment,
  Experience,
  PreferredSplit,
  PrimaryGoal,
} from "./programTypes";
import { toExperience } from "./experienceModel";

/** How often the user wants runs woven into the lifting week. Onboarding-only
 *  vocabulary (the programme itself stores runDays), so it lives beside its
 *  labels rather than in programTypes. */
export type RunFrequency = "regular" | "occasional" | "none" | "new";

export function splitLabel(s: PreferredSplit): string {
  switch (s) {
    case "full_body":
      return "Full Body";
    case "upper_lower":
      return "Upper / Lower";
    case "ppl":
      return "Push / Pull / Legs";
    case "bro_split":
      return "Bro Split";
    case "auto":
      return "Auto-assigned";
  }
}

export function goalLabel(g: PrimaryGoal): string {
  switch (g) {
    case "hypertrophy":
      return "Build muscle";
    case "strength":
      return "Get stronger";
    case "fat_loss":
      return "Lose fat";
    case "general":
      return "General fitness";
    case "running":
      return "Support my running";
  }
}

export function experienceLabel(e: Experience): string {
  switch (e) {
    case "beginner":
      return "Beginner";
    case "intermediate":
      return "Intermediate";
    case "advanced":
      return "Advanced";
  }
}

export function equipmentLabel(e: Equipment): string {
  switch (e) {
    case "full_gym":
      return "Full gym";
    case "home_gym":
      return "Home gym";
    case "minimal":
      return "Minimal";
    case "no_equipment":
      return "No equipment";
  }
}

/** Whether a setup takes the "A barbell and a rack" answer beside its kit
 *  (Lift4 (11)): a home gym or a minimal one. A full gym has a barbell, and
 *  with no equipment there is none. */
export function takesBarbellAtHome(equipment: string | undefined): boolean {
  return equipment === "home_gym" || equipment === "minimal";
}

/** Whether a setup takes "Small plates": every one with weights to load. */
export function takesSmallPlates(equipment: string | undefined): boolean {
  return equipment !== "no_equipment";
}

/** Whether a setup takes the "A pull-up bar" answer: a home gym, a
 *  minimal one, or no equipment, where a doorway bar is the one piece of
 *  kit many people own. A full gym has one. */
export function takesPullUpBar(equipment: string | undefined): boolean {
  return (
    equipment === "home_gym" ||
    equipment === "minimal" ||
    equipment === "no_equipment"
  );
}

/** The pull-up bar answer a setup starts from when the person chooses it:
 *  on for a home gym, whose setup has always had one, off for Minimal and
 *  for no equipment. */
export function pullUpBarWhenChosen(equipment: string | undefined): boolean {
  return equipment === "home_gym";
}

/**
 * Whether a plan may use a pull-up bar: the person's answer. Where they
 * haven't given one, a home gym or a minimal plan says yes (a home gym has
 * always had a bar, and a Minimal plan the person has keeps its pull-ups
 * until they say no, Pgm5) and no equipment says no. Every new answer is
 * written, so a missing one is an older plan's.
 */
export function hasPullUpBar(
  equipment: string | undefined,
  answer: boolean | undefined
): boolean {
  if (equipment === "no_equipment") return answer === true;
  if (!takesPullUpBar(equipment)) return true;
  return answer ?? true;
}

/** How many pull-ups a person says they can do (H5): none, 1 to 4, or 5 or
 *  more. Unanswered, the plan goes by level, as it did before the
 *  question. */
export type PullUps = 0 | 1 | 5;

export const PULL_UPS_OPTIONS: readonly { value: PullUps; label: string }[] = [
  { value: 0, label: "None" },
  { value: 1, label: "1 to 4" },
  { value: 5, label: "5 or more" },
];

/** Whether an answer is under the five pull-ups a plan's own sets start
 *  from (its lowest range is 4 to 6). A Tropos heuristic. */
export function underFivePullUps(pullUps: PullUps | undefined): boolean {
  return pullUps !== undefined && pullUps < 5;
}

/**
 * Whether the answer changes a person's plan, so the question is asked: with
 * a bar, past beginner level. A beginner's plan has no pull-ups at any
 * answer, except on the floor, where the bar is the one thing to pull on.
 */
export function asksPullUps(
  equipment: string | undefined,
  pullUpBar: boolean | undefined,
  experience: string | undefined
): boolean {
  return (
    hasPullUpBar(equipment, pullUpBar) &&
    (equipment === "no_equipment" || toExperience(experience) !== "beginner")
  );
}

/**
 * Whether a plan has nothing to pull with: no equipment, and no pull-up bar
 * a person at their level is given. A beginner with only a bar has none
 * either: pull-ups and chin-ups aren't a beginner's (the bodyweight-floor
 * rule, `experienceModel.ts`), and the floor has no row. Its back work is
 * the superman hold, and setup says so under the bar switch
 * (`noEquipmentPullNote`). One who has said how many pull-ups they can do
 * has a pull: the full one, or the step below it (H5).
 */
export function plansNoPull(
  equipment: string | undefined,
  answer: boolean | undefined,
  experience: string | undefined,
  pullUps?: PullUps
): boolean {
  if (equipment !== "no_equipment") return false;
  return (
    !hasPullUpBar(equipment, answer) ||
    (toExperience(experience) === "beginner" && pullUps === undefined)
  );
}

/**
 * Whether a setup builds no Pull day: no equipment, with or without a
 * doorway bar (Lift4 (11), the owner's answer to its print). Five or six
 * days run upper / lower twice and full-body days (`chooseSplit`); with a
 * bar, its pull-ups, chin-ups and hanging leg raise go on the upper and
 * full-body days. A bar's three lifts can't fill two Pull days: printed,
 * the second was the superman hold and pull-ups, two lifts in 15 minutes.
 */
export function buildsNoPullDay(equipment: string | undefined): boolean {
  return equipment === "no_equipment";
}
