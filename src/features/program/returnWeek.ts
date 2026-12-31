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
 * Back from an illness, or from runs taken off because running hurt, the
 * first seven days are easy however short the spell was: the first run 30
 * minutes at most, no strides, and the first long run an hour at most, five
 * days or more after the day back (`startsLow`, D2). Back from anything that
 * hurt, the first harder session is a flat steady one, and hills wait
 * (`hillsFrom`). After the run and walk ladder a day is kept between runs
 * for two weeks, the days come back one a week, and the fourth week is an
 * easier one (`alternateWeeks`).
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
  type LongRunSize,
} from "@/lib/adjustWeek";
import { runsAreOff, soreForLong, type RunPause } from "@/lib/runPause";
import { getScheduledRunStatus } from "@/lib/scheduledRunStatus";
import { plannedRunMinutes } from "./runTimeLimits";
import { STARTER_STAGE_TEMPLATE_IDS } from "./starterPlan";
import {
  easyDaysOf,
  hillsFrom,
  LAYOFF_DETRAINED_DAYS,
  holdsClimbOf,
  LONG_GAP_DAYS,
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
    ? easyDaysOf(comingBack) < SHORT_BREAK_DAYS &&
      !comingBack.startsLow &&
      !comingBack.fromPain
      ? 0
      : 1
    : comingBack.daysOff < 21
      ? 1
      : comingBack.daysOff < VERY_LONG_BREAK_DAYS
        ? 2
        : 3;

/** The share of the plan's running a low start's first week holds at the
 *  most: 75% after a week off or less (RunVermont, `SHARES`). */
const LOW_START_SHARE = 0.75;

/** Whether week `week` back, from 0, is the easier one of the climb from the
 *  run and walk ladder, the fourth: as much as the second. The plan's own
 *  step-back weeks follow it. A Tropos heuristic. */
const EASIER_WEEK = 3;
const isEasierWeek = ({ alternateWeeks }: ComingBack, week: number) =>
  !!alternateWeeks && week === EASIER_WEEK;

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
  const share = returnShare(
    daysOff,
    isEasierWeek(comingBack, week) ? week - 2 : week
  );
  return week >= of
    ? null
    : {
        week: week + 1,
        of,
        share:
          comingBack.startsLow && week === 0
            ? Math.min(share, LOW_START_SHARE)
            : share,
        hard:
          week < easyWeeks(comingBack) || isEasierWeek(comingBack, week)
            ? 0
            : 1,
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

/**
 * Whether a run goes by feel, with no pace to hit: the first hard one back
 * (`firstHardBack`), whatever kind it is. Only a tempo at the runner's own
 * goal pace (`racePaceWorkFor`) keeps its pace: that one is the race's, and
 * the rest come from a fitness of before the break.
 */
export const goesByFeel = (
  state: KeptRunWeeks | null | undefined,
  run: ScheduledRunDay | null | undefined,
  racePace: { kind: string } | null | undefined
): boolean => racePace?.kind !== "tempo" && firstHardBack(state, run);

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
  /** The race it builds to, "YYYY-MM-DD". */
  raceDate?: string;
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
 *  has them and is long enough on the way back (`STRIDES_RUN_MINUTES`). */
export const plainEasy = (id: string) => id.replace(/_(strides|pickups)$/, "");
const withStrides = (id: string) => {
  const strided = `${plainEasy(id)}_strides`;
  return (templateOf(strided)?.estimatedDuration ?? 0) >= STRIDES_RUN_MINUTES
    ? strided
    : id;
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

/** The sessions run uphill or down. */
const isHilly = (id: string) => /^(hills|climbs|downhill)_/.test(id);

/** The first harder session back from something that hurt, and what stands in
 *  for hills until they are due: a flat steady 20 minutes. A Tropos
 *  heuristic. */
const FLAT_SESSION = "tempo_20";

/** The longest easy run that takes a hard session's place. */
const EVERYDAY_EASY_MINUTES = 50;
export const easyInPlaceOf = (templateId: string) =>
  easyWithin(
    Math.min(
      EVERYDAY_EASY_MINUTES,
      templateOf(templateId)?.estimatedDuration ?? USEFUL_RUN_MINUTES
    )
  );

/** The days from the first run back to a hard session, where the first week
 *  back holds one: the day after it is easy too. A Tropos heuristic. */
const CLEAR_OF_FIRST_RUN_DAYS = 2;

/** The days from a session a return moves to the race: the day before one is
 *  easy too. Only a race early in its week has the week before it reach that
 *  day. A Tropos heuristic. */
const CLEAR_OF_RACE_DAYS = 2;
export const clearOfRace = (
  day: string | undefined,
  raceDate: string | undefined
) => !day || !raceDate || dayAfter(day, CLEAR_OF_RACE_DAYS) <= raceDate;

/** The back-to-back weekend as an easy day before its long run. */
const withoutWeekend = (week: readonly ScheduledRunDay[]) =>
  week.map((run) =>
    isBackToBack(run) ? as(run, easyInPlaceOf(run.templateId)) : run
  );

/**
 * A week with the hard sessions a return leaves it: one, or none. The one
 * is on its first step, and falls no sooner than the easy weeks before it
 * take: a session planned sooner changes places with a later easy run that
 * has a day clear of the long run and of the race, and with none the week
 * holds no hard session. Nor does it where the person had run none before
 * the break. Each of the rest is an easy run no longer than its own first
 * step, so a week with fewer never holds more running.
 */
function withFewerHard(
  week: readonly ScheduledRunDay[],
  at: ReturnWeek,
  comingBack: ComingBack,
  /** The day of the first run back, where this week holds it. */
  firstRun: string | undefined,
  { sessions, raceDate }: Pick<PlanOnReturn, "sessions" | "raceDate">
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
        clearOf(run.dayIndex, longDays) &&
        clearOfRace(run.date, raceDate)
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
    const id = comingBack.fromPain ? FLAT_SESSION : first;
    return id === run.templateId ? run : as(run, id);
  });
}

/* ─── The first run back ────────────────────────────────────────── */

/** The longest first run back that takes a long run's day. A Tropos
 *  heuristic. */
const FIRST_RUN_MAX_MINUTES = 40;

/** A low start's first days, from the day back: the most its first run is,
 *  how many hold no strides and no hard running, and how many hold no long
 *  run. A few days of fever were followed by the full run that day, strides
 *  the next and 26 km two days later. Tropos heuristics. */
const LOW_START_RUN_MINUTES = 30;
const LOW_START_EASY_DAYS = 7;
const CLEAR_OF_LOW_START_DAYS = 5;

/** The most a low start's first long run is, and the share of the longest
 *  run before it that the second may be, back from an illness. Tropos
 *  heuristics. */
const LOW_START_LONG_MINUTES = 60;
const LOW_START_LONG_SHARE = 0.75;

/** The first run back is an easy one: where the plan has the long run on
 *  that day, it changes places with the next easy run of the week. Most
 *  plans have the long run on the week's last running day, with no easy run
 *  after it: it is then an easy run, no longer than the week's others, and
 *  the long run comes back the week after. */
function longRunNotFirst(
  week: ScheduledRunDay[],
  /** The day of the first run back. */
  firstRun: string,
  /** The first day a long run may be on, where that is later. */
  from = dayAfter(firstRun, 1)
): ScheduledRunDay[] {
  const ahead = inDateOrder(week).filter((run) => (run.date ?? "") >= firstRun);
  const first = ahead.find((run) => run.type === "long");
  if (!first || (first.date ?? "") >= from) return week;
  const easy = ahead.find(
    (run) => isPlainEasy(run) && (run.date ?? "") >= from
  );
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

/** The runs of a week with a day between any two, and `more` of the rest:
 *  off the run and walk ladder, someone went from alternate days to three
 *  days in a row. The long run stays, and of two easy runs side by side the
 *  later one; a Monday beside the last Sunday counts, the weeks being alike.
 *  George 2024 (`runPause.ts`) has run and walk on alternate days; keeping it
 *  into the first weeks of the plan is a Tropos heuristic. */
function alternateDays(
  week: readonly ScheduledRunDay[],
  more = 0,
  /** The easy runs that may go. */
  mayGo: (run: ScheduledRunDay) => boolean = () => true
): ScheduledRunDay[] {
  const stays = (run: ScheduledRunDay) => !isPlainEasy(run) || !mayGo(run);
  const kept = week.filter((run) => run.date && stays(run));
  const beside = (run: ScheduledRunDay) =>
    kept.some(
      (other) =>
        other.date === run.date ||
        other.date === dayAfter(run.date!, 1) ||
        other.date === dayAfter(run.date!, -1) ||
        other.date === dayAfter(run.date!, 6)
    );
  for (const run of inDateOrder(week).reverse())
    if (run.date && isPlainEasy(run) && !beside(run)) kept.push(run);
  const rest = inDateOrder(week).filter((run) => !kept.includes(run));
  return inDateOrder([...kept, ...rest.slice(0, Math.max(0, more))]);
}

/** Whether the runs hold a long run on `day`. */
const ranLongOn = (runs: readonly DatedRun[], day: string) =>
  runs.some(
    (run) =>
      run.date === day &&
      (run.templateId ? templateOf(run.templateId)?.type : run.activityType) ===
        "long"
  );

/**
 * The first day the long run may be on for someone coming back: after
 * `firstRun`, the day of their first run back where the week holds it, and
 * clear of a low start. "" where it may be on any.
 */
export function longRunFrom(
  comingBack: ComingBack,
  runs: readonly DatedRun[],
  firstRun: string | undefined
): string {
  const { back, lastRun, daysOff, pausedFrom, startsLow } = comingBack;
  // Someone who ran last week's long run and missed the runs since keeps
  // this week's on its day: a week apart is how far apart they always are.
  // Not after something hurt or an illness: the first run is an easy one.
  const keepsLongRun =
    !pausedFrom && daysOff < SHORT_BREAK_DAYS && ranLongOn(runs, lastRun);
  if (ranLongOn(runs, back) || keepsLongRun) return "";
  return [
    firstRun ? dayAfter(firstRun, 1) : "",
    startsLow ? dayAfter(back, CLEAR_OF_LOW_START_DAYS) : "",
  ].sort()[1];
}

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
  { lastRun, before, asAfterDaysOff, pausedFrom }: ComingBack,
  { baseline, sizing, openingRung, weekRuns }: PlanOnReturn
): RunningBefore {
  const until =
    asAfterDaysOff && pausedFrom ? dayAfter(pausedFrom, -1) : lastRun;
  if (!baseline || until >= dayAfter(baseline.confirmedAt, RECENT_RUN_DAYS))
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
  const {
    back,
    lastRun,
    daysOff,
    climbsFrom,
    longestOn,
    asAfterDaysOff,
    startsLow,
  } = comingBack;
  /** The first day a long run may be on (`CLEAR_OF_LOW_START_DAYS`). */
  const longFrom = startsLow
    ? dayAfter(back, CLEAR_OF_LOW_START_DAYS)
    : undefined;
  const lowUntil = startsLow ? dayAfter(back, LOW_START_EASY_DAYS) : "";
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
    const long = plan.weekRuns(weekKey).find(isPlainLong);
    // Too soon after a low start, it was an easy run (`longRunNotFirst`).
    if (!long || (longFrom && (long.date ?? "") < longFrom)) return null;
    const planned = long.templateId;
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
      .filter((size) => size !== null);
    // Back at the plan's week, a longer run of their own counts as well. A
    // low start with no long run given yet has still its first to give.
    const isFirstLong = !!startsLow && soFar.length === 0;
    if (!at && !isFirstLong) {
      const own = longestRun(back, weekKey);
      if (own) soFar.push(own);
    }
    // Two rungs a week within a month of the longest run before the break.
    const longStepUntil = climbsFrom && !asAfterDaysOff ? longestOn : lastRun;
    const isPastMonth =
      !longStepUntil ||
      dayAfter(weekKey, 6) > dayAfter(longStepUntil, LONGEST_RECENT_RUN_DAYS);
    let most = isFirstLong
      ? shorter(sharedLong, {
          km: LOW_START_LONG_MINUTES / minutesPerKm,
          minutes: LOW_START_LONG_MINUTES,
        })
      : sharedLong;
    if (soFar.length > 0) {
      const longestBack = soFar.reduce(longer);
      const rung = plus(longestBack, RUNG);
      const step = plus(longestBack, longStepFrom(longestBack));
      const shareOfLongest = longer(
        step,
        scaled(longest, LOW_START_LONG_SHARE)
      );
      // After an hour at the most, a few days ill have cost the long run
      // little. Nor have the easy weeks after a race, which held it short
      // themselves; something hurt in them, so no more than double.
      const next =
        startsLow && !comingBack.fromPain && daysOff < LONG_GAP_DAYS
          ? shareOfLongest
          : asAfterDaysOff
            ? shorter(
                shareOfLongest,
                scaled(longestRun(back, weekKey) ?? longestBack, 2)
              )
            : step;
      most = isPastMonth ? rung : longer(rung, shorter(sharedLong, next));
    } else if (climbsFrom)
      most = shorter(
        most,
        plus(climbsFrom, isPastMonth ? RUNG : longStepFrom(climbsFrom))
      );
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

  /** A week from something that hurt with its hills on the flat: a flat
   *  session where they were the week's only hard one, else an easy run. */
  const onTheFlat = (rows: ScheduledRunDay[], weekKey: string) =>
    comingBack.fromPain && weekKey < hillsFrom(comingBack)
      ? rows.map((run) =>
          !isHard(run) || !isHilly(run.templateId)
            ? run
            : rows.some((other) => isHard(other) && !isHilly(other.templateId))
              ? as(run, easyInPlaceOf(run.templateId))
              : as(run, FLAT_SESSION)
        )
      : rows;

  /** The week's first run back, or undefined where they are back already:
   *  the one run since `back`, or the first planned from then on. It may be
   *  in a week after `back`'s own, which had no run left. */
  const firstRunIn = (rows: readonly ScheduledRunDay[], weekKey: string) => {
    const isSince = (day: string | undefined) => (day ?? "") >= back;
    const ran = runs.some((run) => isSince(run.date));
    if (mondayOf(back) === weekKey && ran) return back;
    const keys = [];
    for (let key = mondayOf(back); key < weekKey; key = dayAfter(key, 7))
      keys.push(key);
    return ran ||
      keys.some((key) => plan.weekRuns(key).some((run) => isSince(run.date)))
      ? undefined
      : inDateOrder(rows).find((run) => isSince(run.date))?.date;
  };

  /** A week with the first long run where a low start or a first run back
   *  lets it be. */
  const longRunLater = (
    rows: ScheduledRunDay[],
    weekKey: string,
    firstRun: string | undefined
  ) => {
    const from = longRunFrom(comingBack, runs, firstRun);
    return from <= weekKey
      ? rows
      : longRunNotFirst(rows, firstRun ?? back, from);
  };

  /** The first days of a low start (`LOW_START_RUN_MINUTES`). */
  const lowStart = (rows: ScheduledRunDay[], firstRun: string | undefined) =>
    startsLow
      ? rows.map((run) => {
          const day = run.date ?? "";
          if (day < back || day >= lowUntil) return run;
          const easy = isHard(run)
            ? easyInPlaceOf(run.templateId)
            : isPlainEasy(run)
              ? plainEasy(run.templateId)
              : run.templateId;
          const id =
            day === firstRun &&
            isPlainEasy({ ...run, templateId: easy, type: "easy" })
              ? easyWithin(
                  Math.min(LOW_START_RUN_MINUTES, sizing.minutesOf(easy))
                )
              : easy;
          return id === run.templateId ? run : as(run, id);
        })
      : rows;

  /** Whether the return's last week, the one before `weekKey`, held the
   *  hard session its plan's week had. */
  const gaveLastHard = (weekKey: string) => {
    const lastKey = dayAfter(weekKey, -7);
    const last = plan.weekRuns(lastKey);
    const at = returnWeekOf(comingBack, lastKey);
    return (
      !at ||
      // A week off is over in the week they are back.
      (at.of === 1 && before.ranHard && !startsLow && !comingBack.fromPain) ||
      !last.some(isHard) ||
      withFewerHard(last, at, comingBack, undefined, plan).some(isHard)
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
    const firstRun = firstRunIn(planned, weekKey);
    const { alternateWeeks } = comingBack;
    /** Off the run and walk ladder, the days come back one a week, none in
     *  the easier one. */
    const daysBack = (rows: ScheduledRunDay[]) => {
      if (!alternateWeeks) return rows;
      const index = indexOf(weekKey);
      const easier = index >= EASIER_WEEK ? 1 : 0;
      return alternateDays(rows, index + 1 - easier - alternateWeeks);
    };
    if (!at) {
      const isFirstAfter = indexOf(weekKey) <= weeksOfReturn(comingBack);
      // After the ladder a second hard session waits as the hills do.
      const oneHard = !!alternateWeeks && weekKey < hillsFrom(comingBack);
      // An hour's easy run is the most in the two weeks after the return: the
      // first may be the plan's step-back week, and the next then held one
      // of 75 minutes, half as much again as any since the break.
      const withinAnHour = (run: ScheduledRunDay) =>
        isPlainEasy(run) &&
        sizing.minutesOf(run.templateId) > LONGEST_EASY_MINUTES
          ? as(run, easyWithin(LONGEST_EASY_MINUTES))
          : run;
      if (!isFirstAfter && !oneHard) {
        const isSecondAfter = indexOf(weekKey) <= weeksOfReturn(comingBack) + 1;
        const own = planned.map(asNextWeekend);
        return onTheFlat(
          held(isSecondAfter ? own.map(withinAnHour) : own),
          weekKey
        );
      }
      // One more hard session than the return's last week, which held none
      // for someone who had run none before it, or whose session came too
      // soon in it.
      const sessions =
        !oneHard && gaveLastHard(weekKey)
          ? planned
          : withFewerHard(
              planned,
              { week: 0, of: 0, share: 1, hard: 1 },
              { ...comingBack, before: { ...before, ranHard: true } },
              undefined,
              plan
            );
      const after = held(
        daysBack(before.backToBack ? sessions : withoutWeekend(sessions)).map(
          withinAnHour
        )
      );
      return onTheFlat(
        lowStart(longRunLater(after, weekKey, firstRun), firstRun),
        weekKey
      );
    }

    const fewer = withFewerHard(planned, at, comingBack, firstRun, plan);
    const rows = daysBack(longRunLater(fewer, weekKey, firstRun));

    // Strides on the run the plan has them on, else in place of a session,
    // else on any run long enough. None before a harder session is due where
    // something hurt.
    const canStride = rows.filter(
      (run) =>
        isPlainEasy(run) &&
        (run.date ?? "") >= (lowUntil || back) &&
        !(comingBack.fromPain && at.hard === 0) &&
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
    return lowStart(
      held(
        rows.map((run) => {
          const i = easy.indexOf(run);
          if (i < 0) return run;
          const id = easyWithin(given[i]);
          const next = run === strides ? withStrides(id) : id;
          return next === run.templateId ? run : as(run, next);
        })
      ),
      firstRun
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

const LADDER_SESSION = /^run_(walk|nonstop)_/;

/** An easy run of about half a session's minutes, for a cold: the longest
 *  everyday easy run no longer than half of it, 20 minutes at the least, and
 *  null for one half of which is 10 minutes, which comes off. A run-walk
 *  session, which has no shorter form, goes to the ladder's first. Half is a
 *  Tropos heuristic. */
function halfAnEasyRun(templateId: string): string | null {
  if (LADDER_SESSION.test(templateId)) return STARTER_STAGE_TEMPLATE_IDS[0];
  const half = (templateOf(templateId)?.estimatedDuration ?? 30) / 2;
  return half <= USEFUL_RUN_MINUTES / 2
    ? null
    : easyWithin(
        Math.min(EVERYDAY_EASY_MINUTES, Math.max(USEFUL_RUN_MINUTES, half))
      );
}

/** The stage of the run and walk ladder before `stage` with less running at a
 *  time: its sixth and seventh are the same running. */
export function easierStage(stage: number): number {
  const longest = (of: number) =>
    Math.max(
      0,
      ...(templateOf(STARTER_STAGE_TEMPLATE_IDS[of - 1])?.config.runWalk
        ?.runSecs ?? [])
    );
  for (let of = stage - 1; of >= 1; of--)
    if (longest(of) < longest(stage)) return of;
  return stage;
}

/** An easy run with nothing in it but easy running: no strides or pick-ups,
 *  and an ultra's second long day an easy run of 50 minutes at most. A
 *  session of the run and walk ladder is the one before it: the ladder went
 *  on from 5 minutes' running at a time to 20 for someone who said each week
 *  that it still hurt. One stage is a Tropos heuristic. */
function onlyEasy(id: string): string {
  if (LADDER_SESSION.test(id)) {
    const at = STARTER_STAGE_TEMPLATE_IDS.findIndex((stage) => stage === id);
    return at < 0 ? id : STARTER_STAGE_TEMPLATE_IDS[easierStage(at + 1) - 1];
  }
  return templateOf(id)?.config.backToBack ? easyInPlaceOf(id) : plainEasy(id);
}

/** The longest a long run is while something hurts. Two rungs under is 40%
 *  off 10 km and 12% off 32: a marathoner was left 28 km, a 100K runner
 *  three and a half hours. A Tropos heuristic. */
const SORE_LONG_MOST_MINUTES = 90;

/** The share of a long run at the ladder's foot that is left of it, as an
 *  easy run: there is no shorter rung. A Tropos heuristic. */
const SORE_SHORTEST_LONG_SHARE = 0.75;

/**
 * The long run of a week while something hurts, by its id: always shorter
 * than the week's own, two rungs under the highest the block has held,
 * `SORE_LONG_MOST_MINUTES` at the most, and never longer than the one given
 * the week before (`before`, `RunPause.long`), whichever ladder either is on.
 */
function soreLongRun(
  templateId: string,
  minutesOf: (templateId: string) => number,
  held: HeldLongRun | null | undefined,
  before: LongRunSize | undefined
): string {
  const own = templateOf(templateId);
  const km = own?.config.targetDistanceKm;
  const ceiling = longRunCeiling(templateId, held) ?? {};
  const minutes = Math.min(SORE_LONG_MOST_MINUTES, before?.minutes ?? Infinity);
  // Against a run of the same ladder by its own size, since the pace a run
  // is timed at moves a little from week to week.
  const kmIn = (most: number) =>
    km ? (most * km) / minutesOf(templateId) + 0.01 : Infinity;
  const id = longRunWithin(templateId, {
    km: Math.min(
      ceiling.km ?? Infinity,
      kmIn(SORE_LONG_MOST_MINUTES),
      before?.km ?? kmIn(minutes)
    ),
    minutes: Math.min(ceiling.minutes ?? Infinity, minutes),
  });
  return id !== templateId && minutesOf(id) < minutesOf(templateId)
    ? id
    : easyWithin(
        Math.max(
          USEFUL_RUN_MINUTES,
          Math.min(minutes, SORE_SHORTEST_LONG_SHARE * minutesOf(templateId))
        )
      );
}

/** Easy runs of `own` minutes each held to `most` in all: the longest gives
 *  way a step at a time down to 20 minutes, and then the last comes off, a
 *  run a week staying. */
function easedWithin(own: readonly number[], most: number): (number | null)[] {
  const given: (number | null)[] = [...own];
  const total = () => given.reduce<number>((sum, m) => sum + (m ?? 0), 0);
  while (total() > most) {
    const longest = Math.max(...given.map((minutes) => minutes ?? 0));
    const shorter = EASY_MINUTES.filter((m) => m < longest).at(-1);
    if (shorter !== undefined && shorter >= USEFUL_RUN_MINUTES)
      given[given.lastIndexOf(longest)] = shorter;
    else {
      const last = given.map((minutes) => minutes !== null).lastIndexOf(true);
      if (given.filter((minutes) => minutes !== null).length <= 1) break;
      given[last] = null;
    }
  }
  return given;
}

/** What a week is paused with. */
export interface PausedWeekContext {
  /** The first day the pause changes, "YYYY-MM-DD". */
  from: string;
  /** Whether a run is done, where its own status does not say. */
  isDone?: (run: ScheduledRunDay) => boolean;
  /** The highest long run the block has held (`RunPlan.blockInputs`). */
  held?: HeldLongRun | null;
  /** The pace the plan's long runs are timed at, seconds a km. Without one,
   *  the templates' own. */
  paceSPerKm?: number | null;
  /** The run and walk ladder's days of this week. */
  ladder?: readonly ScheduledRunDay[];
}

/**
 * A week of the plan as a pause leaves it (`runPause.ts`), and the pause
 * with the long run it gave (`RunPause.long`), which the weeks after hold to
 * until it is better. Only the
 * runs still to do from `from` change; a run done, skipped or moved out of
 * the week stays as it is, and so does a race, which is the person's to
 * decide on. A session the person chose for a day goes with the rest: every
 * run is easy.
 */
export function pausedWeek(
  week: readonly ScheduledRunDay[],
  pause: RunPause,
  { from, isDone, held, paceSPerKm, ladder = [] }: PausedWeekContext
): { runDays: ScheduledRunDay[]; pause: RunPause } {
  // One skipped, or let go in a crowded week, can be put back on its day, and
  // comes back as the pause has it: "Restore to plan" gave someone sore the
  // tempo they had skipped before they said so.
  const isToDo = (run: ScheduledRunDay) =>
    getScheduledRunStatus(run) === "planned";
  const open = (run: ScheduledRunDay) =>
    (isToDo(run) || getScheduledRunStatus(run) === "skipped") &&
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
  const minutesOf = (id: string) => {
    const template = templateOf(id);
    return template ? plannedRunMinutes(template, paceSPerKm) : 0;
  };
  let long = pause.long;
  // Only the week's one long run sets the size the next is held to.
  const isLong = (id: string) =>
    templateOf(id)?.type === "long" && !templateOf(id)?.config.backToBack;
  const eased = (id: string): string | null => {
    if (pause.kind === "cold") return halfAnEasyRun(id);
    switch (templateOf(id)?.type) {
      case "long":
        return soreLongRun(
          id,
          minutesOf,
          held,
          pause.long ?? (pause.most && { minutes: pause.most.run })
        );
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
  // A cold's runs of 10 minutes come off, but the longest where that would
  // leave the week without one.
  const longestFirst = week
    .filter((run) => open(run) && isToDo(run))
    .sort((a, b) => minutesOf(sessionOf(b)) - minutesOf(sessionOf(a)));
  const runsLeft = longestFirst.some((run) => eased(sessionOf(run)) !== null);
  const easedWeek = week.flatMap((run) => {
    if (!open(run)) return run;
    const own = sessionOf(run);
    const templateId =
      eased(own) ??
      (!runsLeft && run === longestFirst[0]
        ? easyWithin(USEFUL_RUN_MINUTES)
        : null);
    if (templateId === null) return [];
    if (pause.kind === "sore" && isLong(own)) {
      const km = templateOf(templateId)?.config.targetDistanceKm;
      long = { ...(km ? { km } : {}), minutes: minutesOf(templateId) };
    }
    if (templateId === run.templateId && !run.userOverride) return run;
    // What said why the plan's own session was shorter goes with it.
    const {
      userOverride: _chosen,
      clashesWithLift,
      timeLimit: _limit,
      trainingBasis: _basis,
      // Nor is Monday's own run waiting behind it (D4).
      carried: _carried,
      ...plain
    } = as(run, templateId);
    return plain.type === "long" && clashesWithLift
      ? { ...plain, clashesWithLift }
      : plain;
  });
  const stillToRun = (run: ScheduledRunDay) => open(run) && isToDo(run);
  const monday = week.find((run) => run.weekKey)?.weekKey ?? from;
  // Two weeks of it, and there is a day between the runs.
  const spaced = soreForLong(pause, monday)
    ? alternateDays(easedWeek, 0, stillToRun)
    : easedWeek;
  // B7: no run still to do offers a time trial (`trainingBasis`), one whose
  // easy run a pause leaves as it is among them: someone with a sore knee was
  // told the 5 km was theirs to run.
  const unoffered = withinLately(spaced, pause, stillToRun, minutesOf).map(
    (run) => {
      const reason = run.trainingBasis?.reason;
      if (
        (reason !== "trial" && reason !== "trialOffer") ||
        (run.date && run.date < from)
      )
        return run;
      const { trainingBasis: _offer, ...plain } = run;
      return plain;
    }
  );
  return {
    runDays: unoffered,
    pause: long && long !== pause.long ? { ...pause, long } : pause,
  };
}

/** A sore week with no more running than the person was doing
 *  (`RunPause.most`): "easy running is fine" gave 120 minutes after a week of
 *  90, and the longest run of the month. The runs done count; the easy ones
 *  still to do give way, and a run-walk session has no shorter form. */
function withinLately(
  week: ScheduledRunDay[],
  { kind, most }: RunPause,
  stillToRun: (run: ScheduledRunDay) => boolean,
  minutesOf: (templateId: string) => number
): ScheduledRunDay[] {
  if (kind !== "sore" || !most) return week;
  const own = (run: ScheduledRunDay) =>
    minutesOf(run.userOverride || run.templateId);
  const easy = inDateOrder(week).filter(
    (run) => stillToRun(run) && isPlainEasy(run)
  );
  const others = week.reduce(
    (sum, run) =>
      easy.includes(run) || getScheduledRunStatus(run) === "skipped"
        ? sum
        : sum + own(run),
    0
  );
  const longest = Math.max(USEFUL_RUN_MINUTES, most.run);
  const given = easedWithin(
    easy.map((run) => Math.min(own(run), minutesOf(easyWithin(longest)))),
    most.week - others
  );
  return week.flatMap((run) => {
    const minutes = given[easy.indexOf(run)];
    if (minutes === undefined) return run;
    if (minutes === null) return [];
    return minutes === own(run) ? run : as(run, easyWithin(minutes));
  });
}

/* ─── A rebuild ─────────────────────────────────────────────────── */

/** A long run's size: its km, or its minutes for one planned in time. */
export function longSize(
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
 *     (`noLongerThanReplaced`), but on the day a spell of something hurting
 *     in the easy weeks after a race is over (`asAfterDaysOff`).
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
  // Better today: the long run it takes the place of was eased from one the
  // race had held short already.
  return comingBack.asAfterDaysOff && comingBack.back === today
    ? plain
    : noLongerThanReplaced(plain, previous);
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

/** The week with its long run no longer than the longest of `held`, or a
 *  rung over it where it `climbs`. One planned in time is held to its
 *  minutes, one in distance to its km. */
export function longRunNoLongerThan(
  week: ScheduledRunDay[],
  held: readonly NonNullable<ReturnType<typeof longSize>>[],
  { climbs }: { climbs: boolean }
): ScheduledRunDay[] {
  const long = week.find(
    (run) =>
      longSize(run) !== null &&
      !templateOf(run.userOverride ?? run.templateId)?.config.backToBack
  );
  if (!long) return week;
  const now = longSize(long)!;
  const inKm = now.km !== undefined;
  const of = (size: { km?: number; minutes: number }) =>
    inKm ? size.km! : size.minutes;
  const alike = held.filter((size) => (size.km !== undefined) === inKm);
  if (alike.length === 0) return week;
  const most =
    Math.max(...alike.map(of)) + (climbs ? (inKm ? RUNG.km : RUNG.minutes) : 0);
  if (of(now) <= most) return week;
  const fits = RUN_TEMPLATES.filter(
    ({ type, config }) =>
      type === "long" && !config.backToBack && !config.racePaceBlocks
  )
    .flatMap(({ id }) => {
      const size = longSize({
        ...long,
        templateId: id,
        userOverride: undefined,
      });
      return size && (size.km !== undefined) === inKm && of(size) <= most
        ? [{ id, size: of(size) }]
        : [];
    })
    .sort((a, b) => b.size - a.size)[0];
  if (!fits) return week;
  return week.map((run) =>
    run === long
      ? {
          ...run,
          templateId: fits.id,
          id: generateScheduledRunId(
            { dayIndex: run.dayIndex, templateId: fits.id },
            run.weekKey!
          ),
        }
      : run
  );
}
