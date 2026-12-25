/** Programme timing and display metadata. No session generation imports. */
import {
  addLocalDays,
  localWeekKey,
  parseLocalDate,
  startOfLocalWeek,
  weekPosition,
} from "@/lib/dateHelpers";
import {
  ROAD_RACE_DISTANCES,
  ULTRA_RACE_DISTANCES,
  type RaceDistance,
  type RoadRaceDistance,
  type UltraRaceDistance,
} from "./programTypes";

/**
 * Whether a plan made on `date` starts partway through its week: Thursday to
 * Sunday. Monday to Wednesday still leaves most of a week to train in, so a
 * plan made then counts that week as its first. A plan made later counts its
 * first week from the Monday after, and the days left before it are a
 * lead-in. The lifts already start a fresh plan this way (an owner call,
 * `firstLiftWeekKey`); the runs follow the same day so the two sides agree on
 * which week is the first.
 */
export function startsPartway(date: string): boolean {
  // weekPosition: 0 Monday … 6 Sunday; Thursday is 3.
  return weekPosition(parseLocalDate(date).getDay()) >= 3;
}

/** The Monday of the first full week of a plan made on `date`: its own week
 *  from Monday to Wednesday, the next one from Thursday (`startsPartway`). */
export function firstFullWeekKey(date: string): string {
  const day = parseLocalDate(date);
  return startsPartway(date)
    ? localWeekKey(addLocalDays(day, 7))
    : localWeekKey(day);
}
interface RaceConfig {
  peakLongKm: number;
  baseLongKm: number;
  minWeeks: number;
}

export const RACE_CONFIGS: Record<RaceDistance, RaceConfig> = {
  "5k": { peakLongKm: 8, baseLongKm: 4, minWeeks: 4 },
  "10k": { peakLongKm: 12, baseLongKm: 6, minWeeks: 6 },
  half: { peakLongKm: 20, baseLongKm: 10, minWeeks: 8 },
  marathon: { peakLongKm: 32, baseLongKm: 14, minWeeks: 12 },
  /* Run26 (2): an ultra's long run is sized in time on feet
     (`timeOnFeetLongRun` in runScheduler.ts), from these distances at the
     runner's pace and the race's climb. The peaks sit inside Powell's
     (Relentless Forward Progress, 2011, ch. 2): runs of 18 to 22 miles
     comfortable for a 50K, "25 or so miles a couple of times" for a 50
     miler, and between that and a 100 miler's 20 to 35 for a 100K. The
     bases and the weeks a full block takes are Tropos heuristics, inside
     the 16 to 20 weeks Run24 (3) caps a race block at. */
  "50k": { peakLongKm: 32, baseLongKm: 16, minWeeks: 16 },
  "50mi": { peakLongKm: 40, baseLongKm: 18, minWeeks: 18 },
  "100k": { peakLongKm: 44, baseLongKm: 18, minWeeks: 18 },
};

/** Whether a stored distance is one of the road races, 5K to marathon. */
export function isRoadDistance(
  distance: string | null | undefined
): distance is RoadRaceDistance {
  return (ROAD_RACE_DISTANCES as readonly string[]).includes(distance ?? "");
}

/** Run26 (2): whether a race is an ultra, 50K and longer. */
export function isUltraDistance(
  distance: string | null | undefined
): distance is UltraRaceDistance {
  return (ULTRA_RACE_DISTANCES as readonly string[]).includes(distance ?? "");
}

/**
 * Run26 (2): whether a plan's weekend holds an ultra's back-to-back runs
 * beside its long run: a race plan for an ultra. Its default week runs
 * both weekend days for them, and (Run27 (19)) its lift order keeps
 * heavy legs off the day before the back-to-back as it does the long
 * run's (`longRunDaysOf`).
 */
export function weekendHoldsBackToBacks(
  runMode: string | null | undefined,
  raceGoal: { distance?: string | null } | null | undefined
): boolean {
  return runMode === "race_prep" && isUltraDistance(raceGoal?.distance);
}

