/**
 * What a runner's weeks back from a break hold: the one place the rules
 * live, for a race plan, a plan with no race date, the rollover and the
 * rebuild, so each gives the same week for the same runs.
 *
 * `layoffDetection.ts` says what the return is (`comingBackOn`): the day
 * back, the days off, and what the person was running before. This makes one
 * ramp of it. The plan works out its week as if they had never stopped, and
 * a week back holds a share of that (`returnShare`): the more days off, the
 * lower it starts and the longer it takes. In those weeks:
 *
 *   - the first run back is an easy one;
 *   - the hard sessions come back one a week, each on the first step of its
 *     ladder: at once after 7 to 9 days, after one easy week up to 20 days,
 *     after two from 21 (`easyWeeks`). A back-to-back weekend is one, and a
 *     first one waits until a week after the return;
 *   - the long run opens at a share of the longest of the month before the
 *     break and climbs a rung a week, as anywhere else (Run24 (6)), or two
 *     within a month of that run, never past it in the return, until it
 *     meets the plan's;
 *   - a few strides stay, on a run of 30 minutes or more;
 *   - after six weeks off or more it is Run15's start as well: the long run
 *     from a rung under the plan's opening, the easy runs from 20 minutes.
 *
 * No time trial for three full weeks (`trialWaits`, layoffDetection.ts).
 * Race week is left as it is, and a taper or lighter week is never made
 * longer.
 *
 * WHY. A single run longer than the longest of the 30 days before it went
 * with more injuries: rate ratio 1.64 for more than 10 to 30% longer, 2.28
 * for more than double (Frandsen 2025, doi 10.1136/bjsports-2024-109380,
 * 5,205 runners; observational, median 9.5 years of running). No trial sets
 * the steps back after a break: every number here is a Tropos heuristic, the
 * shares between what two coaches give (`SHARES`).
 *
 * Pure: a week in, a week out. Nothing here reads the clock.
 */
import {
  addLocalDays,
  generateScheduledRunId,
  localDateString,
  localWeekKey,
  parseLocalDate,
  weekPosition,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import {
  isRunWalkTemplateId,
  isTimeTrialTemplateId,
  RUN_TEMPLATES,
} from "@/lib/workoutTemplates";
import {
  EASY_TEMPLATE_ID,
  longRunCeiling,
  longRunWithin,
  type HeldLongRun,
} from "@/lib/adjustWeek";
import { runsAreOff, type RunPause } from "@/lib/runPause";
import { getScheduledRunStatus } from "@/lib/scheduledRunStatus";
import {
  easyDaysOf,
  LAYOFF_DETRAINED_DAYS,
  holdsClimbOf,
  LONGEST_RECENT_RUN_DAYS,
  RECENT_RUN_DAYS,
  recentRunning,
  returnStarts,
  returnWeeks,
  shapesWeekOf,
  SHORT_BREAK_DAYS,
  weeksOfReturn,
  type ComingBack,
  type DatedRun,
} from "./layoffDetection";
import type { RunningBefore } from "@/types/run";
import type { ScheduledRunDay } from "./programTypes";
import {
  DONE_RUNG_SHARE,
  easyRunWithin,
  type RunningBaseline,
} from "./runningBaseline";
import { clearOf } from "./runPlacement";

const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id);
const dayAfter = (key: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(key), days));
const mondayOf = (day: string) => localWeekKey(parseLocalDate(day));

/* ─── The ramp ──────────────────────────────────────────────────── */

/**
 * The share of the plan's own running each week back holds, by days off.
 * Between two rows a return takes the days between them, so a day more is
 * never a step.
 *
 * Tropos heuristics, between what coaches give: about 70% of planned running
 * after a full week off and near 50% after two (RunnersConnect,
 * https://runnersconnect.net/training-flexibility/), and 75% after a week or
 * less, or 50% then 75% after up to two weeks (RunVermont, a coach's rough
 * guideline,
 * https://www.runvermont.org/blog/how-to-get-back-on-track-when-your-marathon-training-takes-a-detour).
 */
const SHARES: readonly (readonly [
  daysOff: number,
  weeks: readonly number[],
])[] = [
  [7, []],
  [11.5, [0.75, 0.9]],
  [17, [0.6, 0.8, 0.9]],
  [24, [0.5, 0.65, 0.78, 0.9]],
  [31, [0.47, 0.57, 0.67, 0.78, 0.9]],
  [38, [0.44, 0.53, 0.62, 0.71, 0.8, 0.9]],
  [45, [0.42, 0.5, 0.59, 0.69, 0.79, 0.9]],
];

/** The share of week `week` of a return, counting from 0 (`SHARES`). */
export function returnShare(daysOff: number, week: number): number {
  if (week >= returnWeeks(daysOff)) return 1;
  const above = SHARES.findIndex(([days]) => days >= daysOff);
  const [toDays, to] = SHARES[above < 0 ? SHARES.length - 1 : above];
  const [fromDays, from] =
    SHARES[above < 0 ? SHARES.length - 1 : Math.max(0, above - 1)];
  const along =
    toDays === fromDays ? 0 : (daysOff - fromDays) / (toDays - fromDays);
  const low = from[week] ?? 1;
  return low + ((to[week] ?? 1) - low) * Math.max(0, along);
}

/** From this many days off a return is Run15's detrained start as well. */
const VERY_LONG_BREAK_DAYS = 42;

/** The weeks of a return that hold no hard session. Easy running alone
 *  counts as days off do here, for one week at the most: they never stopped
 *  running. */
const easyWeeks = (comingBack: ComingBack): number =>
  comingBack.daysOff < SHORT_BREAK_DAYS
    ? easyDaysOf(comingBack) < SHORT_BREAK_DAYS
      ? 0
      : 1
    : comingBack.daysOff < 21
      ? 1
      : comingBack.daysOff < VERY_LONG_BREAK_DAYS
        ? 2
        : 3;

/** One week of a return. */
export interface ReturnWeek {
  /** Which week back it is, from 1. */
  week: number;
  /** How many the return takes. */
  of: number;
  /** The share of the plan's own week it holds. */
  share: number;
  /** The most hard sessions it holds. */
  hard: 0 | 1;
}

