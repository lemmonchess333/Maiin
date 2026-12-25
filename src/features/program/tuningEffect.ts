/**
 * B8: what each of Pgm6's choices, how long the long runs get and how much
 * faster running a week holds, does to this person's own plan.
 *
 * A choice is built and set beside the plan at Standard, week for week. One
 * that changes no week is shown as off with the reason: Harder changed
 * nothing for a regular runner on five days or more, whose plan held two
 * sessions a week already, and Bigger changed no marathon.
 *
 * The words are read from the weeks built, never from the setting's name, so
 * a line can't promise a session the plan doesn't hold.
 */
import { parseLocalDate } from "@/lib/dateHelpers";
import { isTimedLongRun } from "@/lib/returnRunWhy";
import { RUN_TEMPLATES, isTimeTrialTemplateId } from "@/lib/workoutTemplates";
import { formatDayMonth, formatDuration } from "@/utils/formatters";
import type { ScheduledRunDay } from "./programTypes";
import { longRunKmHeld } from "./runningBaseline";
import type {
  RunDifficultyPreset,
  RunTuning,
  RunVolumePreset,
} from "./runScheduler";

type Weeks = readonly (readonly ScheduledRunDay[])[];

export interface TuningChoice {
  /** What the plan holds with this choice; null where there is nothing to
   *  say of it. */
  holds: string | null;
  /** Why the choice is off: it would change no week of this plan. Null for
   *  one that is offered, and always for Standard. */
  off: string | null;
}

export interface TuningEffect {
  volume: Record<RunVolumePreset, TuningChoice>;
  difficulty: Record<RunDifficultyPreset, TuningChoice>;
}

export interface TuningEffectInput {
  /** The choices as they stand: each knob is weighed with the other where
   *  the person has it. */
  tuning: RunTuning;
  /** The plan's weeks from this one, race week left out, at a tuning. */
  weeksAt: (tuning: RunTuning) => Weeks;
  hasRaceDate: boolean;
  /** A race with too few weeks, whose plan holds its faster running down. */
  shortRunway: boolean;
  /** B7: Keep fit from a regular runner's own week, which holds the long run
   *  near the one they gave (`keepFitLongRungs`). */
  keepsLongRun?: boolean;
  /** Run days a week, as chosen. */
  runDays: number;
  /** A long run's kilometres in the reader's unit ("24 km"). */
  distance: (km: number) => string;
}

/** A run at a faster pace: a tempo, repeats, a light session, a time trial or
 *  the easy run that offers one, or a long run with blocks at race pace. */
const isFaster = (run: ScheduledRunDay): boolean =>
  run.type === "tempo" ||
  run.type === "intervals" ||
  run.trainingBasis?.reason === "trialOffer" ||
  !!RUN_TEMPLATES.find((t) => t.id === run.templateId)?.config.racePaceBlocks;

const templateOf = (run: ScheduledRunDay) => run.userOverride ?? run.templateId;

const fasterRuns = (weeks: Weeks): number =>
  weeks.reduce((sum, week) => sum + week.filter(isFaster).length, 0);

/** The minutes a week's faster runs take, by the catalogue's own durations. */
const fasterMinutes = (week: readonly ScheduledRunDay[] = []): number =>
  week
    .filter(isFaster)
    .reduce(
      (sum, run) =>
        sum +
        (RUN_TEMPLATES.find((t) => t.id === templateOf(run))
          ?.estimatedDuration ?? 0),
      0
    );

/** The longest long run of these runs: in minutes where the plan has its long
 *  runs by time, while no pace is known (C1) or in time on feet (Run26 (2)),
 *  else in kilometres. A run by time is told in no distance: setup and Train
 *  give the same run in minutes. */
function longestOf(runs: readonly ScheduledRunDay[]) {
  const longest = { minutes: 0, km: 0 };
  for (const run of runs) {
    const held = RUN_TEMPLATES.find((t) => t.id === templateOf(run));
    if (isTimedLongRun(run) || (run.type === "long" && held?.config.timeOnFeet))
      longest.minutes = Math.max(longest.minutes, held?.estimatedDuration ?? 0);
    else longest.km = Math.max(longest.km, longRunKmHeld(run));
  }
  return longest;
}

/** "Longest run 24 km", "Longest run 1 h 45 min"; and beside a Standard that
 *  reaches the same one, the weeks whose long run differs. Null with none. */
