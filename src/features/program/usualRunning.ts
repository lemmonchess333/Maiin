/**
 * The running a new plan starts from (C2, 23 December 2026): the person's
 * usual training week, read from their saved runs.
 *
 * It was the last four weeks, whatever they held. After a race those are the
 * taper, race week and the recovery: 106 minutes a week with a longest run of
 * 105, from which a marathon opened on three 10-minute runs and a 16 km
 * Sunday. And someone two weeks into recording their runs had them divided
 * by four.
 */
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  eligibleRuns,
  LAYOFF_DETRAINED_DAYS,
  LONGEST_RECENT_RUN_DAYS,
  RECENT_RUN_DAYS,
  type DatedRun,
} from "./layoffDetection";
import type { RaceDistance, RunPlan } from "./programTypes";
import { raceVerdict, type RacedPlan } from "./raceVerdict";
import {
  recoveryWeeksForDistance,
  TAPER_WEEKS_BY_DISTANCE,
} from "./runPlanTiming";

/** How far back the saved runs are read for the usual week: four training
 *  weeks behind the longest taper, race week and recovery a plan gives (a
 *  100K's three, one and five), and one more for the days either side. */
export const USUAL_RUNNING_DAYS = 98;

const shift = (key: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(key), days));

/** A race, with the days of its taper, race week and recovery, first to
 *  last. */
interface Race {
  distance: RaceDistance;
  date: string;
  /** No run stands for it: they tapered, and there was no race to recover
   *  from. */
  missed?: boolean;
}
interface RaceSpan extends Race {
  from: string;
  to: string;
}
function raceSpan(race: Race): RaceSpan {
  const raceWeek = localWeekKey(parseLocalDate(race.date));
  return {
    ...race,
    from: shift(raceWeek, -7 * TAPER_WEEKS_BY_DISTANCE[race.distance]),
    to: shift(
      raceWeek,
      7 * (1 + (race.missed ? 0 : recoveryWeeksForDistance(race.distance))) - 1
    ),
  };
}

const RACE_TEMPLATES = new Map<string, RaceDistance>(
  RUN_TEMPLATES.filter((t) => t.type === "race").map((t) => [
    t.id,
    t.id.replace(/_race$/, "") as RaceDistance,
  ])
);

/** The races the plan built to: the one it holds, and the ones run as a
 *  plan's race. A parkrun or a race outside a plan had no taper of ours, so
 *  its week is a week like any other. Whether the plan's own race was run is
 *  `raceVerdict`'s to say, and one nobody has said anything of counts: a
 *  marathon run without the app opened the next plan on a 20 km long run a
 *  week later. */
function planRaces(
  runs: readonly DatedRun[],
  plan: RunPlan | null | undefined,
  programme: RacedPlan | null | undefined
): Race[] {
  const run: Race[] = runs.flatMap((r) => {
    const distance = r.templateId && RACE_TEMPLATES.get(r.templateId);
    return distance && r.date ? [{ distance, date: r.date }] : [];
  });
  // The race the plan holds, and the one just run where a save has put the
  // next on it since, or taken the plan away.
  const held = [
    plan?.raceGoal,
    programme?.raceRun,
    plan?.recoveryRace,
    programme?.recoveringFrom,
  ].flatMap((race) =>
    race && race.distance in TAPER_WEEKS_BY_DISTANCE
      ? [
          {
            distance: race.distance as RaceDistance,
            targetDate: race.targetDate,
          },
        ]
      : []
  );
  return [
    ...run,
    ...held.map(({ distance, targetDate }) => {
      const said = programme
        ? raceVerdict(programme, targetDate, runs)
        : runs.some((r) => r.date === targetDate)
          ? "run"
          : "no-show";
      return {
        distance,
        date: targetDate,
        missed: said === "not-run" || said === "no-show",
      };
    }),
  ];
}

/** The shortest race a person tags themselves that counts as a half or
 *  longer, km: a half's 21.1 as a watch measures it. */
const HALF_OR_LONGER_KM = 20;

/** The race a saved run was, if it was one that asks for a recovery: a
 *  plan's own of any distance, or one tagged a race of a half or longer. */
function racedAt(run: DatedRun): { distance: RaceDistance; date: string }[] {
  if (!run.date) return [];
  const planned = RACE_TEMPLATES.get(run.templateId ?? "");
  if (planned) return [{ distance: planned, date: run.date }];
  const km = (run.distance ?? 0) / 1000;
  return run.activityType === "race" && km >= HALF_OR_LONGER_KM
    ? [{ distance: km >= 40 ? "marathon" : "half", date: run.date }]
    : [];
}