/** The week of the return `weekKey` (a Monday) is, or null for a week the
 *  plan is itself again in. The one or two days left of the week of a late
 *  return count with its first. */
export function returnWeekOf(
  comingBack: ComingBack | null | undefined,
  weekKey: string
): ReturnWeek | null {
  if (!comingBack || weekKey < mondayOf(comingBack.back)) return null;
  const { back, daysOff } = comingBack;
  const week = Math.max(0, wholeWeeksBetween(returnStarts(back), weekKey));
  const of = weeksOfReturn(comingBack);
  return week >= of
    ? null
    : {
        week: week + 1,
        of,
        share: returnShare(daysOff, week),
        hard: week < easyWeeks(comingBack) ? 0 : 1,
      };
}

/* ─── The first hard session back (F3) ──────────────────────────── */

/** The run weeks a plan keeps, as `firstHardBack` reads them. */
interface KeptRunWeeks {
  runPlan?: { comingBack?: ComingBack } | null;
  runDays?: readonly KeptRunDay[];
  runWeekHistory?: readonly { runDays: readonly KeptRunDay[] }[];
}
interface KeptRunDay {
  date?: string;
  templateId?: string;
  userOverride?: string | null;
  status?: string;
}

/**
 * F3: whether `run` is the first tempo or interval session after three weeks
 * off or more, which is run by feel: its paces come from fitness measured
 * before the break. The first on or after the day back, one the runner
 * skipped not counted; one whose day has gone is taken as run, since a
 * saved run is not on the plan. A time trial already has no pace. The plan
 * keeps the return for four weeks after its own (`shapesWeekOf`), and a hard
 * session is in it by its fourth.
 */
export function firstHardBack(
  state: KeptRunWeeks | null | undefined,
  run: ScheduledRunDay | null | undefined
): boolean {
  const comingBack = state?.runPlan?.comingBack;
  if (!comingBack || comingBack.daysOff < LAYOFF_DETRAINED_DAYS) return false;
  const from = comingBack.back;
  if (!run?.date || run.date < from || !isHardSession(run)) return false;
  return (
    !isTimeTrialTemplateId(run.userOverride || run.templateId) &&
    !hardSessionBetween(state, from, run.date)
  );
}

const isHardSession = (day: KeptRunDay) => {
  const type = templateOf(day.userOverride || day.templateId || "")?.type;
  return type === "tempo" || type === "intervals";
};

/** Whether a plan held a hard session from `from` and before `until`, one
 *  the runner did not skip. A time trial is one: the paces after it can come
 *  from it. */
const hardSessionBetween = (
  state: KeptRunWeeks | null | undefined,
  from: string,
  until: string
): boolean =>
  [
    ...(state?.runWeekHistory ?? []).flatMap((week) => week.runDays),
    ...(state?.runDays ?? []),
  ].some(
    (day) =>
      !!day.date &&
      day.date >= from &&
      day.date < until &&
      day.status !== "skipped" &&
      isHardSession(day)
  );

/* ─── The plan it is laid over ──────────────────────────────────── */

/** The sessions a plan's hard days draw on (`LIBRARY_LADDERS`): each
 *  family's sessions, easiest first, and which families its tempo and
 *  interval days take in turn. */
export interface HardSessions {
  ladders: Readonly<Record<string, readonly string[]>>;
  families: { tempo: readonly string[]; intervals: readonly string[] };
}

/** A size a long run may be: by its distance where it has one, else by its
 *  minutes. */
interface RunSize {
  km: number;
  minutes: number;
}

/** How a plan sizes its runs: the minutes one takes this person, the long
 *  run of its ladder at or under a size (its shortest under them all), and
 *  the ladder's own sizes, shortest first. */
export interface RunSizing {
  minutesOf: (templateId: string) => number;
  longWithin: (size: RunSize) => string;
  rungs: readonly RunSize[];
}

/** The plan a return is laid over, a race's or one with no race date. */
interface PlanOnReturn {
  comingBack: ComingBack | null | undefined;
  /** The runs the return was read from. */
  runs: readonly DatedRun[] | null | undefined;
  /** The day they were read, "YYYY-MM-DD". */
  readOn: string;
  sizing: RunSizing;
  sessions: HardSessions;
  /** The person's running as they gave it when the plan was made. */
  baseline: RunningBaseline | null;
  /** The rung the plan's long run opens on. */
  openingRung: number;
  /** The runs the plan itself gives week `weekKey`: its first week's for
   *  one before it. */
  weekRuns: (weekKey: string) => readonly ScheduledRunDay[];
  /** An ultra's back-to-back weekends as the plan builds them, in order. */
  weekends?: () => readonly { weekKey: string; templateId: string }[];
}

/** What was done lately, as the climb from it reads it. */
type DoneLately = ReturnType<typeof recentRunning>;

/* ─── Runs ──────────────────────────────────────────────────────── */

const isHard = (run: ScheduledRunDay) =>
  run.type === "tempo" || run.type === "intervals";
const isBackToBack = (run: ScheduledRunDay) =>
  !!templateOf(run.templateId)?.config.backToBack;
const isPlainLong = (run: ScheduledRunDay) =>
  run.type === "long" && !isBackToBack(run);
/** An easy run a return may shorten: not a run-walk session, nor the
 *  back-to-back run, which follows its long run. */
const isPlainEasy = (run: ScheduledRunDay) =>
  run.type === "easy" &&
  !isRunWalkTemplateId(run.templateId) &&
  !isBackToBack(run);

/** A run of the week as another session, its day the same. */
function as(
  run: ScheduledRunDay,
  templateId: string,
  day: Pick<ScheduledRunDay, "date" | "dayIndex"> = run
): ScheduledRunDay {
  return {
    ...run,
    templateId,
    type: templateOf(templateId)?.type ?? run.type,
    date: day.date,
    dayIndex: day.dayIndex,
    id: generateScheduledRunId(
      { dayIndex: day.dayIndex, templateId },
      run.weekKey!
    ),
  };
}