function longestRunLine(
  weeks: Weeks,
  plain: Weeks,
  distance: (km: number) => string
): string | null {
  const reads = (of: Weeks) => {
    const { minutes, km } = longestOf(of.flat());
    return minutes > 0
      ? formatDuration(minutes * 60)
      : km > 0
        ? distance(km)
        : null;
  };
  const longest = reads(weeks);
  if (!longest) return null;
  if (longest !== reads(plain)) return `Longest run ${longest}`;
  const size = (week: readonly ScheduledRunDay[] = []) => {
    const { minutes, km } = longestOf(week);
    return minutes || km;
  };
  const longer = weeks.filter((week, i) => size(week) > size(plain[i])).length;
  const shorter = weeks.filter((week, i) => size(week) < size(plain[i])).length;
  return `Longest run ${longest}${
    longer > shorter
      ? `, longer in ${count(longer, "week")}`
      : shorter > longer
        ? `, shorter in ${count(shorter, "week")}`
        : ""
  }`;
}

/** The share of a plan's weeks that hold `count` faster runs or more. */
const weeksHolding = (weeks: Weeks, count: number): number =>
  weeks.length
    ? weeks.filter((week) => week.filter(isFaster).length >= count).length /
      weeks.length
    : 0;

/* What a share of the weeks reads as. A base week and a taper week hold one
   session in every plan, so a plan of two a week holds two in its build, which
   is over two fifths of it; a plan with no race date steps back one week in
   four. Tropos heuristics, for the words alone. */
const TWO_A_WEEK = 0.4;
const ONE_A_WEEK = 0.7;
const EVERY_OTHER_WEEK = 0.4;

/** A plan whose faster runs start in its third week or later says when; and
 *  one with fewer weeks than this left by then has no rate to tell, only a
 *  count. */
const STARTS_LATER = 2;
const WEEKS_FOR_A_RATE = 4;

/** Where a plan's faster runs start, when that is not in its first weeks. */
function startsLater(weeks: Weeks): number {
  const first = weeks.findIndex((week) => week.some(isFaster));
  return first >= STARTS_LATER ? first : 0;
}

export type FasterRuns = "two" | "one" | "everyOther" | "few" | "none";

/** How many faster runs a week a plan holds, as a person would say it: from
 *  the week they start, since easy opening weeks made one a week read as one
 *  every other week. */
