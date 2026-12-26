/**
 * Weekly schedule generation for hybrid athletes.
 * day: 0=Sun, 1=Mon ... 6=Sat (matches JS Date.getDay())
 */

import { weekPosition } from "@/lib/dateHelpers";
import { THEME } from "@/lib/theme";

export type DayType = "lift" | "run" | "both" | "rest";

export interface ScheduleDay {
  day: number;
  type: DayType;
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_LABELS_SHORT = ["S", "M", "T", "W", "T", "F", "S"];

export { DAY_LABELS, DAY_LABELS_SHORT };

/**
 * Sport-coding for weekSchedule chips. Single source of truth used by:
 *   - Onboarding weekly preview step (P0-5)
 *   - ConfigurePlanModal weekly preview step (P0-9)
 *   - Programme Week tab strip (P1-1)
 *
 * Lift = purple (#7B72E9, matches THEME.lifting / brand).
 * Run  = coral (#D4637A, matches THEME.running).
 * Both = teal (#52A3BD, the cross-discipline accent).
 * Rest = the theme-aware secondary token (muted-foreground) — consumers
 * apply it via inline style, where CSS custom properties resolve.
 *
 * Anchored here rather than theme.ts so the rest of the
 * schedule API (generateSchedule, day labels) lives in one
 * import statement for callers.
 */
export const SCHEDULE_TYPE_META: Record<
  DayType,
  { label: string; color: string; tint: string; border: string }
> = {
  /* `tint`/`border` are PRECOMPUTED here rather than concatenated at call
     sites (`${color}18`), because the rest colour is a CSS var() string
     and hex-alpha concatenation onto it produces invalid CSS — the exact
     hazard the DS1b lock recorded. One source, both forms. */
  lift: {
    label: "Lift",
    color: THEME.lifting,
    tint: THEME.lifting + "18",
    border: THEME.lifting + "40",
  },
  run: {
    label: "Run",
    color: THEME.running,
    tint: THEME.running + "18",
    border: THEME.running + "40",
  },
  both: {
    label: "Both",
    color: THEME.teal,
    tint: THEME.teal + "18",
    border: THEME.teal + "40",
  },
  rest: {
    label: "Rest",
    color: "hsl(var(--muted-foreground))",
    tint: "hsl(var(--muted-foreground) / 0.09)",
    border: "hsl(var(--muted-foreground) / 0.25)",
  },
};

/**
 * The order the week's days are filled in: Mon, Wed, Fri, Tue, Thu, Sat,
 * Sun. Both days take the highest-priority slots (most-used training days)
 * so the user's hardest sessions land early in the week. A sport added
 * after setup breaks its ties in the same order (`layoutWithSport`).
 */
export const SLOT_ORDER: readonly number[] = [1, 3, 5, 2, 4, 6, 0];

/**
 * Generate a sensible weekly schedule given lift + run day counts.
 *
 * Two regimes:
 *
 * 1. **Fits in 7 days** (`liftDays + runDays ≤ 7`):
 *    Alternate lift/run in priority slots (Mon, Wed, Fri preferred).
 *    No "both" days — every active day gets a single modality.
 *
 * 2. **Overflows 7 days** (`liftDays + runDays > 7`) — P0-B / spec v7:
 *    Collapse the overflow onto "both" days. Each "both" day consumes
 *    1 lift AND 1 run. Counting:
 *      bothCount      = min(total - 7, liftDays, runDays)
 *      liftOnlyCount  = max(0, liftDays - bothCount)
 *      runOnlyCount   = max(0, runDays - bothCount)
 *      restCount      = 7 - bothCount - liftOnlyCount - runOnlyCount
 *
 *    Each "both" day produces ONE lift exposure AND ONE run exposure,
 *    so totals add correctly:
 *      lift exposure = liftOnlyCount + bothCount = liftDays  ✓
 *      run exposure  = runOnlyCount + bothCount  = runDays   ✓
 *      total days    = 7                                      ✓
 *
 *    Stress-aware Both-day placement (which lift pairs with which
 *    run) is NOT done here — `generateSchedule` only knows counts,
 *    not session content. Pairing logic lives in `runScheduler`
 *    (P0-3) where lift workouts and run templates are both known.
 *
 * Examples:
 *   generateSchedule(3, 2)  → 3 lift + 2 run + 0 both + 2 rest
 *   generateSchedule(4, 0)  → 4 lift + 0 both + 3 rest
 *   generateSchedule(3, 3)  → 3 lift + 3 run + 0 both + 1 rest
 *   generateSchedule(6, 2)  → 5 lift + 1 run + 1 both + 0 rest    [P0-B]
 *   generateSchedule(7, 7)  → 0 lift + 0 run + 7 both + 0 rest    [P0-B]
 *
 * Degenerate inputs (single modality > 7, e.g. `generateSchedule(0, 8)`)
 * are clamped at 7 of that modality with no doubles. The UI should
 * cap individual targets at 7 so this case shouldn't arise in
 * production, but the function stays safe under bad input.
 */
export function generateSchedule(
  liftDays: number,
  runDays: number
): ScheduleDay[] {
  const totalActive = liftDays + runDays;
  const schedule: ScheduleDay[] = Array.from({ length: 7 }, (_, i) => ({
    day: i,
    type: "rest" as DayType,
  }));

  if (totalActive === 0) return schedule;

  if (totalActive <= 7) {
    // Original behaviour — no doubles needed. Interleave lift/run
    // and place into priority slots.
    const pattern: DayType[] = [];
    let l = liftDays;
    let r = runDays;

    while (l > 0 || r > 0) {
      if (l > 0) {
        pattern.push("lift");
        l--;
      }
      if (r > 0) {
        pattern.push("run");
        r--;
      }
    }

    for (let i = 0; i < pattern.length && i < SLOT_ORDER.length; i++) {
      schedule[SLOT_ORDER[i]].type = pattern[i];
    }

    return schedule;
  }

  // Overflow regime — total > 7. Use "both" days to fit.
  // Math.min(total-7, lift, run) ensures we never request more "both"
  // days than the smaller modality can supply (each both consumes
  // one of each).
  const bothCount = Math.min(totalActive - 7, liftDays, runDays);
  const liftOnlyCount = Math.max(0, liftDays - bothCount);
  const runOnlyCount = Math.max(0, runDays - bothCount);

  // Defensive cap for degenerate inputs (e.g. 0 lift + 9 runs):
  // when bothCount = 0 because one modality is empty, the dominant
  // modality still has to fit in 7 slots. Clamp here rather than
  // emit a -1 restCount or panic. UI validation should prevent this
  // state, but the function stays safe if it slips through.
  const totalDaysNeeded = bothCount + liftOnlyCount + runOnlyCount;
  if (totalDaysNeeded > 7) {
    const overflow = totalDaysNeeded - 7;
    if (liftOnlyCount >= runOnlyCount) {
      const cappedLift = Math.max(0, liftOnlyCount - overflow);
      return assembleSlots(
        { bothCount, liftOnlyCount: cappedLift, runOnlyCount },
        SLOT_ORDER
      );
    }
    const cappedRun = Math.max(0, runOnlyCount - overflow);
    return assembleSlots(
      { bothCount, liftOnlyCount, runOnlyCount: cappedRun },
      SLOT_ORDER
    );
  }

  return assembleSlots({ bothCount, liftOnlyCount, runOnlyCount }, SLOT_ORDER);
}

/** Place computed counts into the 7 weekday slots in priority order.
 *  Both > Lift > Run > Rest (rest is implicit — slots not assigned
 *  remain "rest" from the initial fill).
 *
 *  Why this order: "both" days are the highest-density training days
 *  and benefit from the user's most consistent slots (typically
 *  Mon/Wed/Fri). Lift days follow, then run days. */
function assembleSlots(
  counts: { bothCount: number; liftOnlyCount: number; runOnlyCount: number },
  slotOrder: readonly number[]
): ScheduleDay[] {
  const schedule: ScheduleDay[] = Array.from({ length: 7 }, (_, i) => ({
    day: i,
    type: "rest" as DayType,
  }));
  const types: DayType[] = [
    ...Array(counts.bothCount).fill("both"),
    ...Array(counts.liftOnlyCount).fill("lift"),
    ...Array(counts.runOnlyCount).fill("run"),
  ];
  for (let i = 0; i < types.length && i < slotOrder.length; i++) {
    schedule[slotOrder[i]].type = types[i];
  }
  return schedule;
}

/**
 * The fewest days a week of `liftDays` lifts and `runDays` runs fits on:
 * a day holds a lift, a run, or one of each, so the larger count.
 */
export function fewestDaysFor(liftDays: number, runDays: number): number {
  return Math.max(liftDays, runDays);
}

/**
 * The week laid on the days a person said usually suit them (Eng1 call 2,
 * 28 November 2026: setup asks the usual days on one screen, "Lay it out
 * for me" the default). Their days take the sessions in the same priority
 * as the default week (`SLOT_ORDER`: Mon, Wed, Fri, Tue, Thu, Sat, Sun)
 * and the same rules (`generateSchedule`, `withLiftsSpaced`): lifts and runs
 * alternate, a day holds one session while there are days enough, and the
 * rest pair a lift with a run. A day they did not pick is a rest day. Null
 * when the days cannot hold the week (fewer than `fewestDaysFor`).
 */
export function weekScheduleOnDays(
  liftDays: number,
  runDays: number,
  days: readonly number[]
): ScheduleDay[] | null {
  const chosen = new Set(
    days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
  );
  if (chosen.size < fewestDaysFor(liftDays, runDays)) return null;
  const order = SLOT_ORDER.filter((d) => chosen.has(d));
  const total = liftDays + runDays;
  if (total <= order.length) {
    const schedule: ScheduleDay[] = Array.from({ length: 7 }, (_, i) => ({
      day: i,
      type: "rest" as DayType,
    }));
    const pattern: DayType[] = [];
    let l = liftDays;
    let r = runDays;
    while (l > 0 || r > 0) {
      if (l > 0) {
        pattern.push("lift");
        l--;
      }
      if (r > 0) {
        pattern.push("run");
        r--;
      }
    }
    pattern.forEach((type, i) => {
      schedule[order[i]].type = type;
    });
    return withLiftsSpaced(schedule, order);
  }
  const bothCount = total - order.length;
  return assembleSlots(
    {
      bothCount,
      liftOnlyCount: liftDays - bothCount,
      runOnlyCount: runDays - bothCount,
    },
    order
  );
}

/**
 * Map a day-of-week (0=Sun … 6=Sat) to its position in the lift
 * programme's `workouts[]` array: the week's first lift (or Both) day
 * takes workouts[0], the second workouts[1], and so on.
 *
 * "First" is in the week's own order (`weekPosition`), so a Sunday lift
 * is the week's last session, not its first. That is the order Train runs
 * the sessions in, the order the plan builder spaces them for
 * (`overlapModel.ts`), and where the session last week didn't reach opens
 * the new one (`advanceWeek`). Counted from `getDay()`, a Sunday lifter's
 * calendar would show each lift day the session after the one Train starts
 * there.
 *
 * Returns -1 when:
 *   - the schedule is missing or wrong-length
 *   - the day-of-week isn't a lift+both slot
 *   - the day-of-week isn't in the schedule at all
 *
 * Callers responsible for bounds-checking against `workouts.length`
 * (legacy plans where schedule drifted from workouts).
 *
 * Used by `trainingResolver`, which every calendar surface reads its lifts
 * through, and by the onboarding week preview.
 */
export function liftIndexForDayOfWeek(
  schedule: ScheduleDay[] | undefined | null,
  dayOfWeek: number
): number {
  if (!schedule || schedule.length !== 7) return -1;
  const sorted = [...schedule].sort(
    (a, b) => weekPosition(a.day) - weekPosition(b.day)
  );
  let counter = 0;
  for (const d of sorted) {
    if (d.type === "lift" || d.type === "both") {
      if (d.day === dayOfWeek) return counter;
      counter++;
    }
  }
  return -1;
}

const VALID_DAY_TYPES = new Set<DayType>(["lift", "run", "both", "rest"]);

/**
 * Returns true iff `schedule` is a structurally valid 7-day week:
 *   - exactly 7 entries
 *   - days 0..6 each present exactly once
 *   - every entry's `type` is one of "rest" | "lift" | "run" | "both"
 *
 * The narrower-than-`length === 7` check exists because Firestore
 * documents can be corrupted (duplicate days, missing days, unknown
 * type strings from a future schema). `backfillWeekScheduleIfMissing`
 * regenerates the schedule when this returns false, so the
 * authoritative invariant lives here — one place to update if the
 * day-type enum changes.
 */
export function isValidWeekSchedule(
  schedule: unknown
): schedule is ScheduleDay[] {
  if (!Array.isArray(schedule) || schedule.length !== 7) return false;
  const seenDays = new Set<number>();
  for (const entry of schedule) {
    if (!entry || typeof entry !== "object") return false;
    const day = (entry as ScheduleDay).day;
    const type = (entry as ScheduleDay).type;
    if (typeof day !== "number" || day < 0 || day > 6) return false;
    if (seenDays.has(day)) return false;
    seenDays.add(day);
    if (!VALID_DAY_TYPES.has(type as DayType)) return false;
  }
  return seenDays.size === 7;
}

/**
 * The week a new plan is offered (Run20 (2)): `generateSchedule`'s, with a
 * run on the weekend. The long run goes on a weekend run day
 * (`pickLongRunSlot`), as races mostly do, but `generateSchedule` fills the
 * weekend last, so its weeks seldom held a weekend run and a runner-only
 * plan's long run fell on a Monday.
 *
 * When no run falls on Saturday or Sunday, one run day moves to Sunday, or
 * to Saturday when Sunday is taken: the one that leaves the runs most
 * spread out, so the long run doesn't land beside another run where the
 * week has room (Mon, Wed, Fri becomes Wed, Fri, Sun, not Mon, Wed, Sun).
 * A week with no free weekend day keeps its run days.
 *
 * Then its lifts are spaced where they sit side by side and need not
 * (`withLiftsSpaced`), and two counts of lifts and runs choose their weekend
 * day by whether a knee or the lower back is sore (`longRunMovesTo`).
 *
 * `generateSchedule` stays the week derived for a profile that never stored
 * one (`backfillWeekScheduleIfMissing`, the calendar's fallback), so a plan
 * already made keeps its weekdays.
 *
 * Run26 (2): an ultra's week (`bothWeekendDays`) runs on both weekend days
 * where it can, so its long run and the back-to-back run beside it are a
 * weekend's, as the lock asks: a second run day moves onto the free one,
 * chosen the same way.
 */
export function defaultWeekSchedule(
  liftDays: number,
  runDays: number,
  bothWeekendDays = false,
  injuries: readonly string[] = []
): ScheduleDay[] {
  const spaced = withLiftsSpaced(
    weekendRunWeek(generateSchedule(liftDays, runDays))
  );
  const longDay = longRunMovesTo(liftDays, runDays, injuries);
  const first = longDay === null ? spaced : withWeekendRunOn(spaced, longDay);
  return bothWeekendDays ? weekendRunWeek(first, true) : first;
}

/** Areas a long run and a leg session both load: with one of them sore, the
 *  two aren't put on days in a row. A Tropos heuristic. */
const LEGS_AFTER_LONG_RUN = ["knee", "lower_back"] as const;

/**
 * Which weekend day holds the run in a week of three lifts and three runs, or
 * two and four. Both have one rest day and a full-body lift on Monday and on
 * Friday, so the long run comes the day after Friday's lift or the day before
 * Monday's. It is Sunday's, with Saturday to rest, as Run20 (2) says ("Sunday
 * when free, else Saturday"); with a sore area that lift would load
 * (`LEGS_AFTER_LONG_RUN`) it is Saturday's, with Sunday to rest.
 *
 * The rest already hold: `withLiftsSpaced` runs three and three on Sunday,
 * and `generateSchedule` runs two and four on Saturday. The lifts stay on
 * their days, so they are as far apart either way.
 */
function longRunMovesTo(
  liftDays: number,
  runDays: number,
  injuries: readonly string[]
): 0 | 6 | null {
  const sore = LEGS_AFTER_LONG_RUN.some((area) => injuries.includes(area));
  if (liftDays === 3 && runDays === 3 && sore) return 6;
  if (liftDays === 2 && runDays === 4 && !sore) return 0;
  return null;
}

/** `schedule` with its one weekend run on `to` and the other weekend day a
 *  rest day. */
function withWeekendRunOn(schedule: ScheduleDay[], to: 0 | 6): ScheduleDay[] {
  return schedule.map((d) =>
    d.day === 0 || d.day === 6
      ? { ...d, type: d.day === to ? "run" : "rest" }
      : d
  );
}

/** `schedule` with a run moved onto a free weekend day, when no run is on
 *  the weekend, or, with `both`, when one weekend day still has none. */
function weekendRunWeek(schedule: ScheduleDay[], both = false): ScheduleDay[] {
  const runsOn = (day: ScheduleDay) =>
    day.type === "run" || day.type === "both";
  const onWeekend = schedule.filter(
    (d) => (d.day === 0 || d.day === 6) && runsOn(d)
  ).length;
  if (onWeekend >= (both ? 2 : 1)) return schedule;
  const weekend = [0, 6].find(
    (day) => schedule.find((d) => d.day === day)?.type === "rest"
  );
  if (weekend === undefined) return schedule;
  const runDaysNow = schedule.filter(runsOn).map((d) => d.day);
  // Only a run-only day moves: a Both day would take its lift with it, and
  // a weekend run stays where it is.
  const movable = schedule
    .filter((d) => d.type === "run" && d.day !== 0 && d.day !== 6)
    .map((d) => d.day);
  let best: { day: number; score: number[] } | null = null;
  for (const day of movable) {
    const after = runDaysNow.map((d) => (d === day ? weekend : d));
    // The tightest gap between runs, then the fewest back-to-back pairs,
    // then the run filled last.
    const gaps = circularGaps(after);
    const score = [
      Math.min(...gaps),
      -gaps.filter((gap) => gap === 1).length,
      SLOT_ORDER.indexOf(day),
    ];
    if (!best || isBetter(score, best.score)) best = { day, score };
  }
  if (!best) return schedule;
  const moved = best.day;
  return schedule.map((d) =>
    d.day === moved
      ? { ...d, type: "rest" }
      : d.day === weekend
        ? { ...d, type: "run" }
        : d
  );
}

/**
 * `schedule` with its lift days no further in a row than they have to be, on
 * `days` (owner, 24 December 2026). `generateSchedule` alternates lifts and
 * runs through `SLOT_ORDER`, not through the week, so its later sessions land
 * between the first ones: three lifts and three runs came out lift, run, run,
 * lift, lift, run, two full-body days side by side, and five lifts and two
 * runs lifted Thursday to Monday with the long run on a Tuesday.
 *
 * A week whose lifts are already as far apart as they can be is returned as
 * it is, and so is one with no runs. Otherwise, in order: the shortest stretch
 * of lift days, round the week; a run on Sunday, else Saturday (Run20 (2));
 * the runs spread out, and the fewest side by side; no lift the day before
 * the long run (Lift13); the fewest days changed; then the days filled first.
 *
 * Only where every session has a day of its own. Which lift a run shares a
 * day with is Eng1 call 1's, which waits until after launch (Ship2).
 */
function withLiftsSpaced(
  schedule: ScheduleDay[],
  days: readonly number[] = SLOT_ORDER
): ScheduleDay[] {
  const on = (type: DayType) =>
    schedule.filter((d) => d.type === type).map((d) => d.day);
  const lifts = on("lift");
  const runs = on("run");
  if (runs.length === 0 || on("both").length > 0) return schedule;
  let best: { lifts: number[]; runs: number[]; score: number[] } | null = null;
  for (const l of choose(days, lifts.length)) {
    const free = days.filter((d) => !l.includes(d));
    for (const r of choose(free, runs.length)) {
      const longDay = [0, 6].find((d) => r.includes(d));
      const gaps = circularGaps(r);
      const kept =
        l.filter((d) => lifts.includes(d)).length +
        r.filter((d) => runs.includes(d)).length;
      const score = [
        -longestStretch(l),
        longDay === undefined ? 0 : longDay === 0 ? 2 : 1,
        Math.min(...gaps),
        -gaps.filter((gap) => gap === 1).length,
        longDay !== undefined && l.includes((longDay + 6) % 7) ? 0 : 1,
        kept,
        ...l.map((d) => -SLOT_ORDER.indexOf(d)),
      ];
      if (!best || isBetter(score, best.score))
        best = { lifts: l, runs: r, score };
    }
  }
  if (!best || longestStretch(best.lifts) === longestStretch(lifts))
    return schedule;
  const { lifts: liftDays, runs: runDays } = best;
  return schedule.map(({ day }) => ({
    day,
    type: liftDays.includes(day)
      ? "lift"
      : runDays.includes(day)
        ? "run"
        : "rest",
  }));
}

/** The most of `days` in a row, round the week (Sunday, then Monday). */
function longestStretch(days: readonly number[]): number {
  if (days.length === 7) return 7;
  const stretchFrom = (day: number): number =>
    days.includes(day) ? 1 + stretchFrom((day + 1) % 7) : 0;
  return Math.max(0, ...days.map(stretchFrom));
}

/** Every way to choose `n` of `items`, in order. */
export function choose<T>(items: readonly T[], n: number): T[][] {
  if (n === 0) return [[]];
  if (items.length < n) return [];
  const [head, ...tail] = items;
  return [
    ...choose(tail, n - 1).map((rest) => [head, ...rest]),
    ...choose(tail, n),
  ];
}

/** The days between each run and the next, round the week (Sunday to
 *  Monday is one day). */
function circularGaps(days: number[]): number[] {
  const sorted = [...days].sort((a, b) => a - b);
  return sorted.map((day, i) =>
    i + 1 < sorted.length ? sorted[i + 1] - day : sorted[0] + 7 - day
  );
}

function isBetter(score: number[], than: number[]): boolean {
  for (let i = 0; i < score.length; i++) {
    if (score[i] !== than[i]) return score[i] > than[i];
  }
  return false;
}

/** Keep chosen weekdays when the requested weekly counts have not changed,
 *  a sore area added since included: it moves no days of a plan already made.
 *  Otherwise the week a new plan is offered (`defaultWeekSchedule`). */
export function planWeekSchedule(
  liftDays: number,
  runDays: number,
  existing?: ScheduleDay[],
  /** Run26 (2): an ultra's week, both weekend days run where it can. */
  bothWeekendDays = false,
  /** The person's sore areas (`profile.injuries`). */
  injuries: readonly string[] = []
): ScheduleDay[] {
  if (
    isValidWeekSchedule(existing) &&
    existing.filter((day) => day.type === "lift" || day.type === "both")
      .length === liftDays &&
    existing.filter((day) => day.type === "run" || day.type === "both")
      .length === runDays
  )
    return existing;
  return defaultWeekSchedule(liftDays, runDays, bothWeekendDays, injuries);
}

/**
 * Count active days by type.
 *
 * @oracle — test-only by design, permanently. This is how the
 * `generateSchedule` suite states the P0-B invariant that matters:
 * total lift exposure is `lift + both`, not `lift`. Asserting slot by
 * slot instead would pin the packing ORDER, which is an implementation
 * detail the scheduler is free to change; counting by type pins the
 * exposure contract, which it is not.
 *
 * Production never needs this — surfaces read the schedule day by day
 * (`dayIntensity`, `runReschedule`), never as a tally.
 */
export function countByType(schedule: ScheduleDay[]): {
  lift: number;
  run: number;
  both: number;
  rest: number;
} {
  return schedule.reduce(
    (acc, s) => {
      acc[s.type]++;
      return acc;
    },
    { lift: 0, run: 0, both: 0, rest: 0 }
  );
}

/**
 * Resolve the user's weekly run-day target across two profile fields.
 *
 * Historical drift: onboarding writes BOTH `weeklyRunsTarget` and
 * `weeklyRunDaysTarget` (Onboarding.tsx:378-379). The Settings schedule-
 * apply path only writes `weeklyRunsTarget` (Settings.tsx:126, 140), so
 * once a user edits their schedule the two diverge. Different surfaces
 * read different fields:
 *   - useProgram (5 sites)        → weeklyRunDaysTarget
 *   - Home / useDailyTargets      → weeklyRunsTarget
 * After any Settings edit, Home and Program disagree about how many run
 * days the user wants.
 *
 * This helper resolves both. Prefer the run-day-specific field when
 * present; fall back to the legacy field; default to 0. Migration path
 * is to write both via `runTargetWriteFields()` so the two stay in sync
 * on every save.
 */
type ProfileLike = {
  weeklyRunDaysTarget?: number;
  weeklyRunsTarget?: number;
};
export function getWeeklyRunTarget(
  profile: ProfileLike | null | undefined
): number {
  return profile?.weeklyRunDaysTarget ?? profile?.weeklyRunsTarget ?? 0;
}

/**
 * Patch object that writes BOTH legacy and new run-target fields.
 * Use anywhere a save changes the user's run-day count so the two
 * fields stay in lockstep until we deprecate one.
 */
export function runTargetWriteFields(target: number): {
  weeklyRunsTarget: number;
  weeklyRunDaysTarget: number;
} {
  return { weeklyRunsTarget: target, weeklyRunDaysTarget: target };
}
