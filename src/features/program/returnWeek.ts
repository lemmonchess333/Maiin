/**
 * What a runner's first weeks back from a break hold: the one place the
 * rules live, for a race plan, a plan with no race date, the rollover and
 * the rebuild, so each gives the same week for the same runs.
 *
 * `layoffDetection.ts` says what the return is (`comingBackOn`: the last run
 * before the break, the day back, and how far it is eased). This says what
 * that makes of a week:
 *
 *   - after 21 days or more (`detrained`), Run15's climb: the long run opens
 *     a rung under the plan's own opening and climbs a rung a week, the easy
 *     runs from 20 minutes, in every phase of the plan (A1: the climb used
 *     to stop at the taper, which gave someone six weeks away 16 km two
 *     weeks before a marathon);
 *   - after 10 to 13 days with planned runs missed (`eased`), a first week
 *     of easy running with a few strides, about three quarters of the
 *     running the plan had there, then the plan's week with one hard session,
 *     the first step of its ladder, neither with a run past the month's
 *     longest (A2);
 *   - after 14 to 20 days (`reduced`), the same two weeks at about 60% and
 *     then 80%, the first one's long run no more than 60% of the longest of
 *     the 30 days before the break;
 *   - after 7 to 9 days with planned runs missed (`hold`), the plan's own
 *     week, no hard session above the last one done and no first race-pace
 *     session.
 *
 * A return only ever takes hard running out of a week or makes it smaller
 * (`onlyHardThePlanHolds`), its first run is an easy one, and its weeks
 * never hold more running after more days off (`atMostWeek`).
 *
 * WHY. A single run longer than the longest of the 30 days before it went
 * with more injuries: rate ratio 1.64 for more than 10 to 30% longer, 2.28
 * for more than double (Frandsen 2025, doi 10.1136/bjsports-2024-109380,
 * 5,205 runners; observational, median 9.5 years of running). No trial sets
 * the steps back after 7 to 20 days off: those here are Tropos heuristics,
 * and the shares (`returnShare`) sit between what two coaches give.
 *
 * Pure: a week in, a week out. Nothing here reads the clock or the runs.
 */
import {
  addLocalDays,
  generateScheduledRunId,
  localDateString,
  localWeekKey,
  parseLocalDate,
  weekPosition,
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
  EASED_GAP_DAYS,
  type ComingBack,
  type DatedRun,
} from "./layoffDetection";
import type { ScheduledRunDay } from "./programTypes";
import { easyRunWithin } from "./runningBaseline";
import { clearOf } from "./runPlacement";

const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id);

/* ─── After 21 days or more (Run15, A1) ─────────────────────────── */

/** An easy run's minutes in the week back (Run15, deep dive D11): ten under
 *  the base 30, and ten more each week after. */
const RETURN_EASY_MINUTES = 20;
export const returnEasyMinutes = (weeksSinceReturn: number): number =>
  RETURN_EASY_MINUTES + 10 * weeksSinceReturn;

/** The long run's highest rung `weeksSinceReturn` weeks after coming back:
 *  the plan's opening rung less one in the week back, and one rung more each
 *  week after, whatever phase the plan has reached. */
export function returnLongRung(
  weeksSinceReturn: number,
  openingRung: number
): number {
  return Math.max(0, openingRung - 1 + weeksSinceReturn);
}

/**
 * The most a returning runner's long run may be, from the longest run of the
 * 30 days before it (`longestCompletedRunInWindow`): one rung over it, 2 km
 * on the distance ladder and 15 minutes on the time one, as the climb steps
 * anywhere else (Run24 (6)). Where those days hold only short runs that is
 * what binds, not the opening rung: 12 km after a month whose longest run
 * was 3 km is nearly four times it. With no run at all in them the opening
 * rung (`openingSize`, on the plan's ladder) stands, as there is nothing
 * else to go by.
 */