/** A race's distance in km, by its plan key. 50 miles is 80.47 km. */
export const RACE_KM_BY_DISTANCE: Record<RaceDistance, number> = {
  "5k": 5,
  "10k": 10,
  half: 21.0975,
  marathon: 42.195,
  "50k": 50,
  "50mi": 80.467,
  "100k": 100,
};

/**
 * Run26 (2): trail is a property of a race, its total climb, not a
 * distance. ITRA scores a course's effort as its distance plus a kilometre
 * for every 100 m of climb (km-effort, itra.run "Discover trail running").
 * A race whose climb adds a tenth or more to that, 10 m a kilometre, makes
 * a trail plan: a tenth is a Tropos heuristic, so a rolling road course
 * stays a road plan and a course over hills becomes a trail one.
 */
export const TRAIL_CLIMB_M_PER_KM = 10;

/**
 * Run26 (2): the most climb a race goal holds, metres. A Tropos heuristic:
 * 200 m a km over the longest race a plan holds, a 100K, which is steeper
 * than a whole course runs, so no real course is refused and a mistyped
 * figure is. The Firestore rules and the profile sanitizer hold the same
 * bound.
 */
export const MAX_RACE_CLIMB_M = 20000;

/**
 * Run26 (2): a race steep enough that its descents are a large part of it,
 * which adds downhill running to the plan. Only the climb is known, so the
 * descent is taken as the climb, which a loop or an out-and-back course has;
 * a course with far more down than up is not told apart. 20 m a km is a
 * Tropos heuristic, twice the trail threshold.
 */
export const DESCENT_HEAVY_M_PER_KM = 20;

/** A race goal as these helpers read it. */
interface ClimbedRace {
  distance: string;
  climbM?: number | null;
}

/** The race's climb a kilometre, 0 for a race with none given or a
 *  distance the plans don't know. */
export function climbPerKm(goal: ClimbedRace | null | undefined): number {
  const km = RACE_KM_BY_DISTANCE[goal?.distance as RaceDistance];
  const climb = goal?.climbM;
  if (!km || typeof climb !== "number" || !Number.isFinite(climb) || climb <= 0)
    return 0;
  return climb / km;
}

/** Run26 (2): whether a race makes a trail plan (`TRAIL_CLIMB_M_PER_KM`). */
export function isTrailRace(goal: ClimbedRace | null | undefined): boolean {
  return climbPerKm(goal) >= TRAIL_CLIMB_M_PER_KM;
}

/** Run26 (2): whether a trail race's descents add downhill running
 *  (`DESCENT_HEAVY_M_PER_KM`). */
export function isDescentHeavy(goal: ClimbedRace | null | undefined): boolean {
  return climbPerKm(goal) >= DESCENT_HEAVY_M_PER_KM;
}

/**
 * Run26 (2): how much longer a kilometre of the race takes than one on the
 * flat, as ITRA's km-effort counts it: 1 plus a hundredth of the climb a
 * kilometre. A trail plan's long runs, sized in time, take it, so they are
 * the time a run on ground like the race's takes. 1 for a race below the
 * trail threshold, whose course is run as flat.
 */
export function climbEffortFactor(
  goal: ClimbedRace | null | undefined
): number {
  return isTrailRace(goal) ? 1 + climbPerKm(goal) / 100 : 1;
}

/** Run26 (2): whether a plan sizes its long runs in time on feet, not
 *  kilometres: an ultra's, and a trail race's at any distance. */
export function sizesLongRunsInTime(
  goal: ClimbedRace | null | undefined
): boolean {
  return isUltraDistance(goal?.distance) || isTrailRace(goal);
}

/**
 * PR-K Q9b — distance-aware hard cap on taper duration.
 *
 * Replaces the prior 25%-of-plan rule which mis-scaled at the short
 * end (a full-length 5K plan landed on 2 weeks of taper — too much
 * for a 5K). Each entry counts taper weeks IMMEDIATELY BEFORE the
 * final race week (which keeps its own "race" phase classification).
 *
 *   5K       → 1 taper week
 *   10K      → 1 taper week
 *   half     → 2 taper weeks
 *   marathon → 3 taper weeks
 *
 * Hard cap: taper phase begins at `totalWeeks - taperWeeks - 1`
 * (the -1 leaves room for the trailing race week). For plans whose
 * `totalWeeks` is shorter than `taperWeeks + base + build` (eg. a
 * compressed 4-week marathon plan), taper still respects the cap
 * but the build phase collapses first. Base phase is then whatever
 * remains, never negative.
 */
