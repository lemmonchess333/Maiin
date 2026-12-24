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
 *   - after 10 to 20 days with planned runs missed (`eased`), a first week
 *     of easy running with a few strides, then a week with one hard session,
 *     the first step of its ladder (A2);
 *   - after 7 to 9 days with planned runs missed (`hold`), the plan's own
 *     week, no hard session above the last one done and no first race-pace
 *     session.
 *
 * WHY. A single run longer than the longest of the 30 days before it went
 * with more injuries: rate ratio 1.64 for more than 10 to 30% longer, 2.28
 * for more than double (Frandsen 2025, doi 10.1136/bjsports-2024-109380,
 * 5,205 runners; observational, median 9.5 years of running). No trial sets
 * the steps back after 7 to 20 days off: those here are Tropos heuristics.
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
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { ComingBack, DatedRun } from "./layoffDetection";
import type { ScheduledRunDay } from "./programTypes";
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

/** The most an eased week's long run may be: the longest run of the 30 days
 *  before it, and up to a tenth more, the size of step the evidence found no
 *  more injuries with (above), so 11.9 km on a watch still allows 12. */
export const easedLongCap = (done: {
  longestKm: number;
  longestMinutes: number;
}): { km: number; minutes: number } => ({
  km: done.longestKm * 1.1,
  minutes: done.longestMinutes * 1.1,
});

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
  const late =
    weekPosition(parseLocalDate(back).getDay()) >= LATE_RETURN_POSITION;
  if (weekKey === second) return late ? "eased" : "one-hard";
  return late && weekKey === dayAfter(first, 14) ? "one-hard" : null;
}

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

/** The first run back is an easy one: where the plan has the long run on
 *  that day, it changes places with the next easy run of the week. With no
 *  easy run after it, it stays, held to the runs done. */
function longRunNotFirst(
  week: ScheduledRunDay[],
  back: string
): ScheduledRunDay[] {
  const ahead = inDateOrder(week).filter((run) => (run.date ?? "") >= back);
  const first = ahead[0];
  if (first?.type !== "long") return week;
  const easy = ahead.find(
    (run) =>
      run.type === "easy" && !templateOf(run.templateId)?.config.backToBack
  );
  if (!easy) return week;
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

/** The week back: every hard session an easy run of its minutes, the first
 *  run an easy one, and strides on one run, a hard session's place where it
 *  can be. */
function easedFirstWeek(
  week: ScheduledRunDay[],
  back: string
): ScheduledRunDay[] {
  const hardDays = new Set(week.filter(isHard).map((run) => run.dayIndex));
  const stridesDays = new Set(
    week.filter((run) => hasStrides(run.templateId)).map((run) => run.dayIndex)
  );
  const easy = longRunNotFirst(
    week.map((run) =>
      isHard(run)
        ? as(run, easyInPlaceOf(run.templateId))
        : hasStrides(run.templateId)
          ? as(run, plainEasy(run.templateId))
          : run
    ),
    back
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
 *  run; with none, the week holds no hard session. */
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
  const candidates = hard.filter(
    (run) => !templateOf(run.templateId)?.config.timeTrial
  );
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
  switch (kind) {
    case "detrained":
      return firstRunWasLong(runs, back) ? week : longRunNotFirst(week, back);
    case "eased":
      return easedFirstWeek(
        week,
        // The long run the person came back on is done: the week after
        // it is laid as planned.
        firstRunWasLong(runs, back) ? dayAfter(back, 1) : back
      );
    case "one-hard":
      return oneHardWeek(week, back, sessions, before);
    case "hold":
      return heldWeek(week, back, sessions, before);
  }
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