export function returnLongCap(
  done: { longestKm: number; longestMinutes: number } | null,
  openingSize: number
): { km: number; minutes: number } {
  return done
    ? { km: done.longestKm + 2, minutes: done.longestMinutes + 15 }
    : { km: openingSize, minutes: openingSize };
}

/** The most a run may be in an eased return's two weeks: the longest run of
 *  the 30 days before the break or since, and up to a tenth more, the size of
 *  step the evidence found no more injuries with (above), so 11.9 km on a
 *  watch still allows 12. The 30 days are the ones before the break, not
 *  before the run: read from the run, the second week after 17 days off had
 *  only the first week back in it and stayed at 60%. */
export const easedLongCap = (done: {
  longestKm: number;
  longestMinutes: number;
}): { km: number; minutes: number } => ({
  km: done.longestKm * 1.1,
  minutes: done.longestMinutes * 1.1,
});

/**
 * An eased return's week with no run past `cap` (`easedLongCap`): its easy
 * runs by their minutes, and its long run where the plan's shortest is still
 * past the cap. The long-run cap picks a rung of the ladder, whose lowest is
 * 6 km: 54 minutes for someone at 9:00 /km whose longest run ever was 30.
 * They get an easy run of the time they have run instead.
 */
export function withinMonthsLongest(
  week: ScheduledRunDay[],
  cap: { km: number; minutes: number }
): ScheduledRunDay[] {
  const held = week.map((run) => {
    const template = templateOf(run.templateId);
    if (
      !template ||
      run.completed ||
      run.userOverride ||
      isRunWalkTemplateId(run.templateId)
    )
      return run;
    const km = template.config.targetDistanceKm;
    const past =
      run.type === "long" && km !== undefined
        ? km > cap.km
        : (run.type === "long" || run.type === "easy") &&
          template.estimatedDuration > cap.minutes;
    const id = past ? easyRunWithin(cap.minutes) : null;
    if (!id) return run;
    return as(run, hasStrides(run.templateId) ? withStrides(id) : id);
  });
  return held.some((run, i) => run !== week[i]) ? held : week;
}

/* ─── After 7 to 20 days (A2) ───────────────────────────────────── */

/** What a return makes of a week. */
export type ReturnWeekKind = "hold" | "eased" | "one-hard" | "detrained";

const dayAfter = (key: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(key), days));

/** The first day a hard session may land on after an eased return: a week
 *  after coming back. A Tropos heuristic. */
export const firstHardDay = (back: string) => dayAfter(back, 7);

/** From this day of the week on (Saturday, Monday being 0), a return leaves
 *  one or two days of its own week, and no hard session fits the week after
 *  it a week on: that week is the first week back too. A Tropos
 *  heuristic. */
const LATE_RETURN_POSITION = 5;

const isLate = (back: string) =>
  weekPosition(parseLocalDate(back).getDay()) >= LATE_RETURN_POSITION;

/** The Monday a return of three weeks or more climbs from: the week after a
 *  return late in its week, whose one or two days left are an easy run and
 *  not the week its long run opens in. Any other return climbs from its own
 *  week, `returnWeek`. */
export function returnClimbsFrom(
  comingBack: ComingBack | null | undefined,
  returnWeek: string
): string {
  return comingBack?.step === "detrained" &&
    isLate(comingBack.back) &&
    localWeekKey(parseLocalDate(comingBack.back)) === returnWeek
    ? dayAfter(returnWeek, 7)
    : returnWeek;
}

/** The kind of week `weekKey` (a Monday) is for a runner coming back, or
 *  null when the return says nothing about it. */
export function returnWeekKind(
  comingBack: ComingBack | null | undefined,
  weekKey: string
): ReturnWeekKind | null {
  if (!comingBack) return null;
  const { back, step } = comingBack;
  const first = localWeekKey(parseLocalDate(back));
  const second = dayAfter(first, 7);
  if (step === "detrained") return weekKey === first ? "detrained" : null;
  if (step === "hold") {
    return weekKey === first || (weekKey === second && back > first)
      ? "hold"
      : null;
  }
  if (weekKey === first) return "eased";
  const late = isLate(back);
  if (weekKey === second) return late ? "eased" : "one-hard";
  return late && weekKey === dayAfter(first, 14) ? "one-hard" : null;
}