const inDateOrder = (week: readonly ScheduledRunDay[]) =>
  [...week].sort(
    (a, b) =>
      (a.date ?? "").localeCompare(b.date ?? "") ||
      weekPosition(a.dayIndex) - weekPosition(b.dayIndex)
  );

/** An easy run without its strides or pick-ups, and with strides where it
 *  has them (`stridesVariantOf`'s 30, 40 and 50 minutes). */
const plainEasy = (id: string) => id.replace(/_(strides|pickups)$/, "");
const withStrides = (id: string) => {
  const strided = `${plainEasy(id)}_strides`;
  return templateOf(strided) ? strided : id;
};
const hasStrides = (id: string) => id !== plainEasy(id);

/** The longest plain easy run of `minutes` or less, 10 at the least. */
const easyWithin = (minutes: number) => easyRunWithin(minutes) ?? "easy_10";

const scaled = (size: RunSize, by: number): RunSize => ({
  km: size.km * by,
  minutes: size.minutes * by,
});
const plus = (size: RunSize, more: RunSize): RunSize => ({
  km: size.km > 0 ? size.km + more.km : 0,
  minutes: size.minutes + more.minutes,
});
/** The shorter of two sizes, a distance not known left out. */
const shorter = (a: RunSize, b: RunSize): RunSize => ({
  km: a.km > 0 && b.km > 0 ? Math.min(a.km, b.km) : Math.max(a.km, b.km),
  minutes: Math.min(a.minutes, b.minutes),
});

const longer = (a: RunSize, b: RunSize): RunSize => ({
  km: Math.max(a.km, b.km),
  minutes: Math.max(a.minutes, b.minutes),
});

/** A step up the long-run ladder (Run24 (6)): 2 km, or 15 minutes on time
 *  on feet; and half of one, which takes a share to its nearest rung. */
const RUNG: RunSize = { km: 2, minutes: 15 };
const HALF_RUNG = scaled(RUNG, 0.5);
/** The most a long run grows by in a week of a return: two rungs where they
 *  are half an hour or less, else one (over 7:30 /km). A Tropos heuristic. */
const MOST_LONG_STEP_MINUTES = 30;
const longStepFrom = ({ km, minutes }: RunSize): RunSize =>
  scaled(
    RUNG,
    km > 0 && (2 * RUNG.km * minutes) / km > MOST_LONG_STEP_MINUTES ? 1 : 2
  );

/** The shortest a return makes a run, and the shortest with strides on it.
 *  Tropos heuristics. */
const USEFUL_RUN_MINUTES = 20;
const STRIDES_RUN_MINUTES = 30;
/** The longest easy run in a return and the week after it: a medium-long run
 *  comes back once the plan's sessions have. A Tropos heuristic. */
const LONGEST_EASY_MINUTES = 60;
/** The longest easy run that has a strides variant. */
const LONGEST_WITH_STRIDES = 50;

const sizeOf = (templateId: string, sizing: RunSizing): RunSize => ({
  km: templateOf(templateId)?.config.targetDistanceKm ?? 0,
  minutes: sizing.minutesOf(templateId),
});
const isPast = (templateId: string, size: RunSize, sizing: RunSizing) => {
  const own = sizeOf(templateId, sizing);
  return own.km > 0 && size.km > 0
    ? own.km > size.km
    : own.minutes > size.minutes;
};

/** The long run `templateId` held to `most`: a rung at or under it, and
 *  under the ladder an easy run of its minutes, 20 at the least. The
 *  ladder's lowest rung is 6 km, 54 minutes at 9:00 /km. */
function longHeldTo(
  templateId: string,
  most: RunSize,
  sizing: RunSizing
): string {
  if (!isPast(templateId, most, sizing)) return templateId;
  const rung = sizing.longWithin(most);
  return isPast(rung, most, sizing)
    ? easyWithin(Math.max(USEFUL_RUN_MINUTES, most.minutes))
    : rung;
}

/* ─── The hard sessions ─────────────────────────────────────────── */

/** The families run at a race's pace. */
const RACE_PACE_FAMILIES: ReadonlySet<string> = new Set(["pace5k", "pace10k"]);

/** The first step of a session's ladder, in its flavour's plain family
 *  where its own is run at a race's pace; a session on no ladder (a base
 *  week's light one, a taper's sharpener) as it is. Never a longer run than
 *  the one it stands in for. */
function firstStep(id: string, { ladders, families }: HardSessions): string {
  const family = Object.keys(ladders).find((f) => ladders[f].includes(id));
  if (!family) return id;
  const own = ladders[family][0];
  const flavour = templateOf(id)?.type === "tempo" ? "tempo" : "intervals";
  const plain = RACE_PACE_FAMILIES.has(family)
    ? families[flavour].find((f) => !RACE_PACE_FAMILIES.has(f))
    : undefined;
  const first = plain && ladders[plain][0];
  const minutes = (of: string) => templateOf(of)?.estimatedDuration ?? 0;
  return first && minutes(first) <= minutes(id) ? first : own;
}

/** The longest easy run that takes a hard session's place. */
const EVERYDAY_EASY_MINUTES = 50;
const easyInPlaceOf = (templateId: string) =>
  easyWithin(
    Math.min(
      EVERYDAY_EASY_MINUTES,
      templateOf(templateId)?.estimatedDuration ?? USEFUL_RUN_MINUTES
    )
  );

/** The days from the first run back to a hard session, where the first week
 *  back holds one: the day after it is easy too. A Tropos heuristic. */
const CLEAR_OF_FIRST_RUN_DAYS = 2;

/** The back-to-back weekend as an easy day before its long run. */
const withoutWeekend = (week: readonly ScheduledRunDay[]) =>
  week.map((run) =>
    isBackToBack(run) ? as(run, easyInPlaceOf(run.templateId)) : run
  );

/**
 * A week with the hard sessions a return leaves it: one, or none. The one
 * is on its first step, and falls no sooner than the easy weeks before it
 * take: a session planned sooner changes places with a later easy run that
 * has a day clear of the long run, and with none the week holds no hard
 * session. Nor does it where the person had run none before the break. Each
 * of the rest is an easy run no longer than its own first step, so a week
 * with fewer never holds more running.
 */