/** A break that started with a race and ended during its recovery. A new
 *  goal can outlive the easy weeks stored on the plan, so also read the run. */
export function raceBeforeBreak(
  runs: readonly DatedRun[] | null | undefined,
  lastRun: string,
  back: string
): { distance: RaceDistance; targetDate: string } | null {
  const race = (runs ?? [])
    .filter((run) => run.date === lastRun)
    .flatMap(racedAt)
    .find((race) => back <= raceSpan(race).to);
  return race ? { distance: race.distance, targetDate: race.date } : null;
}

/** B4, C2: the last day of the recovery from the races run by `onKey`, or
 *  null with none still going: the weeks after a race that the plan's own
 *  recovery takes (`recoveryWeeksForDistance`), which a new plan holds easy.
 *  `raceBehind` is the race the plan itself eases back from: one saved as an
 *  ordinary run, or ticked by hand, had the next plan's first week open on a
 *  fartlek, and one older than the runs read held nothing. */
export function racedUntil(
  runs: readonly DatedRun[] | null | undefined,
  onKey: string,
  raceBehind?: { distance: string; targetDate: string } | null
): string | null {
  const behind =
    raceBehind &&
    raceBehind.targetDate <= onKey &&
    raceBehind.distance in TAPER_WEEKS_BY_DISTANCE
      ? [
          {
            distance: raceBehind.distance as RaceDistance,
            date: raceBehind.targetDate,
          },
        ]
      : [];
  const ends = [
    ...(runs ?? [])
      .filter((run) => run.date && run.date <= onKey)
      .flatMap(racedAt),
    ...behind,
  ]
    .map((race) => raceSpan(race).to)
    .sort();
  return ends.at(-1) ?? null;
}

export interface UsualRunning {
  /** The runs of the weeks read, and how many of those weeks held one. */
  count: number;
  activeWeeks: number;
  /** The training weeks read: four, or fewer since the first run. */
  weeks: number;
  averageWeeklyMinutes: number;
  averageWeeklyKm: number;
  longestMinutes: number;
  longestKm: number;
  latestDate: string | null;
  /** A race's taper, race week and recovery were left out of them. */
  skippedRace: boolean;
  /** What a week ran besides its longest run, on average, and the most one
   *  of the weeks ran in all. */
  otherMinutes: number;
  biggestWeekMinutes: number;
  /** The training of the seven days before today, a race aside. */
  lastWeekMinutes: number;
  /** How much of it to start from now: all of it, or less where a half or
   *  longer has just been raced (`startShareOf`). */
  startShare: StartShare;
  /** The usual week as it stood on the last run before the latest break of
   *  `LAYOFF_DETRAINED_DAYS`; null with no such break on record. */
  beforeBreak: UsualRunning | null;
}

/** The share of the longest run, and of the rest of the week. */
export interface StartShare {
  long: number;
  other: number;
}
const ALL: StartShare = { long: 1, other: 1 };

/**
 * How much of their usual week someone who has just raced a half or longer
 * starts from; that week is then from before the taper. Once the recovery is
 * over, three quarters, the share of the build its last week asks for
 * (`RECOVERY_STEPS`), and half the longest run after a marathon or longer,
 * whose recovery holds no run over 40 minutes. Half of each while the
 * recovery runs. Started at all of it, a marathon runner four weeks after the
 * race opened on 30 km. It stands for the week after the recovery: by then
 * the month's own runs say more. Tropos heuristics: no trial sets the running
 * after a race.
 */
function startShareOf(spans: readonly RaceSpan[], asOfKey: string): StartShare {
  const raced = spans.filter(
    (span) =>
      !span.missed &&
      span.date <= asOfKey &&
      span.distance !== "5k" &&
      span.distance !== "10k" &&
      asOfKey < shift(span.to, 8)
  );
  if (raced.length === 0) return ALL;
  if (raced.some((span) => asOfKey <= span.to))
    return { long: 0.5, other: 0.5 };
  return {
    long: raced.some((span) => span.distance !== "half") ? 0.5 : 0.75,
    other: 0.75,
  };
}

