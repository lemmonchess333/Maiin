/**
 * How much hard running a session asks of this runner (B1).
 *
 * A session sized in distance is a different session at a different pace:
 * 6 × 1 km is 23 hard minutes for a 20-minute 5K and 38 for a 33-minute
 * one, about 75 minutes with its warm-up and rests, longer than the week's
 * long run. So a runner whose kilometre repeat takes over five minutes is
 * given the same kind of work by time, and an all-out trial of 3 km in
 * place of 5.
 *
 * Interval work is 3 to 5 minutes a repeat and 12 to 20 minutes in all
 * (Daniels, as quoted in `docs/training-engine-2026-10/running-evidence.md`,
 * "Interval (VO2max): work sizing"). Which session stands in for which, and
 * the pace the trial changes at, are Tropos heuristics.
 *
 * With no pace known, every session stands as the library has it.
 */
import { plannedRepeatPace } from "@/lib/intervalRest";
import {
  intervalPaceFromEasyPace,
  raceTimeAtVdot,
  vdotFromIntervalPace,
} from "@/lib/runPaces";
import { RUN_TEMPLATES, type RunTemplate } from "@/lib/workoutTemplates";
import { limitMinutes, plannedRunMinutes } from "./runTimeLimits";

/** The longest a repeat runs, and the pace of a kilometre repeat past which
 *  a runner's sessions go by time: a 5K of about 26 minutes. */
const LONGEST_REPEAT_SECONDS = 300;

/** The 5K time past which an all-out trial is 3 km, so it stays under about
 *  20 minutes. A Tropos heuristic. */
const SHORT_TRIAL_5K_SECONDS = 30 * 60;

/** A plan holds the easy pace in whole seconds, and the interval pace read
 *  back from it can be a second slow, and the 5K six: without the slack a
 *  26:00 runner's repeats read as over five minutes. */
const PACE_ROUNDING_SECONDS = 2;
const TRIAL_ROUNDING_SECONDS = 10;

/**
 * The session by time that does a distance session's work. A 10K's 2 km
 * repeats are longer than any interval past 10 minutes each, and 10K pace is
 * about threshold for someone an hour or more over 10 km, so they become
 * cruise intervals; its taper's 1 km repeats, two 10-minute blocks. The 1 km
 * repeats do not take the timed ladder's own rungs: a half's and a
 * marathon's build hold that ladder in a turn of its own.
 */
const BY_TIME: Readonly<Record<string, string>> = {
  "4x1k": "4x4min",
  "5x1k": "5x4min",
  "6x1k": "5x4min",
  "5k_pace_4x800": "5x3min",
  "5k_pace_5x800": "4x4min",
  "5k_pace_6x800": "5x4min",
  "10k_pace_3x2k": "cruise_3x8",
  "10k_pace_4x2k": "cruise_3x10",
  sharpener_10k: "sharpener_half",
};

/** Whether a runner's kilometre repeat takes over five minutes. */
const repeatsGoByTime = (
  intervalPaceSPerKm: number | null | undefined
): boolean =>
  !!intervalPaceSPerKm &&
  intervalPaceSPerKm > LONGEST_REPEAT_SECONDS + PACE_ROUNDING_SECONDS;

/**
 * The session a runner of this interval pace is given in place of
 * `templateId`: the one by time where their kilometre repeat, and this
 * session's own, run past five minutes, the 3 km trial where their 5K is
 * over 30 minutes, and itself otherwise.
 */