function withFewerHard(
  week: readonly ScheduledRunDay[],
  at: ReturnWeek,
  comingBack: ComingBack,
  /** The day of the first run back, where this week holds it. */
  firstRun: string | undefined,
  sessions: HardSessions
): ScheduledRunDay[] {
  const { back, before } = comingBack;
  const easy = easyWeeks(comingBack);
  const allowed = at.hard > 0 && before.ranHard;
  const keepsWeekend =
    allowed && at.of === 1 && before.backToBack && week.some(isBackToBack);
  const from =
    firstRun && easy === 0
      ? dayAfter(firstRun, CLEAR_OF_FIRST_RUN_DAYS)
      : dayAfter(back, 7 * easy);
  const hard =
    allowed && !keepsWeekend
      ? inDateOrder(week).filter(
          (run) => isHard(run) && (run.date ?? "") >= back
        )
      : [];
  let kept = hard.find((run) => (run.date ?? "") >= from);
  let held = [...week];
  if (!kept && hard.length > 0) {
    const session = hard[0];
    const longDays = week.filter(isPlainLong).map((run) => run.dayIndex);
    const later = inDateOrder(week).find(
      (run) =>
        isPlainEasy(run) &&
        (run.date ?? "") >= from &&
        clearOf(run.dayIndex, longDays)
    );
    if (later) {
      const moved = as(session, session.templateId, later);
      kept = moved;
      held = inDateOrder(
        week.map((run) =>
          run === session
            ? as(later, later.templateId, session)
            : run === later
              ? moved
              : run
        )
      );
    }
  }
  return (keepsWeekend ? held : withoutWeekend(held)).map((run) => {
    if (!isHard(run)) return run;
    const first = firstStep(run.templateId, sessions);
    if (run !== kept) return as(run, easyInPlaceOf(first));
    return first === run.templateId ? run : as(run, first);
  });
}

/* ─── The first run back ────────────────────────────────────────── */

/** The longest first run back that takes a long run's day. A Tropos
 *  heuristic. */
const FIRST_RUN_MAX_MINUTES = 40;

/** The first run back is an easy one: where the plan has the long run on
 *  that day, it changes places with the next easy run of the week. Most
 *  plans have the long run on the week's last running day, with no easy run
 *  after it: it is then an easy run, no longer than the week's others, and
 *  the long run comes back the week after. */
function longRunNotFirst(
  week: ScheduledRunDay[],
  /** The day of the first run back. */
  firstRun: string
): ScheduledRunDay[] {
  const ahead = inDateOrder(week).filter((run) => (run.date ?? "") >= firstRun);
  const first = ahead[0];
  if (first?.type !== "long" || first.date !== firstRun) return week;
  const easy = ahead.find(isPlainEasy);
  if (easy)
    return inDateOrder(
      week.map((run) =>
        run === first
          ? as(easy, plainEasy(easy.templateId), first)
          : run === easy
            ? as(first, first.templateId, easy)
            : run
      )
    );
  const usual = Math.max(
    0,
    ...week
      .filter(isPlainEasy)
      .map((run) => templateOf(run.templateId)?.estimatedDuration ?? 0)
  );
  const id = easyWithin(Math.min(FIRST_RUN_MAX_MINUTES, usual || 30));
  return week.map((run) => (run === first ? as(run, id) : run));
}

/** Whether the runs hold a long run on `day`. */
const ranLongOn = (runs: readonly DatedRun[], day: string) =>
  runs.some(
    (run) =>
      run.date === day &&
      (run.templateId ? templateOf(run.templateId)?.type : run.activityType) ===
        "long"
  );

/* ─── The week ──────────────────────────────────────────────────── */

/** The lengths a plain easy run comes in, shortest first. */
const EASY_MINUTES: readonly number[] = [
  ...new Set(
    RUN_TEMPLATES.filter(
      (t) => t.id === easyRunWithin(t.estimatedDuration)
    ).map((t) => t.estimatedDuration)
  ),
].sort((a, b) => a - b);

interface EasyRun {
  /** Its length in the plan. */
  own: number;
  /** The shortest and the longest it may be. */
  least: number;
  most: number;
}

/**
 * `total` minutes shared out over a week's easy runs: each starts at its
 * shortest, and the one furthest under its own length grows a step at a time
 * while the week is nearer the total for it. So a week of six runs of 30
 * minutes steps up by one run at a time, not by an hour, and a larger total
 * never makes any run shorter.
 */
function sharedOut(easy: readonly EasyRun[], total: number): number[] {
  const given = easy.map((run) => Math.min(run.own, run.least, run.most));
  for (;;) {
    let grows = -1;
    let to = 0;
    easy.forEach((run, i) => {
      const next = EASY_MINUTES.find((minutes) => minutes > given[i]);
      if (next === undefined || next > Math.min(run.own, run.most)) return;
      // Of two as far under, the later one: the first run back stays short.
      if (grows < 0 || given[i] / run.own <= given[grows] / easy[grows].own) {
        grows = i;
        to = next;
      }
    });
    const sum = given.reduce((minutes, run) => minutes + run, 0);
    if (grows < 0 || sum + (to - given[grows]) / 2 > total) return given;
    given[grows] = to;
  }
}

/** How far a week's other running may be over what was run before the
 *  break: the 15% a week may rise by (Run24 (6)). */
const WEEK_RISE_CAP = 1.15;

/** What was done lately, as the plan's weeks are worked out from it. */
interface LatelyOnReturn {
  /** For the week as a whole: as much as before the break, for as long as
   *  the return's short weeks sit in the month it is read from. They cost a
   *  5K runner on six runs their hard sessions for four weeks. */
  week: DoneLately;
  /** For its long run: what was run, but in the first week back, which has
   *  only the runs before the break to go by. */
  longRun: DoneLately;
}

/** How near the running they gave the month before a break is that same
 *  running. A Tropos heuristic. */