export const TAPER_WEEKS_BY_DISTANCE: Record<RaceDistance, number> = {
  "5k": 1,
  "10k": 1,
  half: 2,
  marathon: 3,
  /* Run26 (2): an ultra keeps the marathon's three weeks and Run22's
     stepped long run. A Tropos heuristic: the running handoff takes no
     taper length from a source. */
  "50k": 3,
  "50mi": 3,
  "100k": 3,
};

/**
 * Run24 (3), deep dive D9: the longest a race block runs, by distance,
 * inside the lock's 16 to 20 weeks. A race further out than this ran the
 * same block stretched: a marathon a year out was fifteen weeks of easy
 * running and a long run that did not move for six months. Its plan now
 * runs a rolling base first (`raceBlockStart`), and the block takes the
 * last of these weeks. The short races take the lock's lowest, the
 * marathon its highest. A Tropos heuristic in the RUN-EV-06 register.
 */
export const RACE_BLOCK_MAX_WEEKS: Record<RaceDistance, number> = {
  "5k": 16,
  "10k": 16,
  half: 18,
  marathon: 20,
  // Run26 (2): an ultra takes the lock's highest, as the marathon does.
  "50k": 20,
  "50mi": 20,
  "100k": 20,
};

/** How many of a race plan's weeks come before its race block: the weeks
 *  of rolling base, 0 for a plan the block fits (`RACE_BLOCK_MAX_WEEKS`). */
export function raceBlockStart(
  totalWeeks: number,
  distance: RaceDistance
): number {
  return Math.max(0, totalWeeks - RACE_BLOCK_MAX_WEEKS[distance]);
}

/** Run24 (3): a rolling plan's cycle, three weeks that build and one that
 *  steps back, the race block's own four (`STEP_BACK_EVERY`). */
export const ROLLING_CYCLE_WEEKS = 4;

/** The first week of a rolling run that may step back: three weeks in, so
 *  the first cycle builds before it eases. */
const ROLLING_FIRST_STEP_BACK = 3;

/**
 * Whether week `weekIndex` of a rolling run steps back (Run24 (3)): every
 * fourth, counted so the cycle lands on `alignTo`'s, and never in the first
 * three weeks. A rolling plan counts from its own first week (`alignTo` 0);
 * a race plan's rolling base counts back from the block's first week, so
 * its step-backs run on into the block's every four weeks.
 */
export function isRollingStepBack(weekIndex: number, alignTo = 0): boolean {
  if (weekIndex < ROLLING_FIRST_STEP_BACK) return false;
  const cycle = ROLLING_CYCLE_WEEKS;
  return (((weekIndex - alignTo) % cycle) + cycle) % cycle === cycle - 1;
}

/** Of a race block's weeks before its taper, the share that is base; the
 *  rest is build. */
export const BASE_SHARE = 0.4;

/**
 * Run24 (2), deep dive D3: the base share of a plan made for a regular
 * runner whose own week is already above the plan's base (`RunPlan
 * .shortBase`). A base week holds no tempo or intervals, and such a runner
 * already runs the easy weeks a base builds, so the build starts sooner: a
 * 16-week half's from its fifth week, not its seventh. Week 0 stays
 * base in every plan. A Tropos heuristic, a quarter, about the foundation
 * phase's share of Daniels' four-phase plan.
 */
export const SHORT_BASE_SHARE = 0.25;