/**
 * The usual training week on `asOfKey`: the average of the last four weeks
 * (`RECENT_RUN_DAYS`) of training days, leaving out a plan's taper, race
 * week and recovery, and the longest run. Never a day before the first saved
 * run, so two weeks of runs are read as two weeks, and never past a break
 * of `LAYOFF_DETRAINED_DAYS`: the running before one is not the running a
 * person does now. That is kept apart, in `beforeBreak`, for the plan that
 * climbs back to it.
 *
 * The longest run is the longest of the 30 days to today, as the plan reads
 * it everywhere (`LONGEST_RECENT_RUN_DAYS`), and with a race left out no
 * longer than the longest training run of the weeks read: the race itself
 * is not a long run to start from. Just after a race it is that training run,
 * whose share is what a plan starts from (`startShareOf`). `programme` says
 * whether a race with no run saved was run (`planRaces`).
 */
export function usualRunning(
  runs: readonly DatedRun[],
  asOfKey: string,
  plan?: RunPlan | null,
  programme?: RacedPlan | null
): UsualRunning {
  const eligible = eligibleRuns(runs)
    .filter((run) => run.date! <= asOfKey)
    .sort((a, b) => b.date!.localeCompare(a.date!));
  // Back from today to the first run since a break.
  let first: string | null = null;
  let lastBefore: string | null = null;
  for (const run of eligible) {
    if (run.date! <= shift(first ?? asOfKey, -LAYOFF_DETRAINED_DAYS)) {
      lastBefore = run.date!;
      break;
    }
    first = run.date!;
  }
  const spans = planRaces(runs, plan, programme).map(raceSpan);
  const inSpan = (day: string) =>
    spans.some((span) => day >= span.from && day <= span.to);
  // The training days read, latest first.
  const days: string[] = [];
  let skippedRace = false;
  for (
    let day = asOfKey;
    first !== null && day >= first && days.length < RECENT_RUN_DAYS;
    day = shift(day, -1)
  )
    if (inSpan(day)) skippedRace = true;
    else days.push(day);
  // A race with no training weeks before it on record left nothing out.
  if (days.length === 0) skippedRace = false;
  const weekOf = new Map(days.map((day, i) => [day, Math.floor(i / 7)]));
  const counted = eligible.filter((run) => weekOf.has(run.date!));
  const minutes = (run: DatedRun) => (run.duration ?? 0) / 60;
  const km = (run: DatedRun) => (run.distance ?? 0) / 1000;
  const total = (of: (run: DatedRun) => number) =>
    counted.reduce((sum, run) => sum + of(run), 0);
  const weeks = Math.ceil(days.length / 7);
  const monthFrom = shift(asOfKey, 1 - LONGEST_RECENT_RUN_DAYS);
  const month = eligible.filter(
    (run) => first !== null && run.date! >= first && run.date! >= monthFrom
  );
  const startShare = skippedRace ? startShareOf(spans, asOfKey) : ALL;
  const longest = (of: (run: DatedRun) => number) => {
    const inWeeks = Math.max(0, ...counted.map(of));
    if (startShare !== ALL) return inWeeks;
    const inMonth = Math.max(0, ...month.map(of));
    return skippedRace ? Math.min(inMonth, inWeeks) : inMonth;
  };
  const weekMinutes = Array.from({ length: weeks }, (_, week) =>
    counted.filter((run) => weekOf.get(run.date!) === week).map(minutes)
  );
  const sum = (values: readonly number[]) =>
    values.reduce((all, value) => all + value, 0);
  return {
    count: counted.length,
    activeWeeks: weekMinutes.filter((week) => week.length > 0).length,
    weeks,
    averageWeeklyMinutes: weeks > 0 ? total(minutes) / weeks : 0,
    averageWeeklyKm: weeks > 0 ? total(km) / weeks : 0,
    longestMinutes: longest(minutes),
    longestKm: longest(km),
    latestDate: counted[0]?.date ?? null,
    skippedRace,
    otherMinutes:
      weeks > 0
        ? sum(weekMinutes.map((week) => sum(week) - Math.max(0, ...week))) /
          weeks
        : 0,
    biggestWeekMinutes: Math.max(0, ...weekMinutes.map(sum)),
    lastWeekMinutes: sum(
      eligible
        .filter(
          (run) =>
            run.date! >= shift(asOfKey, -7) &&
            run.date! < asOfKey &&
            !RACE_TEMPLATES.has(run.templateId ?? "") &&
            !spans.some((span) => !span.missed && span.date === run.date)
        )
        .map(minutes)
    ),
    startShare,
    beforeBreak:
      lastBefore !== null &&
      lastBefore > shift(asOfKey, -USUAL_RUNNING_DAYS + 7 * 2)
        ? usualRunning(runs, lastBefore, plan, programme)
        : null,
  };
}