const NEAR_STATED = 0.9;

/** What they were running before the break. A break in the plan's first
 *  weeks has only a run or two saved before it, so for as long as the month
 *  before the break reaches back past the plan, the running they gave when
 *  it was made counts too, up to the week the plan opened on: a marathoner
 *  on seven hours a week, ill on day 3, was given weeks of 20-minute runs
 *  and then nearly double. Their hard sessions are then the plan's to say:
 *  two days of it hold none. A month that held about as much as they gave
 *  stands for itself: with B5 a week opens on all of it, and taking the
 *  larger of the two gave ten minutes more for a day more off. */
function ranBefore(
  { lastRun, before }: ComingBack,
  { baseline, sizing, openingRung, weekRuns }: PlanOnReturn
): RunningBefore {
  if (!baseline || lastRun >= dayAfter(baseline.confirmedAt, RECENT_RUN_DAYS))
    return before;
  const { longestRunKm, longestRunMinutes, weeklyMinutes } = baseline;
  const week = weekRuns(mondayOf(baseline.confirmedAt));
  const long = week.find(isPlainLong);
  const opening = long
    ? sizeOf(long.templateId, sizing)
    : sizing.rungs[Math.max(0, openingRung)];
  const stated = shorter(
    {
      km: longestRunKm ?? (longestRunMinutes * opening.km) / opening.minutes,
      minutes: longestRunMinutes,
    },
    opening
  );
  const others = week
    .filter((run) => !isPlainLong(run))
    .reduce((sum, run) => sum + sizing.minutesOf(run.templateId), 0);
  const statedOthers = Math.min(weeklyMinutes - longestRunMinutes, others);
  return {
    ...before,
    longestKm: Math.max(before.longestKm, stated.km),
    longestMinutes: Math.max(before.longestMinutes, stated.minutes),
    otherMinutes:
      before.otherMinutes >= statedOthers * NEAR_STATED
        ? before.otherMinutes
        : statedOthers,
    ranHard: before.ranHard || baseline.experience === "regular",
  };
}

/** What a return makes of a plan's weeks. */
export interface OnReturn {
  doneLately: (weekKey: string, done: DoneLately) => LatelyOnReturn;
  /** Whether week `weekKey` gives up easy minutes before a session where the
   *  running lately holds it under the plan's (`fitWeekToRunningBaseline`):
   *  through the return, and while its short weeks can be read in the climb
   *  (`shapesWeekOf`). */
  sparesSessions: (weekKey: string) => boolean;
  /** The week `weekKey` a runner coming back is given, from the plan's own
   *  (`week`), every fit applied. `climbed` is how many minutes their long
   *  run may be by the runs done, where that is known (`runningClimb`). */
  week: (
    week: ScheduledRunDay[],
    weekKey: string,
    climbed?: number | null
  ) => ScheduledRunDay[];
}

export function onReturn(plan: PlanOnReturn): OnReturn {
  const { comingBack } = plan;
  if (!comingBack)
    return {
      doneLately: (_, done) => ({ week: done, longRun: done }),
      sparesSessions: () => false,
      week: (week) => week,
    };
  // Read on first use: a plan's own weeks (`weekRuns`) are laid out after
  // this is made.
  let read: OnReturn | undefined;
  const ramp = () => (read ??= rampOf(comingBack, plan));
  return {
    doneLately: (weekKey, done) => ramp().doneLately(weekKey, done),
    sparesSessions: (weekKey) => ramp().sparesSessions(weekKey),
    week: (week, weekKey, climbed) => ramp().week(week, weekKey, climbed),
  };
}

