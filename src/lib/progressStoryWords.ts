/**
 * The words of Progress's story (`progressStory.ts` picks it): a headline,
 * one line of evidence, and up to three rows that each show the two things
 * being compared. House voice (`docs/voice-and-tone.md`): the number is
 * the praise, a quiet month is said plainly and never scolded, and every
 * claim has its row.
 */
import type {
  LiftChange,
  LiftsMoved,
  ProgressStory,
  RunChange,
  StoryKind,
} from "./progressStory";
import { parseLocalDate } from "./dateHelpers";
import {
  distanceIn,
  distanceUnitLabel,
  paceUnitLabel,
  type DistanceUnit,
} from "./distanceUnits";
import { finishTimeLabel, paceMinSec } from "./runLabels";
import { formatLoad, liftUnitLabel, loadIn, type LiftUnit } from "./liftLoad";
import { formatBodyWeightDelta, type BodyWeightUnit } from "./weightUnits";
import {
  formatDayMonth,
  formatDayMonthLong,
  formatDayMonthYearLong,
  formatWeekdayDayMonth,
  keepTogether,
} from "@/utils/formatters";

export type StorySport = "lifting" | "running";

/** A headline in pieces, so the word that carries the claim can take its
 *  sport's colour. */
export interface HeadlinePart {
  text: string;
  sport?: StorySport;
}

export interface StoryRow {
  key: string;
  sport: StorySport;
  name: string;
  detail: string;
  /** What it was, when the row compares two things. */
  from: string | null;
  to: string;
  /** After `to`, quieter: "kg", "reps", "/km". */
  unit: string | null;
  /** Where the row opens. */
  href: string;
}

export interface StoryWords {
  headline: HeadlinePart[];
  evidence: string;
  /** The heading over the rows: what they set side by side. */
  rowsTitle: string;
  rows: StoryRow[];
}

/** What the page opens with when there is nothing it can truly claim: a
 *  list of sessions that didn't load, and nothing in the other. */
export const NO_STORY_HEADLINE = "Your training this month";

export interface StoryUnits {
  lift: LiftUnit;
  distance: DistanceUnit;
  bodyWeight: BodyWeightUnit;
  todayKey: string;
}

/** A complete lifting comparison gets figures in the overview. A partial
 * read still needs its own wording, as do the first weeks and a return. */
export function showsLiftCount(story: ProgressStory | null): boolean {
  return (
    !!story &&
    !story.missing &&
    (story.kind === "both" || story.kind === "stronger")
  );
}

/** The figure uses the same value and unit as its comparison further down. */
export function runHighlight(run: RunChange, units: StoryUnits) {
  const { to, unit, name } = runRow(run, units);
  const label =
    run.kind === "easyPace"
      ? "Average easy pace"
      : `${run.kind === "fastest" ? "Fastest " : ""}${name} · ${keepTogether(formatDayMonth(parseLocalDate(run.date)))}`;
  return { value: to, unit, label };
}

/** The rows a story shows. */
export const STORY_ROWS = 3;

const count = (n: number, one: string, many = `${one}s`) =>
  keepTogether(`${n} ${n === 1 ? one : many}`);

/** "23 November", with its year once the day is most of a year back. */
function day(key: string, todayKey: string): string {
  const date = parseLocalDate(key);
  const far =
    parseLocalDate(todayKey).getTime() - date.getTime() > 300 * 86_400_000;
  return keepTogether(
    far ? formatDayMonthYearLong(date) : formatDayMonthLong(date)
  );
}

const weekday = (key: string) =>
  keepTogether(formatWeekdayDayMonth(parseLocalDate(key)));

const exerciseHref = (name: string) =>
  `/history/exercise/${encodeURIComponent(name)}`;

const setText = (set: { weight: number; reps: number }, unit: LiftUnit) =>
  `${keepTogether(formatLoad(set.weight, unit))} × ${set.reps}`;

/** A lift's two sets in the fewest words that stay true: the weight when
 *  the reps match, the reps when the weight does, both when neither. */
