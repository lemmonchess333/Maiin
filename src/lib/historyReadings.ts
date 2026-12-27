import type { HistoryRange } from "./historyFigures";
import type { LiftProgressRow } from "./liftProgress";
import type { SummaryChange } from "./periodSummary";
import { addLocalDays, localDateString, parseLocalDate } from "./dateHelpers";
import {
  abbreviateK,
  formatDayMonth,
  formatDayMonthYear,
  keepTogether,
} from "@/utils/formatters";

/**
 * The reading line under each History chart (DS4, §14m; CODING_STANDARDS'
 * measured words rules): the verdict in plain words, one of the person's
 * own numbers, and what it is compared with. One sentence, 15 words or
 * fewer, with the person as the one who trained ("You lifted", never "your
 * volume"). A stretch with less in it is the number against the range
 * before, with no judgement word. Where there is too little to compare,
 * the line says when it fills, with a date or a count.
 *
 * Changes are AMOUNTS, as the overview's figures give them
 * (`periodSummary`'s `volumeChange` / `distanceChange` / `countChange`): a
 * percentage off a small base is noise, and an amount needs no base.
 *
 * Pure: each function takes what its chart already draws and returns the
 * words, or null when the chart has nothing to say.
 */

/** "3 Dec", or "3 Dec 2025" when it is not this year. */
function dayText(key: string, today: Date): string {
  const date = parseLocalDate(key);
  return keepTogether(
    date.getFullYear() === today.getFullYear()
      ? formatDayMonth(date)
      : formatDayMonthYear(date)
  );
}

/**
 * The day an account that began inside the range first has days of its
 * own in the range before: its first day plus the range. Null when the
 * account began before the range (it compares already) or its first day
 * is not known.
 */
export function comparisonStartKey(range: HistoryRange): string | null {
  if (!range.joinedInRange || !range.startKey) return null;
  return localDateString(
    addLocalDays(parseLocalDate(range.startKey), range.rangeDays)
  );
}

export type RangeReadingKind = "sessions" | "lifted" | "ran";

/**
 * A range's sessions, kilograms or distance against the range before:
 * "You lifted 3.5k kg less than the 30 days before." (the words rules'
 * own rewrite of "Training volume dipped").
 *
 * - `comparesFromKey`: the account is younger than the range, so there is
 *   no range before to compare with yet. The line says the day it will:
 *   "From 3 Dec, this compares with the 30 days before."
 * - `previousKnown` false: the range before is still being read (or the
 *   read failed). An unknown is not a range with nothing in it, so the
 *   line says nothing rather than "more than nothing".
 * - `change` null with the range before known: it rounds to no change.
 * - `noneInEither`: nothing in this range or the one before. "You trained
 *   as many sessions" over a 0 says someone trained; the line says nothing
 *   and the card keeps naming what it compares with.
 */
export function rangeChangeReading({
  kind,
  change,
  previousKnown,
  previousLabel,
  comparesFromKey = null,
  noneInEither = false,
  today,
}: {
  kind: RangeReadingKind;
  change: SummaryChange | null;
  previousKnown: boolean;
  /** "the 30 days before" (`previousRangeLabel`). */
  previousLabel: string;
  comparesFromKey?: string | null;
  noneInEither?: boolean;
  today: Date;
}): string | null {
  if (comparesFromKey) {
    return `From ${dayText(comparesFromKey, today)}, this compares with ${previousLabel}.`;
  }
  if (!previousKnown || noneInEither) return null;
  if (!change) {
    if (kind === "sessions")
      return `You trained as many sessions as in ${previousLabel}.`;
    if (kind === "lifted")
      return `You lifted about as much as in ${previousLabel}.`;
    return `You ran about as far as in ${previousLabel}.`;
  }
  const up = change.direction === "up";
  if (kind === "sessions") {
    const n = Number(change.text);
    return `You trained ${n} ${up ? "more" : "fewer"} ${
      n === 1 ? "session" : "sessions"
    } than ${previousLabel}.`;
  }
  const amount = keepTogether(change.text);
  const verb = kind === "lifted" ? "lifted" : "ran";
  return `You ${verb} ${amount} ${up ? "more" : "less"} than ${previousLabel}.`;
}

/**
 * The Lifting page's "Your lifts": how many lifts' top sets went up across
 * the range, counted as the Go deeper tile counts them (a lift holding at
 * an old best is not "up", whatever its first session in the range was).
 * "Your top set went up on 4 of 14 lifts in the last 30 days."
 */
export function liftProgressReading(
  rows: readonly LiftProgressRow[],
  /** The range's heading: "Last 30 days". */
  rangeLabel: string
): string | null {
  const n = rows.length;
  if (n === 0) return null;
  const span = `in the ${rangeLabel.charAt(0).toLowerCase()}${rangeLabel.slice(1)}`;
  const up = rows.filter((r) => !r.holding && r.direction === "up").length;
  const down = rows.filter((r) => !r.holding && r.direction === "down").length;
  const of = (k: number) => (n === 1 ? "" : ` on ${k} of ${n} lifts`);
  if (up > 0) return `Your top set went up${of(up)} ${span}.`;
  if (down > 0) return `Your top set went down${of(down)} ${span}.`;
  if (n === 1) return `Your top set held level ${span}.`;
  return `Your top set held level on ${n === 2 ? "both" : `all ${n}`} lifts ${span}.`;
}