function rampOf(read: ComingBack, plan: PlanOnReturn): OnReturn {
  const { sizing } = plan;
  const before = ranBefore(read, plan);
  const comingBack: ComingBack = { ...read, before };
  const { back, lastRun, daysOff, climbsFrom } = comingBack;
  const first = returnStarts(back);
  const veryLong = daysOff >= VERY_LONG_BREAK_DAYS;
  const runs = plan.runs ?? [];
  /** The runs read say nothing of the weeks before the first of them. */
  const readFrom = runs.reduce(
    (first, { date }) => (date && date < first ? date : first),
    plan.readOn
  );
  const indexOf = (weekKey: string) =>
    Math.max(0, wholeWeeksBetween(first, weekKey));
  const longest: RunSize = {
    km: before.longestKm,
    minutes: before.longestMinutes,
  };
  const minutesPerKm = longest.km > 0 ? longest.minutes / longest.km : Infinity;
  /** The longest run before the break as a rung of the ladder: one within
   *  5% of it was done (`DONE_RUNG_SHARE`). */
  const longestDone = scaled(longest, 1 / DONE_RUNG_SHARE);

  /** The longest of what was run from `from` to the day before `to`, or null
   *  with nothing run. */
  const longestRun = (from: string, to: string): RunSize | null => {
    const sizes = runs
      .filter((run) => run.date && run.date >= from && run.date < to)
      .map((run) => ({
        km: (run.distance ?? 0) / 1000,
        minutes: (run.duration ?? 0) / 60,
      }));
    return sizes.length > 0 ? sizes.reduce(longer) : null;
  };
  /** The longest of a week of the return, to step up from: what it was
   *  given. Once the week has gone by, more where they ran further, and a
   *  rung less where they ran less, so the next holds there: 8 km, a 10
   *  missed, then 12 was half as far again as anything in the month. */
  const longestIn = (weekKey: string): RunSize | null => {
    const planned = plan.weekRuns(weekKey).find(isPlainLong)?.templateId;
    if (!planned) return null;
    const own = sizeOf(longHeldTo(planned, longMost(weekKey), sizing), sizing);
    // An easy run in its place is as far as its minutes go.
    const given = { ...own, km: own.km || own.minutes / minutesPerKm };
    const next = dayAfter(weekKey, 7);
    if (!plan.runs || next > plan.readOn || next <= readFrom) return given;
    const ran = longestRun(weekKey, next) ?? { km: 0, minutes: 0 };
    const done = scaled(given, DONE_RUNG_SHARE);
    const wasDone =
      ran.km > 0 ? ran.km >= done.km : ran.minutes >= done.minutes;
    return longer(ran, wasDone ? given : plus(given, scaled(RUNG, -1)));
  };

  /** The most week `weekKey`'s long run may be: the first a share of the
   *  longest before the break, and each after it a rung over the longest of
   *  the return's own so far (`longestIn`). Within a month of the longest
   *  run before the break it may take a longer step (`longStepFrom`) where
   *  the week's share is longer too. */
  const reached = new Map<string, RunSize>();
  const longMost = (weekKey: string): RunSize => {
    const known = reached.get(weekKey);
    if (known) return known;
    const index = indexOf(weekKey);
    const at = returnWeekOf(comingBack, weekKey);
    const sharedLong = plus(scaled(longest, at?.share ?? 1), HALF_RUNG);
    const soFar = Array.from({ length: index }, (_, i) =>
      longestIn(dayAfter(first, 7 * i))
    )
      // Back at the plan's week, a longer run of their own counts as well.
      .concat(at ? [] : [longestRun(back, weekKey)])
      .filter((size) => size !== null);
    let most = sharedLong;
    if (soFar.length > 0) {
      const longestBack = soFar.reduce(longer);
      const isPastMonth =
        !!climbsFrom ||
        dayAfter(weekKey, 6) > dayAfter(lastRun, LONGEST_RECENT_RUN_DAYS);
      const rung = plus(longestBack, RUNG);
      most = isPastMonth
        ? rung
        : longer(
            rung,
            shorter(sharedLong, plus(longestBack, longStepFrom(longestBack)))
          );
    } else if (climbsFrom) most = shorter(most, plus(climbsFrom, RUNG));
    if (at) most = shorter(most, longestDone);
    const start = veryLong
      ? sizing.rungs[Math.max(0, plan.openingRung - 1 + index)]
      : undefined;
    if (start) most = shorter(most, start);
    reached.set(weekKey, most);
    return most;
  };

  /** A first back-to-back weekend put off by the return starts at the
   *  plan's first size, not at the size the weekends had climbed to without
   *  them: 150 minutes before a 255-minute long run was a 100K runner's
   *  first ever, a fortnight before the taper. */
  const asNextWeekend = (run: ScheduledRunDay): ScheduledRunDay => {
    if (before.backToBack || !isBackToBack(run)) return run;
    const weekends = plan.weekends?.() ?? [];
    const given = weekends.filter(
      ({ weekKey }) => indexOf(weekKey) > weeksOfReturn(comingBack)
    );
    const nth = given.findIndex(({ weekKey }) => weekKey === run.weekKey);
    const id = weekends[Math.max(0, nth)]?.templateId;
    return id && sizing.minutesOf(id) < sizing.minutesOf(run.templateId)
      ? as(run, id)
      : run;
  };

  /** Whether the return's last week, the one before `weekKey`, held the
   *  hard session its plan's week had. */
  const gaveLastHard = (weekKey: string) => {
    const lastKey = dayAfter(weekKey, -7);
    const last = plan.weekRuns(lastKey);
    const at = returnWeekOf(comingBack, lastKey);
    return (
      !at ||
      // A week off is over in the week they are back.
      (at.of === 1 && before.ranHard) ||
      !last.some(isHard) ||
      withFewerHard(last, at, comingBack, undefined, plan.sessions).some(isHard)
    );
  };

  const week: OnReturn["week"] = (planned, weekKey, climbed) => {
    if (weekKey < mondayOf(back) || planned.some((run) => run.type === "race"))
      return planned;
    const longest = longMost(weekKey);
    const held = (rows: ScheduledRunDay[]) =>
      rows.map((run) => {
        if (!isPlainLong(run)) return run;
        const ramp = longHeldTo(run.templateId, longest, sizing);
        const id = climbed
          ? longHeldTo(ramp, { km: 0, minutes: climbed }, sizing)
          : ramp;
        return id === run.templateId ? run : as(run, id);
      });
    const at = returnWeekOf(comingBack, weekKey);
    if (!at) {
      const isFirstAfter = indexOf(weekKey) <= weeksOfReturn(comingBack);
      if (!isFirstAfter) return held(planned.map(asNextWeekend));
      // One more hard session than the return's last week, which held none
      // for someone who had run none before it, or whose session came too
      // soon in it.
      const sessions = gaveLastHard(weekKey)
        ? planned
        : withFewerHard(
            planned,
            { week: 0, of: 0, share: 1, hard: 1 },
            { ...comingBack, before: { ...before, ranHard: true } },
            undefined,
            plan.sessions
          );
      return held(
        (before.backToBack ? sessions : withoutWeekend(sessions)).map((run) =>
          isPlainEasy(run) &&
          sizing.minutesOf(run.templateId) > LONGEST_EASY_MINUTES
            ? as(run, easyWithin(LONGEST_EASY_MINUTES))
            : run
        )
      );
    }

    // The first run back is the one already run, or the first planned.
    const isBackWeek = mondayOf(back) === weekKey;
    const firstRun = !isBackWeek
      ? undefined
      : runs.some((run) => (run.date ?? "") >= back)
        ? back
        : inDateOrder(planned).find((run) => (run.date ?? "") >= back)?.date;
    const fewer = withFewerHard(
      planned,
      at,
      comingBack,
      firstRun,
      plan.sessions
    );
    // Someone who ran last week's long run and missed the runs since keeps
    // this week's on its day: a week apart is how far apart they always are.
    const keepsLongRun = daysOff < SHORT_BREAK_DAYS && ranLongOn(runs, lastRun);
    const rows =
      firstRun && !ranLongOn(runs, back) && !keepsLongRun
        ? longRunNotFirst(fewer, firstRun)
        : fewer;

    // Strides on the run the plan has them on, else in place of a session,
    // else on any run long enough.
    const canStride = rows.filter(
      (run) =>
        isPlainEasy(run) &&
        (run.date ?? "") >= back &&
        run.date !== firstRun &&
        sizing.minutesOf(run.templateId) >= STRIDES_RUN_MINUTES
    );
    const daysOf = (runsOf: readonly ScheduledRunDay[]) =>
      new Set(runsOf.map((run) => run.dayIndex));
    const stridesDays = daysOf(planned.filter((r) => hasStrides(r.templateId)));
    const hardDays = daysOf(planned.filter(isHard));
    const strides =
      canStride.find((run) => stridesDays.has(run.dayIndex)) ??
      (rows.some(isHard) || stridesDays.size + hardDays.size === 0
        ? undefined
        : (canStride.find((run) => hardDays.has(run.dayIndex)) ??
          canStride[0]));

    // The week's running besides its long run: a share of the plan's, or of
    // what they ran before the break where a taper or lighter week is under
    // it, or a plan they weren't following is well over it. The hard session
    // is a whole one, so the easy runs give way to it, minute for minute with
    // the easy run it would be in a week with none. A week whose longest run
    // is an easy one counts it as the long run, as `otherMinutes` does.
    const besides = planned
      .filter((run) => !isPlainLong(run))
      .map((run) => sizing.minutesOf(run.templateId));
    const others =
      besides.reduce((sum, minutes) => sum + minutes, 0) -
      (planned.some(isPlainLong) ? 0 : Math.max(0, ...besides));
    const ran = others > 0 ? before.otherMinutes / others : 1;
    const share = Math.min(
      1,
      at.share * (ran >= 1 ? ran : Math.min(1, ran * WEEK_RISE_CAP))
    );
    const most = Math.min(
      veryLong
        ? USEFUL_RUN_MINUTES + 10 * indexOf(weekKey)
        : LONGEST_EASY_MINUTES,
      Math.max(USEFUL_RUN_MINUTES, longestDone.minutes)
    );
    const easy = inDateOrder(rows).filter(isPlainEasy);
    const own = easy.map((run) => sizing.minutesOf(run.templateId));
    const session = rows.find(isHard);
    const asEasy = session
      ? sizing.minutesOf(easyInPlaceOf(session.templateId))
      : 0;
    const total = own.reduce((sum, minutes) => sum + minutes, asEasy);
    const given = sharedOut(
      easy.map((run, i) => ({
        own: own[i],
        least: run === strides ? STRIDES_RUN_MINUTES : USEFUL_RUN_MINUTES,
        most: run === strides ? Math.min(most, LONGEST_WITH_STRIDES) : most,
      })),
      share * total - asEasy
    );
    return held(
      rows.map((run) => {
        const i = easy.indexOf(run);
        if (i < 0) return run;
        const id = easyWithin(given[i]);
        const next = run === strides ? withStrides(id) : id;
        return next === run.templateId ? run : as(run, next);
      })
    );
  };

  return {
    sparesSessions: (weekKey) =>
      weekKey >= mondayOf(back) && shapesWeekOf(comingBack, weekKey),
    doneLately: (weekKey, done) => {
      if (weekKey < mondayOf(back) || !holdsClimbOf(comingBack, weekKey))
        return { week: done, longRun: done };
      const isFirst = indexOf(weekKey) === 0;
      const asBefore: DoneLately = {
        ...done,
        longestKm: Math.max(done.longestKm ?? 0, before.longestKm),
        longestMinutes: Math.max(
          done.longestMinutes ?? 0,
          before.longestMinutes
        ),
        otherMinutes: Math.max(done.otherMinutes ?? 0, before.otherMinutes),
        lastWeekDone: done.lastWeekDone || isFirst,
      };
      return { week: asBefore, longRun: isFirst ? asBefore : done };
    },
    week,
  };
}