function liftRow(
  lift: LiftChange,
  units: StoryUnits,
  from: "date" | "break"
): StoryRow {
  const { before, now } = lift;
  const since =
    from === "break"
      ? "before the break"
      : `since ${day(before.date, units.todayKey)}`;
  const row = {
    key: `lift-${lift.exerciseId || lift.name}`,
    sport: "lifting" as const,
    name: lift.name,
    unit: null,
    href: exerciseHref(lift.name),
  };
  if (lift.direction === "level")
    return {
      ...row,
      detail:
        from === "break"
          ? "Same as before the break"
          : `Same as ${day(before.date, units.todayKey)}`,
      from: null,
      to: setText(now, units.lift),
    };
  if (before.reps === now.reps)
    return {
      ...row,
      detail: `${count(now.reps, "rep")} · ${since}`,
      from: String(loadIn(before.weight, units.lift)),
      to: String(loadIn(now.weight, units.lift)),
      unit: liftUnitLabel(units.lift),
    };
  if (before.weight === now.weight)
    return {
      ...row,
      detail: `At ${keepTogether(formatLoad(now.weight, units.lift))} · ${since}`,
      from: String(before.reps),
      to: String(now.reps),
      unit: now.reps === 1 ? "rep" : "reps",
    };
  return {
    ...row,
    detail: since.charAt(0).toUpperCase() + since.slice(1),
    from: `${loadIn(before.weight, units.lift)} × ${before.reps}`,
    to: setText(now, units.lift),
  };
}

/** "5K", or "1K": the distances best efforts are kept for. */
const effortName = (km: number) => `${km}K`;

function runRow(run: RunChange, units: StoryUnits): StoryRow {
  const unit = units.distance;
  if (run.kind === "fastest")
    return {
      key: "run-fastest",
      sport: "running",
      name: effortName(run.km),
      detail: `Since ${day(run.beforeDate, units.todayKey)}`,
      from: finishTimeLabel(run.beforeSeconds),
      to: finishTimeLabel(run.seconds),
      unit: null,
      href: `/run/${run.runId}`,
    };
  if (run.kind === "longest")
    return {
      key: "run-longest",
      sport: "running",
      name: "Longest run",
      detail: `Since ${day(run.beforeDate, units.todayKey)}`,
      from: distanceIn(run.beforeDistanceM, unit).toFixed(1),
      to: distanceIn(run.distanceM, unit).toFixed(1),
      unit: distanceUnitLabel(unit),
      href: `/run/${run.runId}`,
    };
  return {
    key: "run-easy",
    sport: "running",
    name: "Easy pace",
    detail: "Average over 4 weeks",
    from: paceMinSec(run.beforePaceSecPerKm, unit),
    to: paceMinSec(run.paceSecPerKm, unit),
    unit: paceUnitLabel(unit),
    href: "/history?view=running",
  };
}

function runHeadline(run: RunChange, alone: boolean): HeadlinePart[] {
  if (run.kind === "easyPace" && alone)
    return [
      { text: "Your easy pace has " },
      { text: "improved", sport: "running" },
    ];
  if (run.kind === "easyPace")
    return [
      { text: "Your easy runs are getting " },
      { text: "faster", sport: "running" },
    ];
  return [
    { text: "Your " },
    {
      text:
        run.kind === "longest"
          ? "longest run"
          : `fastest ${effortName(run.km)}`,
      sport: "running",
    },
    { text: " yet" },
  ];
}

function runEvidence(run: RunChange): string {
  if (run.kind !== "easyPace") return `You ran it on ${weekday(run.date)}.`;
  const runs = count(run.runs, "easy run");
  return run.bpm !== null
    ? `${runs} at ${keepTogether(`${run.bpm} bpm`)}, no harder than the ${run.beforeRuns} before.`
    : `${runs} in 4 weeks, against ${run.beforeRuns} in the 4 before.`;
}

/** The running half of a story about both. */
function alsoRunning(run: RunChange): string {
  if (run.kind === "easyPace") return "Your easy runs got faster.";
  return run.kind === "longest"
    ? `Your longest run yet was ${weekday(run.date)}.`
    : `Your fastest ${effortName(run.km)} yet was ${weekday(run.date)}.`;
}

const both = (lifts: number, runs: number) =>
  [
    lifts > 0 ? count(lifts, "lift") : null,
    runs > 0 ? count(runs, "run") : null,
  ]
    .filter(Boolean)
    .join(" and ");

/** "16 sessions in 4 weeks, 11 in the 4 before." */
function againstBefore(story: ProgressStory): string {
  const now = `${count(story.sessions, "session")} in 4 weeks`;
  return story.sessionsBefore === null
    ? `${now}.`
    : `${now}, ${story.sessionsBefore} in the 4 before.`;
}

/** "Bench Press", "Bench Press and Squat", "Bench Press and 2 more". */
function liftNames(lifts: readonly LiftChange[]): string {
  if (lifts.length > 2)
    return `${lifts[0].name} and ${lifts.length - 1} more lifts`;
  return lifts.map((l) => l.name).join(" and ");
}