/** The run weeks a plan keeps, as `firstHardBack` reads them. */
interface KeptRunWeeks {
  runPlan?: { comingBack?: ComingBack; feelFrom?: string } | null;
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
 * saved run is not on the plan. A time trial already has no pace.
 */
export function firstHardBack(
  state: KeptRunWeeks | null | undefined,
  run: ScheduledRunDay | null | undefined
): boolean {
  const from = state?.runPlan?.feelFrom;
  if (!from || !run?.date || run.date < from || !isHardSession(run))
    return false;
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

/** How long a break is kept for its first hard session, days: well past the 38
 *  the latest one came after, on the plans tried. A Tropos heuristic. */
const FEEL_FROM_DAYS = 70;

/**
 * F3: the day back from a break of three weeks or more whose first hard
 * session is still to come, for the plan to keep (`RunPlan.feelFrom`), or
 * null. The return itself is kept for three weeks (`comingBackOn`) and holds
 * the hard sessions off for longer than that, so the session it was for came
 * with the break forgotten, and with its paces.
 */
export function feelFrom(
  comingBack: ComingBack | null,
  record: KeptRunWeeks | null | undefined,
  /** Local "YYYY-MM-DD". */
  asOf: string
): string | null {
  const from =
    comingBack?.step === "detrained"
      ? comingBack.back
      : record?.runPlan?.feelFrom;
  return from &&
    asOf <= dayAfter(from, FEEL_FROM_DAYS) &&
    !hardSessionBetween(record, from, asOf)
    ? from
    : null;
}

/**
 * The share of the plan's own running a week back holds, or null for a week
 * that holds what the plan does. About 75% in the first week after 10 to 13
 * days off; 60% then 80% after 14 to 20. By the third week it is the plan's.
 *
 * Tropos heuristics, between what coaches give: about 70% of planned running
 * after a full week off and near 50% after two (RunnersConnect,
 * runnersconnect.net/running-interviews/mileage-in-the-bank-can-you-really-
 * run-more-now-to-make-up-for-missed-runs-later), and 75% after a week or
 * less, or 50% then 75% after up to two weeks (RunVermont, a coach's rough
 * guideline, runvermont.org/blog/how-to-get-back-on-track-when-your-
 * marathon-training-takes-a-detour).
 */
export function returnShare(
  comingBack: ComingBack | null | undefined,
  weekKey: string
): number | null {
  // D2: back from something that hurt, or a cold, they ran through. With no
  // gap in the running the week is easy and as long as the plan has it.
  if (
    comingBack?.climb &&
    comingBack.back < dayAfter(comingBack.lastRun, EASED_GAP_DAYS)
  )
    return null;
  const kind = returnWeekKind(comingBack, weekKey);
  const reduced = comingBack?.step === "reduced";
  if (kind === "eased") return reduced ? 0.6 : 0.75;
  return kind === "one-hard" && reduced ? 0.8 : null;
}

/** Whether week `weekKey` is one of the first weeks back after three weeks
 *  or more off that a return of 20 days shapes too, and so may hold no more
 *  than it (`asIfOffTwentyDays`). */
export const boundByTwentyDays = (
  comingBack: ComingBack,
  weekKey: string
): boolean =>
  returnWeekKind({ ...comingBack, step: "reduced" }, weekKey) !== null;

/** The sessions a plan's hard days draw on (`LIBRARY_LADDERS`): each
 *  family's sessions, easiest first, and which families its tempo and
 *  interval days take in turn. */
export interface HardSessions {
  ladders: Readonly<Record<string, readonly string[]>>;
  families: { tempo: readonly string[]; intervals: readonly string[] };
}

/** The families run at a race's pace. */
const RACE_PACE_FAMILIES: ReadonlySet<string> = new Set(["pace5k", "pace10k"]);

type Flavour = "tempo" | "intervals";
const flavourOf = (id: string): Flavour | null => {
  const type = templateOf(id)?.type;
  return type === "tempo" || type === "intervals" ? type : null;
};
const isHard = (run: ScheduledRunDay) =>
  run.type === "tempo" || run.type === "intervals";

/** Whether a run done was a hard one: a race, a tempo or intervals, by its
 *  plan's session or its own type. */
const ranHard = (run: DatedRun) =>
  [run.activityType, run.templateId && templateOf(run.templateId)?.type].some(
    (type) => type === "tempo" || type === "intervals" || type === "race"
  );

/** Where a session stands in the library, or null for one on no ladder (a
 *  base week's light session, a taper's sharpener, a time trial). A session
 *  that fills two steps stands on the lower, or on the higher when `done`. */
function stepOf(
  id: string,
  sessions: HardSessions,
  done = false
): { family: string; rung: number } | null {
  for (const [family, ladder] of Object.entries(sessions.ladders)) {
    const rung = done ? ladder.lastIndexOf(id) : ladder.indexOf(id);
    if (rung >= 0) return { family, rung };
  }
  return null;
}

/** A run of the week as another session, its day the same. */
function as(
  run: ScheduledRunDay,
  templateId: string,
  day: Pick<ScheduledRunDay, "date" | "dayIndex"> = run
): ScheduledRunDay {
  const type = templateOf(templateId)?.type ?? run.type;
  return {
    ...run,
    templateId,
    type,
    date: day.date,
    dayIndex: day.dayIndex,
    id: generateScheduledRunId(
      { dayIndex: day.dayIndex, templateId },
      run.weekKey!
    ),
  };
}

/** The easy run that takes a hard session's place: the longest everyday easy
 *  run no longer than it. */
const EVERYDAY_EASY_MINUTES = [20, 30, 40, 50] as const;
function easyInPlaceOf(templateId: string): string {
  const minutes = templateOf(templateId)?.estimatedDuration ?? 30;
  const held = EVERYDAY_EASY_MINUTES.filter((m) => m <= minutes).at(-1) ?? 20;
  return `easy_${String(held)}`;
}

/** An easy run without its strides or pick-ups, and with strides where it
 *  has them (`stridesVariantOf`'s 30, 40 and 50 minutes). */
const plainEasy = (id: string) => id.replace(/_(strides|pickups)$/, "");
const withStrides = (id: string) => {
  const strided = `${plainEasy(id)}_strides`;
  return templateOf(strided) ? strided : id;
};
const hasStrides = (id: string) => id !== plainEasy(id);

const inDateOrder = (week: readonly ScheduledRunDay[]) =>
  [...week].sort(
    (a, b) =>
      (a.date ?? "").localeCompare(b.date ?? "") ||
      weekPosition(a.dayIndex) - weekPosition(b.dayIndex)
  );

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
  back: string,
  /** The person has run on the day back, or since. */
  hasRun: boolean
): ScheduledRunDay[] {
  const ahead = inDateOrder(week).filter((run) => (run.date ?? "") >= back);
  const first = ahead[0];
  if (first?.type !== "long" || (hasRun && first.date !== back)) return week;
  const plainRuns = (runs: readonly ScheduledRunDay[]) =>
    runs.filter(
      (run) =>
        run.type === "easy" && !templateOf(run.templateId)?.config.backToBack
    );
  const easy = plainRuns(ahead)[0];
  if (!easy) {
    const usual = Math.max(
      0,
      ...plainRuns(week).map(
        (run) => templateOf(run.templateId)?.estimatedDuration ?? 0
      )
    );
    const id = easyRunWithin(Math.min(FIRST_RUN_MAX_MINUTES, usual || 30));
    return id ? week.map((run) => (run === first ? as(run, id) : run)) : week;
  }
  return inDateOrder(
    week.map((run) =>
      run === first
        ? as(easy, plainEasy(easy.templateId), first)
        : run === easy
          ? as(first, first.templateId, easy)
          : run
    )
  );
}

/** The week back: every hard session an easy run of its minutes, an ultra's
 *  second long day one too, the first run an easy one, and strides on one
 *  run, a hard session's place where it can be. */
function easedFirstWeek(
  week: ScheduledRunDay[],
  back: string,
  hasRun: boolean
): ScheduledRunDay[] {
  const hardDays = new Set(week.filter(isHard).map((run) => run.dayIndex));
  const stridesDays = new Set(
    week.filter((run) => hasStrides(run.templateId)).map((run) => run.dayIndex)
  );
  const easy = longRunNotFirst(
    week.map((run) =>
      isHard(run) || templateOf(run.templateId)?.config.backToBack
        ? as(run, easyInPlaceOf(run.templateId))
        : hasStrides(run.templateId)
          ? as(run, plainEasy(run.templateId))
          : run
    ),
    back,
    hasRun
  );
  const later = inDateOrder(easy).filter((run) => (run.date ?? "") >= back);
  const canStride = later.filter(
    (run, i) =>
      (i > 0 || (run.date ?? "") >= firstHardDay(back)) &&
      run.type === "easy" &&
      withStrides(run.templateId) !== run.templateId
  );
  const strides =
    canStride.find((run) => hardDays.has(run.dayIndex)) ??
    canStride.find((run) => stridesDays.has(run.dayIndex));
  return strides
    ? easy.map((run) =>
        run === strides ? as(run, withStrides(run.templateId)) : run
      )
    : easy;
}

/** The plan's plain family for a flavour: its first that is not run at a
 *  race's pace. */
const plainFamily = (flavour: Flavour, sessions: HardSessions) =>
  sessions.families[flavour].find((f) => !RACE_PACE_FAMILIES.has(f));

/** Whether the runs done hold a session of `family`. */
const familyDone = (
  family: string,
  sessions: HardSessions,
  done: readonly DatedRun[]
) =>
  done.some(
    (run) =>
      !!run.templateId && stepOf(run.templateId, sessions)?.family === family
  );

/** The second week: one hard session, a week or more after coming back, on
 *  the first step of its ladder. The rest are easy. A session planned sooner
 *  changes places with a later easy run that has a day clear of the long
 *  run; with none, the week holds no hard session, and nor does it where
 *  the person has not run one before the break: the week after time off is
 *  no week for a first. */
function oneHardWeek(
  week: ScheduledRunDay[],
  back: string,
  sessions: HardSessions,
  done: readonly DatedRun[]
): ScheduledRunDay[] {
  const from = firstHardDay(back);
  const hard = inDateOrder(week).filter(isHard);
  // A time trial would set the paces from a runner not yet back (Eng3
  // call 5), so it is never the one.
  const candidates = done.some(ranHard)
    ? hard.filter((run) => !templateOf(run.templateId)?.config.timeTrial)
    : [];
  let kept = candidates.find((run) => (run.date ?? "") >= from);
  let held = week;
  if (!kept && candidates.length > 0) {
    const session = candidates[0];
    const long = week.filter((run) => run.type === "long");
    const easy = inDateOrder(week).find(
      (run) =>
        run.type === "easy" &&
        (run.date ?? "") >= from &&
        !templateOf(run.templateId)?.config.backToBack &&
        clearOf(
          run.dayIndex,
          long.map((l) => l.dayIndex)
        )
    );
    if (easy) {
      const moved = as(session, session.templateId, easy);
      kept = moved;
      held = inDateOrder(
        week.map((run) =>
          run === session
            ? as(easy, easy.templateId, session)
            : run === easy
              ? moved
              : run
        )
      );
    }
  }
  return held.map((run) => {
    if (!isHard(run)) return run;
    if (run !== kept) return as(run, easyInPlaceOf(run.templateId));
    const step = stepOf(run.templateId, sessions);
    if (!step) return run;
    const flavour = flavourOf(run.templateId);
    const family =
      flavour &&
      RACE_PACE_FAMILIES.has(step.family) &&
      !familyDone(step.family, sessions, done)
        ? (plainFamily(flavour, sessions) ?? step.family)
        : step.family;
    const first = sessions.ladders[family][0];
    return first === run.templateId ? run : as(run, first);
  });
}

/** The week after a short break: each hard session of the first seven days
 *  back no higher on its ladder than the last of its kind done, and at a
 *  race's pace only where that has been run before. */
function heldWeek(
  week: ScheduledRunDay[],
  back: string,
  sessions: HardSessions,
  done: readonly DatedRun[]
): ScheduledRunDay[] {
  const until = firstHardDay(back);
  const lastDone = (flavour: Flavour) =>
    done
      .filter(
        (run) =>
          !!run.templateId &&
          flavourOf(run.templateId) === flavour &&
          stepOf(run.templateId, sessions) !== null
      )
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0]
      ?.templateId;
  return week.map((run) => {
    const date = run.date ?? "";
    const flavour = flavourOf(run.templateId);
    const step = isHard(run) ? stepOf(run.templateId, sessions) : null;
    if (!step || !flavour || date < back || date >= until) return run;
    const last = lastDone(flavour);
    const reached = last ? stepOf(last, sessions, true)!.rung : 0;
    const family =
      RACE_PACE_FAMILIES.has(step.family) &&
      !familyDone(step.family, sessions, done)
        ? (plainFamily(flavour, sessions) ?? step.family)
        : step.family;
    const held = sessions.ladders[family][Math.min(step.rung, reached)];
    return held === run.templateId ? run : as(run, held);
  });
}