/* ─── While something hurts, or ill (D2) ─────────────────────────── */

/** An easy run of half a session's minutes, for a cold: the longest
 *  everyday easy run no longer than half of it, and ten minutes at the
 *  least. A run-walk session, which has no shorter form, goes to the
 *  ladder's first. Half is a Tropos heuristic. */
function halfAnEasyRun(templateId: string): string {
  if (/^run_(walk|nonstop)_/.test(templateId)) return "run_walk_1";
  const half = (templateOf(templateId)?.estimatedDuration ?? 30) / 2;
  return easyWithin(Math.min(EVERYDAY_EASY_MINUTES, half));
}

/** An easy run with nothing in it but easy running: no strides or pick-ups,
 *  and an ultra's second long day an easy run of 50 minutes at most. */
const onlyEasy = (id: string) =>
  templateOf(id)?.config.backToBack ? easyInPlaceOf(id) : plainEasy(id);

/** What a week is paused with. */
export interface PausedWeekContext {
  /** The first day the pause changes, "YYYY-MM-DD". */
  from: string;
  /** Whether a run is done, where its own status does not say. */
  isDone?: (run: ScheduledRunDay) => boolean;
  /** The highest long run the block has held (`RunPlan.blockInputs`). */
  held?: HeldLongRun | null;
  /** The run and walk ladder's days of this week. */
  ladder?: readonly ScheduledRunDay[];
}

/**
 * A week of the plan as a pause leaves it (`runPause.ts`), and the pause
 * with the long run's ceiling set the first time a long run is met. Only the
 * runs still to do from `from` change; a run done, skipped or moved out of
 * the week stays as it is, and so does a race, which is the person's to
 * decide on. A session the person chose for a day goes with the rest: every
 * run is easy.
 */