const ofLifts = (n: number, of: number) =>
  keepTogether(`${n} of ${of} ${of === 1 ? "lift" : "lifts"}`);

/** How the lifts moved, none of them left out. */
function liftsMoved(story: ProgressStory): string {
  const { liftsUp: up, liftsCompared: all } = story;
  const over = story.sinceFirst
    ? "since you first did them"
    : "in the last 4 weeks";
  if (all === 1)
    return story.sinceFirst
      ? "Up since you first did it."
      : "Up in the last 4 weeks.";
  return up === all
    ? `${all === 2 ? "Both" : `All ${all}`} lifts went up ${over}.`
    : `${ofLifts(up, all)} went up ${over}.`;
}

/** The Lifting page's line over its lifts: the story's own count, so one
 *  tap never changes the number, and what it counts, a lift's best set in
 *  these weeks against its best before them. The rows under it set the
 *  latest session beside an earlier one, so after an easy day "3 of 4
 *  lifts went up" stood over three that said "Down from". With none up, how
 *  many came down, or that they held. */
export function liftsMovedLine({
  changes,
  sinceFirst,
}: LiftsMoved): string | null {
  const all = changes.length;
  if (all === 0) return null;
  const going = (way: LiftChange["direction"]) =>
    changes.filter((l) => l.direction === way).length;
  const over = sinceFirst
    ? `since you first did ${all === 1 ? "it" : "them"}`
    : "in the last 4 weeks";
  const say = (n: number, moved: string) => {
    if (all === 1) return `Your best set ${moved} ${over}.`;
    const on =
      n < all
        ? ofLifts(n, all)
        : keepTogether(`${all === 2 ? "both" : `all ${all}`} lifts`);
    return `Your best sets ${moved} on ${on} ${over}.`;
  };
  if (going("up") > 0) return say(going("up"), "went up");
  if (going("down") > 0) return say(going("down"), "came down");
  return say(all, "held");
}

const HEADLINE: Record<
  Exclude<
    StoryKind,
    "running" | "both" | "stronger" | "liftUp" | "everyWeek" | "started"
  >,
  string
> = {
  away: "Pick up where you left off",
  back: "You’re back",
  keptOnCut: "You kept your strength while losing weight",
  more: "You trained more this month",
  held: "You held your strength this month",
  quieter: "A quieter month",
  dipped: "A tougher month for your lifts",
  steady: "A steady month",
};

function headlineOf(story: ProgressStory): HeadlinePart[] {
  const than = story.sinceFirst
    ? " than when you started"
    : " than a month ago";
  switch (story.kind) {
    case "both":
      return story.run?.kind === "longest"
        ? [
            { text: "You’re " },
            { text: "stronger", sport: "lifting" },
            { text: " and running " },
            { text: "further", sport: "running" },
          ]
        : [
            // Lifts set beside their first day and runs beside last month
            // are two spans, so that sentence names neither.
            { text: story.sinceFirst ? "You’re getting " : "You’re " },
            { text: "stronger", sport: "lifting" },
            { text: " and " },
            { text: "faster", sport: "running" },
            { text: story.sinceFirst ? "" : " this month" },
          ];
    case "stronger":
      // Told from the lifts alone, it says what is happening to them and
      // leaves the month's verdict to a page that has the runs too.
      if (story.missing)
        return [
          { text: "You’re getting " },
          { text: "stronger", sport: "lifting" },
          { text: story.sinceFirst ? "" : " this month" },
        ];
      return [
        { text: "You’re " },
        { text: "stronger", sport: "lifting" },
        { text: than },
      ];
    case "liftUp":
      return [
        { text: "You’re " },
        { text: "stronger", sport: "lifting" },
        { text: ` on ${liftNames(story.lifts)}` },
      ];
    case "running":
      return story.run ? runHeadline(story.run, story.missing !== null) : [];
    case "everyWeek":
      return [
        {
          text: `You’ve trained every week for ${keepTogether(`${story.weeksInARow} weeks`)}`,
        },
      ];
    case "started": {
      const n = story.totalLifts + story.totalRuns;
      return [
        {
          text:
            n === 1
              ? "Your first session is in"
              : `Your first ${keepTogether(`${n} sessions`)} are in`,
        },
      ];
    }
    default:
      return [{ text: HEADLINE[story.kind] }];
  }
}