/**
 * A planned week as a runner coming back is given it (A2), before the fits
 * that only ever shorten a run. A race week keeps its race and its
 * shake-outs. `done` is the runs saved before the break, for the last hard
 * session of each kind.
 */
export function easedWeek(
  week: ScheduledRunDay[],
  weekKey: string,
  comingBack: ComingBack | null | undefined,
  sessions: HardSessions,
  runs: readonly DatedRun[] | null | undefined
): ScheduledRunDay[] {
  const kind = returnWeekKind(comingBack, weekKey);
  if (!kind || !comingBack || week.some((run) => run.type === "race"))
    return week;
  const { back, lastRun } = comingBack;
  const before = (runs ?? []).filter(
    (run) => !!run.date && run.date <= lastRun
  );
  const hasRun = (runs ?? []).some((run) => (run.date ?? "") >= back);
  switch (kind) {
    case "detrained":
      return firstRunWasLong(runs, back)
        ? week
        : longRunNotFirst(week, back, hasRun);
    case "eased":
      return easedFirstWeek(
        week,
        // The long run the person came back on is done: the week after
        // it is laid as planned.
        firstRunWasLong(runs, back) ? dayAfter(back, 1) : back,
        hasRun
      );
    case "one-hard":
      return oneHardWeek(week, back, sessions, before);
    case "hold":
      return heldWeek(week, back, sessions, before);
  }
}