/**
 * The phase of a week of a race block. `shortBase` is the plan's own
 * (`RunPlan.shortBase`): every reader of a plan's phases passes it, so the
 * label on screen, the session's words, the race-pace rules, the lifting's
 * race weeks and the generator agree on where the build starts. The taper,
 * race week and the step-back weeks (`isRunStepBackWeek`) do not depend on
 * it.
 *
 * Run24 (3), deep dive D9: a plan longer than its block
 * (`RACE_BLOCK_MAX_WEEKS`) is base until the block starts, and the block's
 * weeks are phased as a block of its own length, so every reader of a
 * plan's week agrees with the weeks the generator builds.
 */
export function getPhaseForWeek(
  weekIndex: number,
  totalWeeks: number,
  distance: RaceDistance,
  shortBase?: boolean | null
): "base" | "build" | "taper" | "race" {
  const before = raceBlockStart(totalWeeks, distance);
  if (before > 0) {
    if (weekIndex < before) return "base";
    return getPhaseForWeek(
      weekIndex - before,
      totalWeeks - before,
      distance,
      shortBase
    );
  }
  if (weekIndex >= totalWeeks - 1) return "race";
  const taperWeeks = TAPER_WEEKS_BY_DISTANCE[distance];
  /* Taper occupies the `taperWeeks` immediately before the final
     race week. For a 12-week marathon (taperWeeks=3): race=11,
     taper=8/9/10, build/base split the remainder. */
  if (weekIndex >= totalWeeks - 1 - taperWeeks) return "taper";
  /* Base/build split on the remaining weeks: `BASE_SHARE` of the
     pre-taper window goes to base, the rest is build, so a longer plan
     gets a longer base. */
  const preTaperWeeks = Math.max(1, totalWeeks - 1 - taperWeeks);
  const share = shortBase ? SHORT_BASE_SHARE : BASE_SHARE;
  if (weekIndex < preTaperWeeks * share) return "base";
  return "build";
}

/** The block's first build week, from 0, by the plan's base share; null
 *  when the block has none. */
export function firstBuildWeek(
  totalWeeks: number,
  distance: RaceDistance,
  shortBase?: boolean | null
): number | null {
  for (let w = 0; w < totalWeeks; w++) {
    if (getPhaseForWeek(w, totalWeeks, distance, shortBase) === "build")
      return w;
  }
  return null;
}

/** Every 4th week of a race block's ramp steps back: the long run and the
 *  easy runs ease off before the next climb (`runScheduler`'s ramp). */
export const STEP_BACK_EVERY = 4;

/** The ramp's last week, its peak: the week before the taper. 0 when the
 *  block has no room to ramp. */
export function lastRampWeekOf(totalWeeks: number, taperWeeks: number): number {
  return Math.max(0, totalWeeks - 1 - taperWeeks - 1);
}

/** Run24 (6), deep dive D2: a block shorter than this has no step-back
 *  in the week before its peak, which put the cutback and the peak side by
 *  side and the long run, medium-long and quality all jumping into the
 *  peak together. A Tropos heuristic. */
export const SHORT_BLOCK_WEEKS = 10;

/** Whether a week of the ramp steps back: every 4th, never the peak, nor
 *  the week before it in a block under `SHORT_BLOCK_WEEKS` (Run24 (6)). */
export function isRampStepBack(
  weekIndex: number,
  lastRampWeek: number,
  totalWeeks?: number
): boolean {
  if ((weekIndex + 1) % STEP_BACK_EVERY !== 0) return false;
  if (weekIndex === lastRampWeek) return false;
  return !(
    totalWeeks !== undefined &&
    totalWeeks < SHORT_BLOCK_WEEKS &&
    weekIndex === lastRampWeek - 1
  );
}

/**
 * Whether the run plan steps back in this week of its block: a step-back
 * week of the base or the build. The taper and race week cut the load their
 * own way, and a block with no room to ramp has no step-back weeks. The
 * lifting's lighter weeks fall on these with a race plan (Lift4 (9)). Base
 * and build alike, so a plan's shorter base (Run24 (2)) moves none of them.
 */