function evidenceOf(story: ProgressStory, units: StoryUnits): string {
  const down = story.lifts.filter((l) => l.direction === "down").length;
  const kept = story.lifts.length;
  switch (story.kind) {
    case "away":
      return `${both(story.totalLifts, story.totalRuns)} so far. The last was on ${weekday(story.lastDate)}.`;
    case "back": {
      const { date, daysOff, sessions } = story.back!;
      const returned =
        sessions === 1
          ? `First session on ${weekday(date)}, after ${daysOff} days off.`
          : `${count(sessions, "session")} since ${day(date, units.todayKey)}, after ${daysOff} days off.`;
      // How many lifts held, so the ones left out of the rows are counted.
      return kept > 0 && story.liftsCompared > 1
        ? `${returned} ${ofLifts(kept, story.liftsCompared)} held.`
        : returned;
    }
    case "started":
      if (story.liftsCompared > 0)
        return "Too early to call your lifts up or down.";
      return story.totalLifts > 0
        ? "Repeat a lift for two weeks and this page shows if it moved."
        : "A month of runs and this page shows what changed.";
    case "both":
      return story.run
        ? `${liftsMoved(story)} ${alsoRunning(story.run)}`
        : liftsMoved(story);
    case "stronger":
    case "liftUp":
      return liftsMoved(story);
    case "running":
      return story.run ? runEvidence(story.run) : "";
    case "keptOnCut": {
      const { kg, sinceKey } = story.weightDown!;
      return `Down ${keepTogether(formatBodyWeightDelta(kg, units.bodyWeight))} since ${day(sinceKey, units.todayKey)}. ${ofLifts(kept, story.liftsCompared)} held or went up.`;
    }
    case "held":
      return story.sessionsBefore !== null &&
        story.sessions < story.sessionsBefore * 0.75
        ? `${ofLifts(kept, story.liftsCompared)} held, on ${count(story.sessions, "session")} instead of ${story.sessionsBefore}.`
        : `${ofLifts(kept, story.liftsCompared)} held over the last 4 weeks.`;
    case "dipped":
      return `${ofLifts(down, story.liftsCompared)} came down over the last 4 weeks. You still trained ${count(story.sessions, "time")}.`;
    case "everyWeek":
    case "more":
    case "quieter":
      return down > 0
        ? `${againstBefore(story)} ${ofLifts(down, story.liftsCompared)} came down.`
        : againstBefore(story);
    default:
      return againstBefore(story);
  }
}

/** What the rows set side by side. "What went up" only over rows that all
 *  did; the rest are the same lifts and runs then and now. */
function rowsTitleOf({ kind }: ProgressStory): string {
  switch (kind) {
    case "both":
    case "stronger":
    case "liftUp":
      return "What went up";
    case "away":
      return "Last time";
    case "started":
      return "So far";
    default:
      return "Then and now";
  }
}

function rowsOf(story: ProgressStory, units: StoryUnits): StoryRow[] {
  // Where someone left off, or what their first sessions were.
  if (story.kind === "away" || story.kind === "started") {
    const rows: StoryRow[] = story.lastSets.map(
      ({ exerciseId, name, set }) => ({
        key: `last-${exerciseId || name}`,
        sport: "lifting",
        name,
        detail: `Top set · ${day(set.date, units.todayKey)}`,
        from: null,
        to: setText(set, units.lift),
        unit: null,
        href: exerciseHref(name),
      })
    );
    if (story.lastRun) {
      const run: StoryRow = {
        key: "last-run",
        sport: "running",
        name: story.totalRuns === 1 ? "Your run" : "Last run",
        detail: day(story.lastRun.date, units.todayKey),
        from: null,
        to: distanceIn(story.lastRun.metres, units.distance).toFixed(1),
        unit: distanceUnitLabel(units.distance),
        href: `/run/${story.lastRun.runId}`,
      };
      return [...rows.slice(0, STORY_ROWS - 1), run];
    }
    return rows.slice(0, STORY_ROWS);
  }
  const lifts = story.lifts.map((l) =>
    liftRow(l, units, story.kind === "back" ? "break" : "date")
  );
  if (!story.run) return lifts.slice(0, STORY_ROWS);
  const run = runRow(story.run, units);
  return story.kind === "running"
    ? [run, ...lifts].slice(0, STORY_ROWS)
    : [...lifts.slice(0, STORY_ROWS - 1), run];
}

export function storyWords(
  story: ProgressStory,
  units: StoryUnits
): StoryWords {
  return {
    headline: headlineOf(story),
    evidence: evidenceOf(story, units),
    rowsTitle: rowsTitleOf(story),
    rows: rowsOf(story, units),
  };
}