/**
 * A week a return has shaped with no hard session the plan's own week, once
 * fitted to the person, would not hold: `planned` is that week through the
 * same fits. The plan's session can be too big for someone and give way to
 * an easy run, where the first step of its ladder, which a return puts in
 * its place, fits: a new mother back from ten days off was handed 4 x 1 km,
 * her first hard session, in a week the plan had left easy.
 */
export function onlyHardThePlanHolds(
  week: ScheduledRunDay[],
  planned: readonly ScheduledRunDay[],
  kind: ReturnWeekKind
): ScheduledRunDay[] {
  const hardDays = new Set(planned.filter(isHard).map((run) => run.dayIndex));
  // The second week back holds one, on a day of its own.
  const holds = (run: ScheduledRunDay) =>
    kind === "one-hard" ? hardDays.size > 0 : hardDays.has(run.dayIndex);
  return week.some((run) => isHard(run) && !holds(run))
    ? week.map((run) =>
        isHard(run) && !holds(run)
          ? as(run, easyInPlaceOf(run.templateId))
          : run
      )
    : week;
}

/** Whether the person came back on a long run, which a rebuild of that week
 *  must not plan a second of by moving it on. */
const firstRunWasLong = (
  runs: readonly DatedRun[] | null | undefined,
  back: string
) =>
  (runs ?? []).some(
    (run) =>
      run.date === back &&
      !!run.templateId &&
      templateOf(run.templateId)?.type === "long"
  );