export function isRunStepBackWeek(
  weekIndex: number,
  totalWeeks: number,
  distance: RaceDistance
): boolean {
  // Run24 (3): the rolling base before a capped block steps back on the
  // cycle that runs on into the block's.
  const before = raceBlockStart(totalWeeks, distance);
  if (before > 0) {
    if (weekIndex < before) return isRollingStepBack(weekIndex, before);
    return isRunStepBackWeek(weekIndex - before, totalWeeks - before, distance);
  }
  const phase = getPhaseForWeek(weekIndex, totalWeeks, distance);
  if (phase !== "base" && phase !== "build") return false;
  const last = lastRampWeekOf(totalWeeks, TAPER_WEEKS_BY_DISTANCE[distance]);
  return last > 0 && isRampStepBack(weekIndex, last, totalWeeks);
}

/**
 * B6: the weeks of a marathon's or a half's build whose long run holds
 * race-pace blocks, counted back from the race: the week before the peak
 * long run, then every second week before it over the whole build. A turn
 * that falls on a week that holds none (`skips`: a step-back week, or a time
 * trial's, whose trial is its hard run) goes to the first before it that
 * does, so two are always at least two calendar weeks apart. Counted forward
 * from the build's second half, a marathon block held one in 12, 14, 15, 17
 * and 18 weeks and none in 13.
 *
 * The count (three in a 12-week marathon, five in 18) is a Tropos heuristic
 * on published plans, not a trial: a sub-3 marathon plan with several
 * (runna.com/pace-guides/sub-3-marathon), an outline of Pfitzinger's
 * (runningwithrock.com/pfitzinger-marathon-plan), and every two to three
 * weeks late in a block (running-evidence.md, 5.16).
 */
export function racePaceLongWeeks(input: {
  /** The ramp's last week, whose long run is the block's longest. */
  lastRampWeek: number;
  isBuild: (week: number) => boolean;
  skips: (week: number) => boolean;
}): number[] {
  const weeks: number[] = [];
  let w = input.lastRampWeek - 1;
  while (input.isBuild(w)) {
    while (input.isBuild(w) && input.skips(w)) w -= 1;
    if (input.isBuild(w)) weeks.unshift(w);
    w -= 2;
  }
  return weeks;
}

/** Run9 phase-3 (Slice B) — the taper-safe FLOOR, in weeks, per distance.
 *
 *  Floor = taperWeeks + 1 (locked 2026-05-29). Below this there isn't even
 *  room for the distance's taper plus the race week, so compressing toward
 *  the date is no longer the safe default — the plan flips to "finish-safely".
 *  5k=2, 10k=2, half=3, marathon=4. */
export function getRaceFloorWeeks(distance: RaceDistance): number {
  return TAPER_WEEKS_BY_DISTANCE[distance] + 1;
}

/** Ideal-build length per distance (5k=4, 10k=6, half=8, marathon=12). */
export function getRaceMinWeeks(distance: RaceDistance): number {
  return RACE_CONFIGS[distance].minWeeks;
}

export type RaceTiming = "healthy" | "compressible" | "below-floor";

/** Three-state timing classification for the Realign decision (Run9 phase-3):
 *
 *   weeksRemaining >= minWeeks          → "healthy"      (full ideal build)
 *   floor <= weeksRemaining < minWeeks  → "compressible" (compress-to-keep-date
 *                                          is the safe default — `compressed`)
 *   weeksRemaining < floor              → "below-floor"  (finish-safely is the
 *                                          honest default; compress no longer
 *                                          offered as safe)
 *
 * Pure; the Realign UI branches on this to pick the primary action + copy. */
export function classifyRaceTiming(input: {
  distance: RaceDistance;
  weeksRemaining: number;
}): RaceTiming {
  const minWeeks = RACE_CONFIGS[input.distance].minWeeks;
  const floor = getRaceFloorWeeks(input.distance);
  if (input.weeksRemaining >= minWeeks) return "healthy";
  if (input.weeksRemaining >= floor) return "compressible";
  return "below-floor";
}