export function pausedWeek(
  week: readonly ScheduledRunDay[],
  pause: RunPause,
  { from, isDone, held, ladder = [] }: PausedWeekContext
): { runDays: ScheduledRunDay[]; pause: RunPause } {
  const open = (run: ScheduledRunDay) =>
    getScheduledRunStatus(run) === "planned" &&
    run.type !== "race" &&
    (!run.date || run.date >= from) &&
    !isDone?.(run);
  if (runsAreOff(pause) || pause.kind === "ladder") {
    const kept = week.filter((run) => !open(run));
    const steps =
      pause.kind === "ladder"
        ? ladder.filter(
            (step) =>
              (step.date ?? "") >= from &&
              !kept.some((run) => run.date === step.date)
          )
        : [];
    return { runDays: inDateOrder([...kept, ...steps]), pause };
  }
  const sessionOf = (run: ScheduledRunDay) =>
    run.userOverride || run.templateId;
  let long = pause.long;
  if (pause.kind === "sore" && !long)
    for (const run of week) {
      // The highest of the week, a long run already done in it included.
      const ceiling = longRunCeiling(sessionOf(run), held);
      if (ceiling) long = ceiling;
    }
  const eased = (id: string): string => {
    if (pause.kind === "cold") return halfAnEasyRun(id);
    switch (templateOf(id)?.type) {
      case "long":
        return longRunWithin(id, long ?? {});
      case "tempo":
      case "intervals": {
        // No longer than an easier week gives it ("I'm tired"): what hurts
        // is not run on for longer than tired legs are.
        const easy = easyInPlaceOf(id);
        return easy < EASY_TEMPLATE_ID ? easy : EASY_TEMPLATE_ID;
      }
      default:
        return onlyEasy(id);
    }
  };
  return {
    runDays: week.map((run) => {
      if (!open(run)) return run;
      const templateId = eased(sessionOf(run));
      if (templateId === run.templateId && !run.userOverride) return run;
      // What said why the plan's own session was shorter goes with it.
      const {
        userOverride: _chosen,
        clashesWithLift,
        timeLimit: _limit,
        trainingBasis: _basis,
        ...plain
      } = as(run, templateId);
      return plain.type === "long" && clashesWithLift
        ? { ...plain, clashesWithLift }
        : plain;
    }),
    pause: long && !pause.long ? { ...pause, long } : pause,
  };
}

/* ─── A rebuild ─────────────────────────────────────────────────── */

/** A long run's size: its km, or its minutes for one planned in time. */
function longSize(
  run: ScheduledRunDay
): { km?: number; minutes: number } | null {
  if (run.type !== "long") return null;
  const template = templateOf(run.userOverride ?? run.templateId);
  if (template?.type !== "long") return null;
  return {
    km: template.config.targetDistanceKm,
    minutes:
      template.config.targetDurationMinutes ?? template.estimatedDuration,
  };
}

/** The plain long run of a size: a returning runner's holds no race pace. */
const plainLongOf = (run: ScheduledRunDay): string => {
  const id = run.userOverride ?? run.templateId;
  const km = templateOf(id)?.config.racePaceBlocks
    ? templateOf(id)?.config.targetDistanceKm
    : undefined;
  if (km === undefined) return id;
  return (
    RUN_TEMPLATES.find(
      (t) =>
        t.type === "long" &&
        t.config.targetDistanceKm === km &&
        !t.config.racePaceBlocks
    )?.id ?? id
  );
};

/** A run still to come that the plan may change: not done, skipped or
 *  swapped by the person, on `today` or after it. */
const isAhead = (run: ScheduledRunDay, today: string) =>
  !run.completed &&
  !run.userOverride &&
  (!run.status || run.status === "planned") &&
  (run.date ?? "") >= today;

/**
 * A week rebuilt for a return, over the days it kept (`previous`):
 *
 *   - a run the person moved keeps its new day and takes the size the
 *     return gives its old one: a choice of Saturday is no choice of 24 km
 *     after three weeks away;
 *   - strides already run this week aren't asked for twice;
 *   - its long run is never longer than the one it replaces
 *     (`noLongerThanReplaced`).
 *
 * `generated` is the week as the return makes it, before the days kept.
 */
export function rebuiltForReturn(
  week: ScheduledRunDay[],
  options: {
    generated: readonly ScheduledRunDay[];
    previous: readonly ScheduledRunDay[];
    comingBack: ComingBack;
    today: string;
    weekKey: string;
  }
): ScheduledRunDay[] {
  const { generated, previous, comingBack, today, weekKey } = options;
  if (!returnWeekOf(comingBack, weekKey))
    return noLongerThanReplaced(week, previous);
  const kept = new Set(previous);
  const long = generated.find((run) => run.type === "long");
  const sized = week.map((run) => {
    if (!kept.has(run) || !run.movedFromDate || !isAhead(run, today))
      return run;
    const given =
      generated.find((other) => other.date === run.movedFromDate) ??
      (run.type === "long" ? long : undefined);
    return given && given.templateId !== run.templateId
      ? { ...as(run, given.templateId), id: run.id }
      : run;
  });
  const strided = sized.some(
    (run) =>
      kept.has(run) &&
      (run.date ?? "") >= comingBack.back &&
      hasStrides(run.templateId) &&
      !isAhead(run, today)
  );
  const plain = strided
    ? sized.map((run) =>
        !kept.has(run) && hasStrides(run.templateId)
          ? as(run, plainEasy(run.templateId))
          : run
      )
    : sized;
  return noLongerThanReplaced(plain, previous);
}

/**
 * On the way back from a break, a rebuilt week's long run is never longer
 * than the one it replaces: "Rebuild my plan" gave 16 km in place of 14 to
 * a marathon runner back four to six weeks before the race. `previous` is
 * the days of the same week the rebuild was given; the ones it kept are in
 * `week` as they were.
 */
export function noLongerThanReplaced(
  week: ScheduledRunDay[],
  previous: readonly ScheduledRunDay[]
): ScheduledRunDay[] {
  const kept = new Set(previous);
  const rebuilt = week.find((run) => !kept.has(run) && longSize(run) !== null);
  if (!rebuilt) return week;
  const replaced = previous.find(
    (run) => run.weekKey === rebuilt.weekKey && longSize(run) !== null
  );
  const before = replaced && longSize(replaced);
  const now = longSize(rebuilt)!;
  if (!before || (now.km === undefined) !== (before.km === undefined))
    return week;
  const longer =
    now.km !== undefined ? now.km > before.km! : now.minutes > before.minutes;
  if (!longer) return week;
  const templateId = plainLongOf(replaced!);
  return week.map((run) =>
    run === rebuilt
      ? {
          ...run,
          templateId,
          id: generateScheduledRunId(
            { dayIndex: run.dayIndex, templateId },
            run.weekKey!
          ),
        }
      : run
  );
}