export function rungForPace(
  templateId: string,
  intervalPaceSPerKm: number | null | undefined
): string {
  if (!intervalPaceSPerKm || !(intervalPaceSPerKm > 0)) return templateId;
  if (templateId === "time_trial_5k") {
    const vdot = vdotFromIntervalPace(intervalPaceSPerKm);
    return vdot > 0 &&
      raceTimeAtVdot(vdot, 5000) >
        SHORT_TRIAL_5K_SECONDS + TRIAL_ROUNDING_SECONDS
      ? "time_trial_3k"
      : templateId;
  }
  const byTime = BY_TIME[templateId];
  if (!byTime || !repeatsGoByTime(intervalPaceSPerKm)) return templateId;
  const template = RUN_TEMPLATES.find((t) => t.id === templateId);
  const metres = template?.config.intervals?.workDistance;
  const pace = template && plannedRepeatPace(template, intervalPaceSPerKm);
  return metres && pace && (metres / 1000) * pace > LONGEST_REPEAT_SECONDS
    ? byTime
    : templateId;
}

/** What the last easy pace asked reads as. A plan weighs the same few
 *  sessions thousands of times at one pace, and each reading solves the
 *  runner's paces again. */
let lastRead: {
  pace: number | null;
  byTime: boolean;
  minutes: Map<string, number>;
} = { pace: null, byTime: false, minutes: new Map() };
function readAt(easyPaceSPerKm: number | null | undefined): typeof lastRead {
  const pace = easyPaceSPerKm ?? null;
  if (pace !== lastRead.pace)
    lastRead = {
      pace,
      byTime: repeatsGoByTime(intervalPaceFromEasyPace(pace)),
      minutes: new Map(),
    };
  return lastRead;
}

/**
 * Whether a fit that shortens a session may give this runner `template`:
 * not repeats by distance at the interval band once theirs go by time. The
 * catalogue's 4 × 1 km is a minute shorter than 6 × 2 minutes at a quick
 * runner's pace, and 20 minutes longer at a 33-minute 5K's.
 */
export function fitsPace(
  template: Pick<RunTemplate, "type" | "config">,
  easyPaceSPerKm: number | null | undefined
): boolean {
  const { intervals, repeatsAt } = template.config;
  return (
    template.type !== "intervals" ||
    !intervals?.workDistance ||
    !!repeatsAt ||
    !readAt(easyPaceSPerKm).byTime
  );
}

/** A plan's sessions as this runner is given them. */
export interface SessionDose<Ladders> {
  /** Each family's sessions, rung for rung. */
  ladders: Ladders;
  /** A session that is on no ladder: a trial, a taper's sharpener. */
  sized: (templateId: string) => string;
}

/**
 * The library sized for a runner, from the easy pace the plan is sized at
 * (`intervalPaceFromEasyPace`). It sizes a session and sets no target: the
 * paces a run is given stay a confirmed benchmark's (RUN-EV-08).
 */
export function sessionDoseFor<
  Ladders extends Readonly<Record<string, readonly string[]>>,
>(
  ladders: Ladders,
  easyPaceSPerKm: number | null | undefined
): SessionDose<{ readonly [F in keyof Ladders]: readonly string[] }> {
  const pace = intervalPaceFromEasyPace(easyPaceSPerKm);
  const sized = (templateId: string) => rungForPace(templateId, pace);
  return {
    ladders: Object.fromEntries(
      Object.entries(ladders).map(([family, ids]) => [family, ids.map(sized)])
    ) as { [F in keyof Ladders]: string[] },
    sized,
  };
}

/**
 * The minutes a session adds to its week, for the holds that weigh one (the
 * week held to 15% over the last, the climb from a starting point): this
 * runner's own (`limitMinutes`) once their repeats go by time. The template's
 * minutes assume a quick runner, so a week the plan counted at 154 minutes
 * took someone with a 33-minute 5K about 181. For a quicker runner they are
 * the template's, near enough that their weeks stand as they were.
 */
export function weekMinutesOf(
  template: RunTemplate,
  easyPaceSPerKm: number | null | undefined
): number {
  const at = readAt(easyPaceSPerKm);
  const known = at.minutes.get(template.id);
  if (known !== undefined) return known;
  const minutes = at.byTime
    ? limitMinutes(template, easyPaceSPerKm)
    : plannedRunMinutes(template, easyPaceSPerKm);
  at.minutes.set(template.id, minutes);
  return minutes;
}