/** Calendar weeks a race plan spans: `weeks[0]` is the week containing
 *  `weekStartDate` (already normalised to the week's first day) and the race
 *  sits in the last, so the count is the race's week index plus one. A race
 *  in the current week (or already past) is a single week ending on race day
 *  — no room for two forward weeks, and a bare 2-week floor pushed it into a
 *  phantom FUTURE week that vanished from the rail. */
export function raceCalendarWeeks(weekStartDate: Date, target: Date): number {
  // Calendar days, not elapsed hours: a DST transition between the two
  // local midnights is ±1h, which `floor` would turn into a missing week
  // for a race exactly N weeks out.
  const raceWeekOffset = Math.floor(
    calendarDaysBetween(weekStartDate, target) / 7
  );
  return raceWeekOffset <= 0 ? 1 : Math.max(raceWeekOffset + 1, 2);
}

/** Whole local calendar days from `a` to `b` (negative when `b` is earlier). */
export function calendarDaysBetween(a: Date, b: Date): number {
  const utc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(b) - utc(a)) / 86400000);
}

/** Of `blockWeeks` calendar weeks, the ones the runner can TRAIN in. The
 *  race's week holds training days only when the race is not its first
 *  day: a Monday race makes the block one week longer than the training it
 *  contains, and read as block weeks a 5k three Mondays out came back
 *  "healthy" with quality sessions in it. The race's weekday is fixed for
 *  the life of the plan, so this is the same on creation and on every
 *  carried regen — which is what lets it be derived rather than persisted.
 *  The declaration side is the lead-in's: a plan declared from a Thursday
 *  counts its weeks from the Monday after (`startsPartway`), so the part
 *  week it was declared in is not one of them. */
export function trainingWeeksOf(blockWeeks: number, target: Date): number {
  const raceOnFirstDay = weekPosition(target.getDay()) === 0;
  return Math.max(
    1,
    raceOnFirstDay && blockWeeks > 1 ? blockWeeks - 1 : blockWeeks
  );
}

/** Weeks the runner can train in before `targetDate`, counted from the week
 *  containing `currentDate` — the number `generateRacePlanV2` judges
 *  `compressed` / `belowFloor` against for a fresh plan. The Realign preview
 *  (`AdjustWeekSheet`) classifies with THIS rather than its own
 *  `ceil(daysLeft / 7)`, so the timing it previews is the one the generator
 *  lands on; `generateRacePlanV2.property.test.ts` pins the two together. */
export function raceTrainingWeeks(args: {
  currentDate: string;
  targetDate: string;
}): number {
  const target = parseLocalDate(args.targetDate);
  const weekStartDate = startOfLocalWeek(parseLocalDate(args.currentDate));
  return trainingWeeksOf(raceCalendarWeeks(weekStartDate, target), target);
}

/**
 * Clamp a carried 0-based `currentWeek` into a freshly (re)generated plan's
 * bounds. `currentWeek` is 0-based and the race cockpit renders
 * `currentWeek + 1`, so the last valid index is `totalWeeks - 1` — clamping to
 * `totalWeeks` (the previous behaviour) would still display "Week N+1 of N".
 * Returns a value in `[0, totalWeeks - 1]`, or 0 for a degenerate plan.
 */
export function clampPlanWeek(currentWeek: number, totalWeeks: number): number {
  if (!Number.isFinite(totalWeeks) || totalWeeks <= 0) return 0;
  return Math.min(Math.max(0, currentWeek), totalWeeks - 1);
}

export function getRacePhaseLabel(
  weekIndex: number,
  totalWeeks: number,
  distance: RaceDistance,
  /** The plan's `RunPlan.shortBase` (Run24 (2)). */
  shortBase?: boolean | null
): string {
  const phase = getPhaseForWeek(weekIndex, totalWeeks, distance, shortBase);
  return phase.charAt(0).toUpperCase() + phase.slice(1);
}

/**
 * Convenience predicate for surfacing UI affordances (PR-K Q9d):
 * is the current week IN the taper phase for this race plan? Returns
 * false for non-race-prep modes (no totalWeeks / distance available).
 */