export function fasterRunsAWeek(weeks: Weeks): FasterRuns {
  if (fasterRuns(weeks) === 0) return "none";
  const opening = startsLater(weeks);
  const from = weeks.slice(opening);
  if (opening > 0 && from.length < WEEKS_FOR_A_RATE) return "few";
  if (weeksHolding(from, 2) >= TWO_A_WEEK) return "two";
  const held = weeksHolding(from, 1);
  return held >= ONE_A_WEEK
    ? "one"
    : held >= EVERY_OTHER_WEEK
      ? "everyOther"
      : "few";
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function fasterRunsLine(weeks: Weeks): string {
  const held = fasterRunsAWeek(weeks);
  // The week by its date, as Train's weeks ahead name it: this may not be the
  // plan's first.
  const monday = weeks[startsLater(weeks)]?.[0]?.weekKey;
  const from =
    startsLater(weeks) > 0 && monday
      ? ` from ${formatDayMonth(parseLocalDate(monday)).replace(" ", "\u00a0")}`
      : "";
  return held === "two"
    ? `2 faster runs a week${from}`
    : held === "one"
      ? `1 faster run a week${from}`
      : held === "everyOther"
        ? `1 faster run every other week${from}`
        : held === "few"
          ? `${count(fasterRuns(weeks), "faster run")} in the next ${count(weeks.length, "week")}`
          : "No faster runs";
}

const holdsTrial = (weeks: Weeks) =>
  weeks.some((week) =>
    week.some((run) => isTimeTrialTemplateId(run.templateId))
  );

/** How many weeks differ between two builds of a plan: in any run, or in the
 *  runs `of` picks out, whichever day they fall on. */
export function weeksChanged(
  a: Weeks,
  b: Weeks,
  of?: (run: ScheduledRunDay) => boolean
): number {
  const read = (week: readonly ScheduledRunDay[] = []) =>
    (of
      ? week.filter(of).map(templateOf)
      : week.map((run) => `${run.dayIndex}:${templateOf(run)}`)
    )
      .sort()
      .join(" ");
  return Array.from({ length: Math.max(a.length, b.length) }).filter(
    (_, i) => read(a[i]) !== read(b[i])
  ).length;
}

/** What a choice changes that its count of faster runs a week doesn't say. */
function beside(
  weeks: Weeks,
  plain: Weeks,
  choice: "gentler" | "harder"
): string {
  if (choice === "gentler" && holdsTrial(plain) && !holdsTrial(weeks))
    return ", no time trial";
  if (fasterRunsLine(weeks) !== fasterRunsLine(plain)) return "";
  const more = fasterRuns(weeks) - fasterRuns(plain);
  if (more !== 0)
    return `, ${Math.abs(more)} ${more > 0 ? "more" : "fewer"} in all`;
  const moved = weeks.filter((week, i) =>
    choice === "harder"
      ? fasterMinutes(week) > fasterMinutes(plain[i])
      : fasterMinutes(week) < fasterMinutes(plain[i])
  ).length;
  return moved > 0
    ? `, ${choice === "harder" ? "longer" : "shorter"} in ${count(moved, "week")}`
    : "";
}

function harderIsOff(input: TuningEffectInput, standard: Weeks): string {
  const held = fasterRunsAWeek(standard);
  if (held === "none" && !input.shortRunway)
    return "Your plan is easy running for now.";
  if (!input.hasRaceDate)
    return "With no race date, a week holds one faster run at most.";
  if (input.shortRunway)
    return "This close to the race, the plan holds faster running down.";
  if (held === "two")
    return "Your plan already holds two hard sessions a week.";
  if (input.runDays <= 3)
    return `${input.runDays === 3 ? "Three" : "Two"} run days have room for one faster run. Four have room for two.`;
  return "Your week has room for one faster run for now.";
}

function gentlerIsOff(input: TuningEffectInput): string {
  return input.shortRunway
    ? "This close to the race, faster running is already held down."
    : "Your faster runs are already as few as Gentler has.";
}

function biggerIsOff(input: TuningEffectInput, standard: Weeks): string {
  if (
    standard.some((week) =>
      week.some((run) => run.type === "long" && run.timeLimit)
    )
  )
    return "Your time limit sets your longest run.";
  if (input.keepsLongRun)
    return "Keep fit holds your long run near the one you started from.";
  return input.shortRunway
    ? "There’s no time before the race to build the long run further."
    : "Your long run is already at its longest.";
}

/** What each choice does to the plan (see the file's note). */
export function tuningEffectOf(input: TuningEffectInput): TuningEffect {
  const { tuning, weeksAt } = input;
  const built = new Map<string, Weeks>();
  const at = (change: Partial<RunTuning>): Weeks => {
    const asked = { ...tuning, ...change };
    const key = `${asked.volume} ${asked.difficulty}`;
    const weeks = built.get(key) ?? weeksAt(asked);
    built.set(key, weeks);
    return weeks;
  };

  const plainVolume = at({ volume: "standard" });
  const volume = (
    choice: RunVolumePreset,
    whyOff: () => string
  ): TuningChoice => {
    const weeks = at({ volume: choice });
    const longest = longestRunLine(weeks, plainVolume, input.distance);
    const same = weeksChanged(weeks, plainVolume) === 0;
    return {
      holds: longest && `${longest}.`,
      off: choice !== "standard" && same ? whyOff() : null,
    };
  };

  const plain = at({ difficulty: "standard" });
  const difficulty = (
    choice: RunDifficultyPreset,
    whyOff: () => string
  ): TuningChoice => {
    const weeks = at({ difficulty: choice });
    // A plan that waits for longer runs, or for a race to be recovered from,
    // has no faster runs yet: "No faster runs" read as if it never would, and
    // Gentler, which its later weeks will heed, could not be kept.
    if (!input.shortRunway && fasterRunsAWeek(plain) === "none")
      return {
        holds: "Easy running for now.",
        off: choice === "harder" ? harderIsOff(input, plain) : null,
      };
    if (choice === "standard")
      return { holds: `${fasterRunsLine(weeks)}.`, off: null };
    // Its faster runs, not a week whose easy runs alone moved; and a Harder
    // that holds no more of them, in number or in minutes, is none.
    const total = (of: Weeks) =>
      of.reduce((sum, week) => sum + fasterMinutes(week), 0);
    const more = fasterRuns(weeks) - fasterRuns(plain);
    const does =
      weeksChanged(weeks, plain, isFaster) > 0 &&
      (choice === "gentler" ||
        more > 0 ||
        (more === 0 && total(weeks) > total(plain)));
    return {
      holds: `${fasterRunsLine(weeks)}${beside(weeks, plain, choice)}.`,
      off: does ? null : whyOff(),
    };
  };

  return {
    volume: {
      lighter: volume(
        "lighter",
        () => "Your long runs are already as short as Lighter has them."
      ),
      standard: volume("standard", () => ""),
      bigger: volume("bigger", () => biggerIsOff(input, plainVolume)),
    },
    difficulty: {
      gentler: difficulty("gentler", () => gentlerIsOff(input)),
      standard: difficulty("standard", () => ""),
      harder: difficulty("harder", () => harderIsOff(input, plain)),
    },
  };
}