/** An amount as a chart's axis would read it: "15", "2.5", "1.2k". */
function amountText(n: number): string {
  if (n >= 1000) return abbreviateK(n);
  return String(Math.round(n * 10) / 10);
}

/**
 * One exercise's progression chart, first point in the range against the
 * one the page is showing: "Up 15 kg since 19 Aug". It sits under that
 * session's own figure, whose label names what is measured.
 */
export function exerciseProgressReading(
  points: readonly { date: string; value: number }[],
  /** The chart's unit: "kg", "lb", "reps", "s". */
  unit: string,
  today: Date
): string | null {
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const since = dayText(first.date, today);
  const amount = amountText(Math.abs(last.value - first.value));
  if (Number(amount.replace("k", "")) === 0) return `The same as ${since}`;
  return `${last.value > first.value ? "Up" : "Down"} ${keepTogether(
    `${amount} ${unit}`
  )} since ${since}`;
}

/**
 * What a chart that is not drawn yet is waiting for, counted down:
 * "Log 2 more lifts for the chart". Null once there is enough. It said
 * "Log 3 lifts to see the chart" to someone who had logged two. Held to
 * the 30 characters Hist5d's pin 6 gives a suppression line: the longest,
 * "Log 2 more lifts for the chart", is 30.
 */
export function chartWaitLine(
  logged: number,
  needed: number,
  noun: { one: string; many: string }
): string | null {
  const left = needed - logged;
  if (left <= 0) return null;
  const word = left === 1 ? noun.one : noun.many;
  return logged === 0
    ? `Log ${left} ${word} for the chart`
    : `Log ${left} more ${word} for the chart`;
}

const PUSH_MUSCLES = new Set(["Chest", "FrontDelts", "Triceps"]);
const PULL_MUSCLES = new Set(["Lats", "UpperBack", "RearDelts", "Biceps"]);
const PUSH_PULL_RATIO_THRESHOLD = 1.5;
const PUSH_MIN_SETS = 10;
const PUSH_NO_PULL_MIN_SETS = 12;
const QUAD_HAM_RATIO_THRESHOLD = 2.0;
const QUAD_MIN_SETS = 8;
const QUAD_NO_HAM_MIN_SETS = 10;

function formatSetsCount(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Quiet antagonist balance readings for `MuscleWeekCard`: flags sustained
 * Push:Pull (> 1.5×) or Quad:Hamstring (> 2×) volume skews once weekly sets
 * clear a meaningful floor, and stays silent when balanced or sparse.
 */
export function antagonistBalanceReadings(
  rows: readonly { muscle: string; setsPerWeek: number }[]
): string[] {
  const notes: string[] = [];

  let hasPush = false;
  let hasPull = false;
  let pushSets = 0;
  let pullSets = 0;
  let quadSets: number | null = null;
  let hamSets: number | null = null;

  for (const row of rows) {
    const sets = Math.max(
      0,
      Number.isFinite(row.setsPerWeek) ? row.setsPerWeek : 0
    );
    if (PUSH_MUSCLES.has(row.muscle)) {
      hasPush = true;
      pushSets += sets;
    } else if (PULL_MUSCLES.has(row.muscle)) {
      hasPull = true;
      pullSets += sets;
    }
    if (row.muscle === "Quads") quadSets = sets;
    if (row.muscle === "Hamstrings") hamSets = sets;
  }

  if (hasPush && hasPull) {
    if (pullSets > 0 && pushSets >= PUSH_MIN_SETS) {
      const ratio = pushSets / pullSets;
      if (ratio > PUSH_PULL_RATIO_THRESHOLD) {
        notes.push(
          `Push sets are ${ratio.toFixed(1)}× pull (${formatSetsCount(pushSets)} vs ${formatSetsCount(pullSets)} a week).`
        );
      }
    } else if (pullSets === 0 && pushSets >= PUSH_NO_PULL_MIN_SETS) {
      notes.push(
        `${formatSetsCount(pushSets)} push sets a week with no pull sets yet.`
      );
    }
  }

  if (quadSets !== null && hamSets !== null) {
    if (hamSets > 0 && quadSets >= QUAD_MIN_SETS) {
      const ratio = quadSets / hamSets;
      if (ratio > QUAD_HAM_RATIO_THRESHOLD) {
        notes.push(
          `Quad sets are ${ratio.toFixed(1)}× hamstrings (${formatSetsCount(quadSets)} vs ${formatSetsCount(hamSets)} a week).`
        );
      }
    } else if (hamSets === 0 && quadSets >= QUAD_NO_HAM_MIN_SETS) {
      notes.push(
        `${formatSetsCount(quadSets)} quad sets a week with no hamstring sets yet.`
      );
    }
  }

  return notes;
}