/** Whether a week's long run may hold race-pace blocks on the way back:
 *  never in an eased week or the one after it, and in the first seven days
 *  after a short break only where such a run was done before. */
export function returnAllowsRacePaceLong(
  weekKey: string,
  comingBack: ComingBack | null | undefined,
  runs: readonly DatedRun[] | null | undefined
): boolean {
  const kind = returnWeekKind(comingBack, weekKey);
  if (kind === null) return true;
  return (
    kind === "hold" &&
    (runs ?? []).some(
      (run) =>
        !!run.templateId && !!templateOf(run.templateId)?.config.racePaceBlocks
    )
  );
}

/* ─── While something hurts, or ill (D2) ─────────────────────────── */

/** An easy run of half a session's minutes, for a cold: the longest
 *  everyday easy run no longer than half of it, and ten minutes at the
 *  least. A run-walk session, which has no shorter form, goes to the
 *  ladder's first. Half is a Tropos heuristic. */
const COLD_EASY_MINUTES = [10, ...EVERYDAY_EASY_MINUTES] as const;
function halfAnEasyRun(templateId: string): string {
  if (/^run_(walk|nonstop)_/.test(templateId)) return "run_walk_1";
  const half = (templateOf(templateId)?.estimatedDuration ?? 30) / 2;
  const held = COLD_EASY_MINUTES.filter((m) => m <= half).at(-1) ?? 10;
  return `easy_${String(held)}`;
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

/* ─── How much a week back holds (A2) ───────────────────────────── */

/** The shortest a return makes a run: a useful one. A Tropos heuristic. */
const USEFUL_RUN_MINUTES = 20;

/** A size a long run may be: by its distance where it has one, else by its
 *  minutes. */
interface RunSize {
  km: number;
  minutes: number;
}

/** How a plan sizes its runs: the minutes one takes this person, and the
 *  long run of its ladder at or under a size (its shortest under them all). */
export interface RunSizing {
  minutesOf: (templateId: string) => number;
  longWithin: (size: RunSize) => string;
}

const sizeOf = (templateId: string, sizing: RunSizing): RunSize => {
  const km = templateOf(templateId)?.config.targetDistanceKm;
  return { km: km ?? 0, minutes: sizing.minutesOf(templateId) };
};
const isPast = (templateId: string, size: RunSize, sizing: RunSizing) => {
  const own = sizeOf(templateId, sizing);
  return own.km > 0 && size.km > 0
    ? own.km > size.km
    : own.minutes > size.minutes;
};
const isPlainLong = (run: ScheduledRunDay) =>
  run.type === "long" && !templateOf(run.templateId)?.config.backToBack;
const longOf = (week: readonly ScheduledRunDay[]) => week.find(isPlainLong);
/** An easy run a return may shorten: not a run-walk session, nor the
 *  back-to-back run, which follows its long run. */
const isPlainEasy = (run: ScheduledRunDay) =>
  run.type === "easy" &&
  !isRunWalkTemplateId(run.templateId) &&
  !templateOf(run.templateId)?.config.backToBack;
const longestOf = (week: readonly ScheduledRunDay[], sizing: RunSizing) =>
  [...week].sort(
    (a, b) => sizing.minutesOf(b.templateId) - sizing.minutesOf(a.templateId)
  )[0] as ScheduledRunDay | undefined;
const minutesIn = (week: readonly ScheduledRunDay[], sizing: RunSizing) =>
  week.reduce((sum, run) => sum + sizing.minutesOf(run.templateId), 0);

/** A week with its long run, or its longest easy run where it has none, no
 *  longer than `size`: a rung at or under it, and under the ladder an easy
 *  run of its minutes, within a tenth and 20 at the least. */
function longWithin(
  week: ScheduledRunDay[],
  size: RunSize,
  sizing: RunSizing
): ScheduledRunDay[] {
  const long = longOf(week) ?? longestOf(week.filter(isPlainEasy), sizing);
  if (!long || !isPast(long.templateId, size, sizing)) return week;
  const rung = sizing.longWithin(size);
  const id =
    long.type === "easy" || isPast(rung, size, sizing)
      ? easyRunWithin(Math.max(USEFUL_RUN_MINUTES, size.minutes * 1.1))!
      : rung;
  return week.map((run) => (run === long ? as(run, id) : run));
}

/** A week with its easy runs brought down, the longest first, a step at a
 *  time, until it holds `minutes` or each is `USEFUL_RUN_MINUTES`. No run
 *  is dropped, and the long run and a hard session stay as they are. */
function easyRunsWithin(
  week: ScheduledRunDay[],
  minutes: number,
  sizing: RunSizing
): ScheduledRunDay[] {
  let held = week;
  while (minutesIn(held, sizing) > minutes) {
    const longest = longestOf(held.filter(isPlainEasy), sizing);
    if (!longest || sizing.minutesOf(longest.templateId) <= USEFUL_RUN_MINUTES)
      break;
    const id = easyRunWithin(sizing.minutesOf(longest.templateId) - 1)!;
    const shorter = hasStrides(longest.templateId) ? withStrides(id) : id;
    held = held.map((run) => (run === longest ? as(run, shorter) : run));
  }
  return held;
}

/**
 * An eased return's week at its share of the running the plan had there
 * (`returnShare`). `planned` is the plan's own week, as someone who never
 * stopped would have it; the long run is also held to that share of the
 * longest of the 30 days before the break (`longestBefore`).
 */
export function shareOfWeek(
  week: ScheduledRunDay[],
  planned: readonly ScheduledRunDay[],
  share: number,
  longestBefore: { longestKm: number; longestMinutes: number } | null,
  sizing: RunSizing
): ScheduledRunDay[] {
  const long = longOf(planned);
  const own = long && sizeOf(long.templateId, sizing);
  const before = longestBefore && {
    km: longestBefore.longestKm,
    minutes: longestBefore.longestMinutes,
  };
  const least = (a: number, b: number) =>
    a > 0 && b > 0 ? Math.min(a, b) : Math.max(a, b);
  const from = own && {
    km: before ? least(own.km, before.km) : own.km,
    minutes: before ? least(own.minutes, before.minutes) : own.minutes,
  };
  const held = from
    ? longWithin(
        week,
        { km: from.km * share, minutes: from.minutes * share },
        sizing
      )
    : week;
  return easyRunsWithin(held, minutesIn(planned, sizing) * share, sizing);
}

/** A week with no more running than `most`, the same week after fewer days
 *  off: its long run no longer, and its easy runs brought down until the
 *  whole of it is no longer. */
export function atMostWeek(
  week: ScheduledRunDay[],
  most: readonly ScheduledRunDay[],
  sizing: RunSizing
): ScheduledRunDay[] {
  if (most.length === 0 || week.some((run) => run.type === "race")) return week;
  // With no long run in it, theirs is no longer than its longest run.
  const long = longOf(most) ?? longestOf(most, sizing)!;
  return easyRunsWithin(
    longWithin(week, sizeOf(long.templateId, sizing), sizing),
    minutesIn(most, sizing),
    sizing
  );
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
  const kind = returnWeekKind(comingBack, weekKey);
  if (kind === "hold") return noLongerThanReplaced(week, previous);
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
  const plain =
    kind === "eased" && strided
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
 * the days of the same week
 * the rebuild was given; the ones it kept are in `week` as they were.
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