export function isCurrentWeekInTaper(
  currentWeek: number | undefined,
  totalWeeks: number | undefined,
  distance: RaceDistance | undefined
): boolean {
  if (currentWeek == null || totalWeeks == null || !distance) return false;
  return getPhaseForWeek(currentWeek, totalWeeks, distance) === "taper";
}

/**
 * Is the current week part of the race WIND-DOWN — taper or race week?
 *
 * Distinct from {@link isCurrentWeekInTaper} on purpose: that one answers
 * "which phase is this" for labelling, and race week is genuinely not the
 * taper. This one answers "is load already being deliberately cut", which
 * is the question a second load-cutting feature has to ask before it acts,
 * and both phases answer yes.
 *
 * Exists for the deload-suggest guard. The P1d lock pins "deload-suggest
 * banner suppressed when the plan is tapering — taper IS the deload; no
 * double-deload", and race week is the deepest part of that same wind-down:
 * proposing a lifting deload in race week is the advice the pin exists to
 * prevent, one week later.
 *
 * The lock words that pin as `programState.runPlan.phase === 'taper'`, and
 * that field CANNOT hold "taper" — `RunPlan.phase` is typed `"recovery"`
 * and nothing writes anything else. Implemented literally, the guard would
 * have compared against a value no writer produces and never fired: the
 * same shape as PR #1775's `templateId === "race"`, which read as covered
 * for months while the accept path was fiction. Phase is DERIVED per week
 * by `getPhaseForWeek`, so that is what the guard reads.
 */
export function isCurrentWeekInRaceWindDown(
  currentWeek: number | undefined,
  totalWeeks: number | undefined,
  distance: RaceDistance | undefined
): boolean {
  if (currentWeek == null || totalWeeks == null || !distance) return false;
  const phase = getPhaseForWeek(currentWeek, totalWeeks, distance);
  return phase === "taper" || phase === "race";
}

/** A race against the long run a plan builds before it (deep dive D11,
 *  `raceLongRunReach`). */
export interface RaceLongRunReach {
  /** The longest long run the plan builds before the race. */
  longestKm: number;
  /** Its minutes, where the plan's long runs are by time (C1): what the
   *  person is told, as their pace isn't known. */
  longestMinutes?: number;
  /** The race's distance. */
  raceKm: number;
  /** The longest the same plan builds for this runner when it has the
   *  weeks a full block takes (`getRaceMinWeeks`, and two more). */
  fullKm: number;
}

/** Of the long run a full block builds, the share a return has to reach
 *  before its race for the welcome-back sheet to offer the rebuild first
 *  (deep dive D11) and the race planner to lead with it (D8). A Tropos heuristic in the RUN-EV-06 register, not a
 *  source rule: a half plan that peaks at 20 km is in reach from 15. */
export const RACE_REACH_SHARE = 0.75;

/**
 * Whether a race is out of the plan's reach (deep dive D11): its long run
 * gets neither to the race's distance nor to `RACE_REACH_SHARE` of what a
 * full block builds. A 5K the plan already runs past is in reach however
 * close; a marathon whose long run gets to the plan's own peak is in reach
 * though the peak is well short of 42.2 km.
 */
export function raceOutOfReach(reach: RaceLongRunReach | null): boolean {
  return (
    !!reach &&
    reach.longestKm < reach.raceKm &&
    reach.longestKm < RACE_REACH_SHARE * reach.fullKm
  );
}

/**
 * PR-D / PR-E: recovery duration by race distance, in whole weeks.
 * Used by `completeRunDay` to set `runPlan.recoveryEndDate` when a
 * race-day runDay transitions to completed_*. Standard coach
 * periodisation: bigger races → longer recovery.
 */
export function recoveryWeeksForDistance(distance: RaceDistance): number {
  switch (distance) {
    case "5k":
      return 1;
    case "10k":
      return 2;
    case "half":
      return 3;
    case "marathon":
      return 4;
    // Run26 (2): a 50K the marathon's four weeks, a 50 miler and a 100K
    // five (`RECOVERY_STEPS`). Tropos heuristics.
    case "50k":
      return 4;
    case "50mi":
    case "100k":
      return 5;
  }
}
