import { describe, it, expect } from "vitest";
import {
  getRaceGoalPlannerState,
  newRunnerRaceNote,
  raceRunDaysNote,
  raceTargetVerdict,
  type RaceDistance,
  type RaceGoalPlannerInput,
} from "../raceGoalPlanner";
import { newRunnerUntil } from "@/features/program/newRunner";
import { addLocalDays, localDateString, parseLocalDate } from "../dateHelpers";

// Deterministic "today" — the helper never reads the wall clock.
const TODAY = "2026-06-01"; // a Monday

const base: RaceGoalPlannerInput = {
  distance: "marathon",
  targetDate: "",
  currentDate: TODAY,
  liftDays: 3,
  weeklyRunDays: 3,
};

describe("getRaceGoalPlannerState", () => {
  // Run24 (1): setup states the plan's longest run, in time too where a
  // pace gives it.
  it("states the longest run a full plan builds to", () => {
    const full = { ...base, targetDate: "2026-10-04" };
    const at = (easyPaceSPerKm: number | null) =>
      getRaceGoalPlannerState({ ...full, easyPaceSPerKm }).statusDescription;
    expect(at(null)).toMatch(/ Your longest run will be \d+ km\.$/);
    // 30 km at 6:00 /km is three hours.
    expect(at(360)).toBe(
      "Full Base → Build → Taper → Race progression for your marathon. Your longest run will be 30 km, about 3 h."
    );
  });

  // ── State A — no date ──────────────────────────────────────────────
  it("State A: empty date → empty status, no CTA, calm prompt", () => {
    const s = getRaceGoalPlannerState(base);
    expect(s.status).toBe("empty");
    expect(s.ctaLabel).toBe("");
    expect(s.statusDescription).toBe(
      "Choose your race date to preview the plan."
    );
    expect(s.weeksOut).toBe(0);
    expect(s.daysOut).toBe(0);
    // Distance-only fields are valid even with no date.
    expect(s.idealWeeks).toBe(12);
    expect(s.floorWeeks).toBe(4);
    expect(s.recoveryWeeks).toBe(4);
    expect(s.distanceLabel).toBe("Marathon");
  });

  // ── State B — past date ────────────────────────────────────────────
  it("State B: past date → invalid status, no CTA", () => {
    const s = getRaceGoalPlannerState({ ...base, targetDate: "2026-05-01" });
    expect(s.status).toBe("invalid");
    expect(s.ctaLabel).toBe("");
    expect(s.statusDescription).toBe("Pick a future race date.");
  });

  it("race date == today is VALID (mirrors raceDateInvalid: past-or-empty only)", () => {
    const s = getRaceGoalPlannerState({ ...base, targetDate: TODAY });
    expect(s.status).not.toBe("invalid");
    expect(s.daysOut).toBe(0);
    // Marathon with ~0 weeks is below the floor → mostly-easy.
    expect(s.status).toBe("below-floor");
  });

  // ── State C — healthy build ────────────────────────────────────────
  it("State C: marathon far out → healthy, full progression, Save race plan", () => {
    const s = getRaceGoalPlannerState({ ...base, targetDate: "2026-12-01" });
    expect(s.status).toBe("healthy");
    expect(s.compressed).toBe(false);
    expect(s.belowFloor).toBe(false);
    expect(s.ctaLabel).toBe("Save race plan");
    expect(s.statusTitle).toBe("Good runway");
    expect(s.firstWeekPhase).toBe("Base");
    expect(s.weeksOut).toBeGreaterThanOrEqual(12);
  });

  // ── State D — compressed but workable ──────────────────────────────
  it("State D: marathon 6 weeks out → compressed, Save compressed plan", () => {
    const s = getRaceGoalPlannerState({ ...base, targetDate: "2026-07-13" });
    expect(s.daysOut).toBe(42);
    expect(s.weeksOut).toBe(6);
    expect(s.status).toBe("compressed");
    expect(s.compressed).toBe(true);
    expect(s.belowFloor).toBe(false);
    expect(s.ctaLabel).toBe("Save compressed plan");
    expect(s.statusTitle).toBe("Short runway");
    // The compressed band packs the long-run build into fewer weeks, so its
    // jumps are the steepest in the system (racePlanSafetySweep): the copy
    // says so, as the race cockpit does, rather than "a shorter
    // long-run progression". Deep dive D8: it says it of this plan's weeks,
    // which climb to an 18 km long run, 2 km a week (Run24 (6)), and hold
    // tempo and intervals; with a full block's 30 km and more (Run24 (1)),
    // 18 km is out of the marathon's reach, which leads.
    expect(s.statusDescription).not.toMatch(/shorter long-run/);
    expect(s.statusDescription).toBe(
      "By race day the plan’s long run gets to 18 km, and a marathon is 42.2 km. A later race or a shorter one gives it time. Fewer quality sessions than a full plan."
    );
    // "Hard" is the effort word only (Run21 (4)): the family is "quality
    // sessions".
    expect(s.statusDescription).not.toMatch(/\bhard\b/i);
  });

  // Run24 (7): a race too close says so first, then what gives it time,
  // and still offers the plan.
  it("leads a race too close with the alternatives, and still offers the plan", () => {
    const tight = getRaceGoalPlannerState({
      ...base,
      targetDate: "2026-06-22",
      newRunnerUntil: newRunnerUntil("new", TODAY),
    });
    expect(tight.status).toBe("below-floor");
    expect(tight.statusDescription).toMatch(
      /^Too soon for a full marathon build\. A later race or a shorter one gives it time\. /
    );
    expect(tight.ctaLabel).toBe("Save mostly-easy plan");
  });

  // A 5K is the shortest race there is: only a later one gives it time.
  it("offers a 5K a later race, never a shorter one", () => {
    const tight = getRaceGoalPlannerState({
      ...base,
      distance: "5k",
      targetDate: "2026-06-05",
      newRunnerUntil: newRunnerUntil("new", TODAY),
    });
    expect(tight.status).toBe("below-floor");
    expect(tight.statusDescription).toMatch(
      /^Too soon for a full 5K build\. A later race gives it time\. /
    );
    expect(tight.statusDescription).not.toMatch(/shorter/);
  });

  // ── State E — below floor / finish safely ──────────────────────────
  it("State E: marathon 3 weeks out → below-floor, Save mostly-easy plan", () => {
    const s = getRaceGoalPlannerState({ ...base, targetDate: "2026-06-22" });
    expect(s.daysOut).toBe(21);
    expect(s.weeksOut).toBe(3);
    expect(s.status).toBe("below-floor");
    expect(s.belowFloor).toBe(true);
    expect(s.ctaLabel).toBe("Save mostly-easy plan");
    expect(s.statusTitle).toBe("Very tight");
    expect(s.statusDescription).toContain("mostly-easy");
    expect(s.statusDescription).toMatch(/no quality sessions/);
    expect(s.statusDescription).not.toMatch(/\bhard\b/i);
  });

  // ── Distance-awareness: same window, different status by distance ──
  it("is distance-aware: a 5-week window is healthy for 5k but compressed for marathon", () => {
    const fiveWeeks = "2026-07-06"; // 35 days out
    const fiveK = getRaceGoalPlannerState({
      ...base,
      distance: "5k",
      targetDate: fiveWeeks,
    });
    const marathon = getRaceGoalPlannerState({
      ...base,
      distance: "marathon",
      targetDate: fiveWeeks,
    });
    expect(fiveK.daysOut).toBe(35);
    expect(fiveK.status).toBe("healthy"); // 5 >= 5k minWeeks (4)
    expect(marathon.status).toBe("compressed"); // 5 < marathon minWeeks (12), >= floor (4)
  });

  it("5k 3 weeks out is compressed (3 < 5k ideal 4), not healthy", () => {
    const s = getRaceGoalPlannerState({
      ...base,
      distance: "5k",
      targetDate: "2026-06-22",
    });
    expect(s.status).toBe("compressed");
  });

  // ── Double days arithmetic ─────────────────────────────────────────
  it("reports double days when lift + run days overflow the week", () => {
    const s = getRaceGoalPlannerState({
      ...base,
      liftDays: 6,
      weeklyRunDays: 3,
      targetDate: "2026-12-01",
    });
    expect(s.doubleDays).toBe(2); // 6 + 3 - 7
  });

  it("reports zero double days when lift + run days fit in the week", () => {
    const s = getRaceGoalPlannerState({
      ...base,
      liftDays: 3,
      weeklyRunDays: 3,
      targetDate: "2026-12-01",
    });
    expect(s.doubleDays).toBe(0);
  });

  // ── Single-source headline: weeksOut is natural, never the clamped floor ──
  it("displays truthful days/weeks for a sub-2-week race (not the engine's floor of 2)", () => {
    const s = getRaceGoalPlannerState({ ...base, targetDate: "2026-06-05" });
    expect(s.daysOut).toBe(4);
    expect(s.weeksOut).toBe(1); // ceil(4/7) — NOT the engine's clamped totalWeeks (2)
    expect(s.status).toBe("below-floor");
  });

  it("recommendedRunDays reflects the run days the plan builds", () => {
    const s = getRaceGoalPlannerState({
      ...base,
      weeklyRunDays: 4,
      targetDate: "2026-12-01",
    });
    expect(s.recommendedRunDays).toBeGreaterThan(0);
    expect(s.recommendedRunDays).toBeLessThanOrEqual(7);
  });
});

/* Run19: the preview shows what the save keeps. A plan made on a Thursday
   saves no run before the Thursday, so the first week's minutes are the
   remaining days' (the save's own), while the run days a week stay the
   plan's shape. */
describe("getRaceGoalPlannerState — a plan made mid-week", () => {
  const input = (currentDate: string) => ({
    ...base,
    distance: "10k" as const,
    currentDate,
    weeklyRunDays: 4,
    targetDate: "2026-09-01",
  });

  it("keeps the run days a week, and counts only the minutes from today", () => {
    const monday = getRaceGoalPlannerState(input(TODAY));
    const thursday = getRaceGoalPlannerState(input("2026-06-04"));
    expect(thursday.recommendedRunDays).toBe(monday.recommendedRunDays);
    expect(thursday.firstWeekMinutes).toBeLessThan(monday.firstWeekMinutes);
    expect(thursday.firstWeekMinutes).toBeGreaterThan(0);
  });
});

/* A plan made Thursday to Sunday starts with a lead-in, and its weekly
   shape is the week after: its hard runs on lift days are still counted. */
describe("getRaceGoalPlannerState — a plan with a lead-in", () => {
  // A lift every day, runs on Tuesday, Thursday and Sunday.
  const EVERY_DAY_LIFTS = Array.from({ length: 7 }, (_, day) => ({
    day,
    type: [1, 3, 6].includes(day) ? ("both" as const) : ("lift" as const),
  }));
  const input = (currentDate: string): RaceGoalPlannerInput => ({
    ...base,
    distance: "half",
    currentDate,
    liftDays: 7,
    weeklyRunDays: 3,
    targetDate: "2026-10-04",
    weekSchedule: EVERY_DAY_LIFTS,
  });

  it("counts the same clashes as a plan made on the Monday", () => {
    const monday = getRaceGoalPlannerState(input(TODAY));
    expect(monday.hardClashDays).toBeGreaterThan(0);
    for (const day of ["2026-06-04", "2026-06-06"]) {
      const later = getRaceGoalPlannerState(input(day));
      expect(later.hardClashDays).toBe(monday.hardClashDays);
      expect(later.recommendedRunDays).toBe(monday.recommendedRunDays);
    }
  });
});

/* Run19: a plan made after its week's last run day starts on next week's
   runs, and the preview shows that week. */
describe("getRaceGoalPlannerState — a plan made after the week's last run", () => {
  const TUE_WED_SAT_RUNS = [
    { day: 0, type: "rest" as const },
    { day: 1, type: "lift" as const },
    { day: 2, type: "run" as const },
    { day: 3, type: "run" as const },
    { day: 4, type: "lift" as const },
    { day: 5, type: "lift" as const },
    { day: 6, type: "run" as const },
  ];
  const input = (currentDate: string): RaceGoalPlannerInput => ({
    ...base,
    distance: "10k",
    currentDate,
    weeklyRunDays: 3,
    targetDate: "2026-09-01",
    weekSchedule: TUE_WED_SAT_RUNS,
  });

  it("previews next week's runs, as a plan made that Monday", () => {
    const sunday = getRaceGoalPlannerState(input("2026-06-07"));
    const monday = getRaceGoalPlannerState(input("2026-06-08"));
    expect(sunday.firstWeekMinutes).toBeGreaterThan(0);
    expect(sunday.firstWeekMinutes).toBe(monday.firstWeekMinutes);
    expect(sunday.firstWeekPhase).toBe(monday.firstWeekPhase);
    expect(sunday.recommendedRunDays).toBe(3);
  });
});

/* Pgm7 A7: a race plan needs at least two run days a week, and a
   marathon's setup recommends three. */
describe("raceRunDaysNote", () => {
  it("says a race plan needs two runs a week, under two", () => {
    expect(raceRunDaysNote("5k", 1)).toMatch(/needs at least two runs a week/);
  });

  it("recommends three for a marathon, and offers a half or a later date", () => {
    expect(raceRunDaysNote("marathon", 2)).toBe(
      "A marathon plan works best on three runs a week. Add a day, or choose a half marathon or a later date."
    );
  });

  it("says nothing when the count suits the race", () => {
    expect(raceRunDaysNote("5k", 2)).toBeNull();
    expect(raceRunDaysNote("half", 2)).toBeNull();
    expect(raceRunDaysNote("marathon", 3)).toBeNull();
  });
});

/* Pgm8 (R14c): when someone new to running picks a race the plan can't
   build to, setup says so and suggests run-walking it or a later date. The
   plan can't build to a race that would take them more than twice the
   longest run it reaches before race week (a Tropos heuristic). A new
   runner's runs are run-walk for six weeks, ending at 20 minutes non-stop,
   then grow five minutes a week (Run20 (5)). */
describe("newRunnerRaceNote", () => {
  // TODAY is a Monday, so the six weeks end on the Monday of 13 July.
  const until = newRunnerUntil("new", TODAY);
  const weeksOut = (weeks: number, from = TODAY) =>
    localDateString(addLocalDays(parseLocalDate(from), weeks * 7));
  const note = (
    distance: RaceDistance,
    targetDate: string,
    newRunner: string | null = until,
    currentDate = TODAY
  ) =>
    newRunnerRaceNote({
      distance,
      targetDate,
      currentDate,
      newRunnerUntil: newRunner,
    });

  it("says so for a half twelve weeks out, with run-walking it or a later date", () => {
    // Set up on a Sunday for a Sunday race: the plan's runs build to 45
    // minutes by the week before race week, and the half takes about two
    // and a half hours at a new runner's pace.
    const sunday = "2026-06-07";
    expect(
      note("half", weeksOut(12, sunday), newRunnerUntil("new", sunday), sunday)
    ).toBe(
      "Your plan builds to about 45 min of running by then, and a half marathon takes about 2 h 30 min to 3 h. Walk breaks are fine in a race. Plan them before you need them, or choose a later date."
    );
    // From a Monday to a Monday the plan has one more week to build in.
    expect(note("half", weeksOut(12))).toMatch(
      /^Your plan builds to about 50 min of running by then, and a half marathon takes about 2 h 30 min to 3 h\./
    );
  });

  it("says nothing for a 5K eight weeks out", () => {
    // Built to 30 minutes by then, and the 5K takes about 35.
    expect(note("5k", weeksOut(8))).toBeNull();
  });

  it("says nothing for anyone who isn't new to running", () => {
    expect(note("half", weeksOut(12), null)).toBeNull();
    expect(
      note("half", weeksOut(12), newRunnerUntil("occasional", TODAY))
    ).toBeNull();
    expect(
      note("half", weeksOut(12), newRunnerUntil("regular", TODAY))
    ).toBeNull();
  });

  it("says nothing for a marathon a year out, and says so half a year out", () => {
    // A year out the runs have built far past half the marathon's five
    // hours by race week; half a year out they reach two.
    expect(note("marathon", weeksOut(52))).toBeNull();
    expect(note("marathon", weeksOut(26))).toBe(
      "Your plan builds to about 2 h of running by then, and a marathon takes about 5 to 6 hours. Walk breaks are fine in a race. Plan them before you need them, or choose a later date."
    );
  });

  it("says the plan is still run-walk when the race comes in its first weeks", () => {
    expect(note("5k", weeksOut(4))).toBe(
      "Your plan is still run-walk by then, and a 5K takes about 35 to 45 min. Walk breaks are fine in a race. Plan them before you need them, or choose a later date."
    );
    // The week before a race six weeks out runs 20 minutes non-stop: enough
    // for a 5K by the rule, not for a 10K.
    expect(note("5k", weeksOut(6))).toBeNull();
    expect(note("10k", weeksOut(6))).toBe(
      "Your plan is still run-walk by then, and a 10K takes about 1 h 10 min to 1 h 30 min. Walk breaks are fine in a race. Plan them before you need them, or choose a later date."
    );
  });

  it("reads this week's runs when the race is this week", () => {
    // No week comes before race week, and this week is the first run-walk.
    expect(note("5k", TODAY)).toMatch(/^Your plan is still run-walk by then/);
    expect(note("5k", "2026-06-07")).toMatch(
      /^Your plan is still run-walk by then/
    );
    // Past the run-walk weeks, as in Settings: this week's 65 minutes, not
    // last week's 60.
    expect(note("marathon", "2026-09-10", until, "2026-09-07")).toBe(
      "Your plan builds to about 1 h 5 min of running by then, and a marathon takes about 5 to 6 hours. Walk breaks are fine in a race. Plan them before you need them, or choose a later date."
    );
  });

  it("asks for more than twice the longest run, not twice", () => {
    // A 10K takes 70 minutes: built to 35, it is exactly twice.
    expect(note("10k", weeksOut(9))).toBeNull();
    expect(note("10k", weeksOut(8))).toBe(
      "Your plan builds to about 30 min of running by then, and a 10K takes about 1 h 10 min to 1 h 30 min. Walk breaks are fine in a race. Plan them before you need them, or choose a later date."
    );
  });

  it("says nothing without a race date, or for one already past", () => {
    expect(note("half", "")).toBeNull();
    expect(note("half", "2026-05-31")).toBeNull();
  });

  it("is the planner's line, and only for a new runner", () => {
    const plan = (newRunner: string | null) =>
      getRaceGoalPlannerState({
        ...base,
        distance: "half",
        targetDate: weeksOut(12),
        newRunnerUntil: newRunner,
      });
    // Six run-walk weeks end at 20 minutes non-stop; five more a week from
    // 13 July makes 50 by the week of 17 August, the one before race week.
    // The half at 7:00 /km is 21.0975 × 7 ≈ 148 min, more than twice 50.
    expect(plan(until).newRunnerNote).toBe(
      "Your plan builds to about 50 min of running by then, and a half marathon takes about 2 h 30 min to 3 h. Walk breaks are fine in a race. Plan them before you need them, or choose a later date."
    );
    expect(plan(null).newRunnerNote).toBeNull();
    expect(getRaceGoalPlannerState(base).newRunnerNote).toBeNull();
  });

  /* Past the window, 40 minutes in one go, a new runner's long run climbs
     the plan's own ladder, so the line reads the plan's longest run, as
     the status line does, not the build's five minutes a week. */
  it("reads the plan's own long run once the window is over", () => {
    const marathon = (weeks: number) =>
      getRaceGoalPlannerState({
        ...base,
        targetDate: weeksOut(weeks),
        newRunnerUntil: until,
        easyPaceSPerKm: 470,
      });
    // Twenty weeks out the plan's long run reaches 16 km, about 2 h 5 min
    // at 7:50 /km, which the status line says too.
    expect(marathon(20).newRunnerNote).toBe(
      "Your plan builds to about 2 h 5 min of running by then, and a marathon takes about 5 to 6 hours. Walk breaks are fine in a race. Plan them before you need them, or choose a later date."
    );
    expect(marathon(20).statusDescription).toContain(
      "Your longest run will be 16 km, about 2 h 5 min."
    );
    // Twenty-four weeks out it reaches 22 km, about 2 h 50 min: more than
    // half the marathon. The build's minutes alone said 1 h 50.
    expect(marathon(24).statusDescription).toContain(
      "Your longest run will be 22 km, about 2 h 50 min."
    );
    expect(marathon(24).newRunnerNote).toBeNull();
  });
});

describe("raceTargetVerdict — A2 feasibility (display register)", () => {
  // A 20:00 5K benchmark ≈ VDOT 49.8.
  const fitness = { benchmark: { distanceM: 5000, timeS: 1200 }, vdot: null };

  it("null without a target time or without a benchmark", () => {
    expect(
      raceTargetVerdict({
        unit: "km",
        distance: "5k",
        targetTimeS: undefined,
        runFitness: fitness,
      })
    ).toBeNull();
    expect(
      raceTargetVerdict({
        unit: "km",
        distance: "5k",
        targetTimeS: 1200,
        runFitness: null,
      })
    ).toBeNull();
  });

  it("bands order with the gap, and the line stays in the honest register", () => {
    const at = (timeS: number) =>
      raceTargetVerdict({
        unit: "km",
        distance: "5k",
        targetTimeS: timeS,
        runFitness: fitness,
      })!;
    // Gaps measured against the real VDOT curve (current = 49.8):
    expect(at(1260).band).toBe("on_track"); // 21:00 → gap −2.8
    expect(at(1170).band).toBe("within_reach"); // 19:30 → gap +1.5
    expect(at(1130).band).toBe("stretch"); // 18:50 → gap +3.6
    expect(at(1090).band).toBe("long_shot"); // 18:10 → gap +5.9
    const line = at(1130).line;
    expect(line).toMatch(/Tropos estimate, not a promise/);
    expect(line).not.toMatch(/guarantee|will run|safe/i);
    // A2 feasibility gate: ONLY the long_shot line carries the pace-hold
    // note (the enrichment gate declines the goal pace on the same band).
    expect(at(1090).line).toMatch(/paces stay on your current fitness/i);
    expect(at(1130).line).not.toMatch(/paces stay on your current fitness/i);
  });

  it("a half or marathon stretch run past threshold says the paces stay, as the gate holds them (running 5)", () => {
    // Current VDOT 49.8: threshold 4:16 to 4:21 /km.
    const at = (distance: "half" | "marathon", timeS: number) =>
      raceTargetVerdict({
        unit: "km",
        distance,
        targetTimeS: timeS,
        runFitness: fitness,
      })!;
    const hold = /paces stay on your current fitness/i;
    // 1:27 half: a stretch at 4:07 /km, past threshold's fast edge.
    expect(at("half", 5220).band).toBe("stretch");
    expect(at("half", 5220).line).toMatch(hold);
    // 1:30 half: within reach, its pace trained.
    expect(at("half", 5400).band).toBe("within_reach");
    expect(at("half", 5400).line).not.toMatch(hold);
    // 3:02 marathon: a stretch at 4:19 /km, slower than threshold.
    expect(at("marathon", 10920).band).toBe("stretch");
    expect(at("marathon", 10920).line).not.toMatch(hold);
  });

  it("the band is unit-free; only the quoted goal pace converts", () => {
    /* Feasibility comes from VDOT, so a goal cannot become more
       achievable by being read in miles. 50:00 for 10K is 5:00/km =
       8:03/mi. */
    const args = {
      distance: "10k" as const,
      targetTimeS: 3000,
      runFitness: fitness,
    };
    const km = raceTargetVerdict({ ...args, unit: "km" })!;
    const mi = raceTargetVerdict({ ...args, unit: "mi" })!;
    expect(mi.band).toBe(km.band);
    expect(mi.goalPaceS).toBe(km.goalPaceS); // stored value stays sec/km
    expect(km.line).toContain("Goal pace 5:00 /km");
    expect(mi.line).toContain("Goal pace 8:03 /mi");
  });

  it("goal pace is the target spread over the distance", () => {
    const v = raceTargetVerdict({
      unit: "km",
      distance: "10k",
      targetTimeS: 3000, // 50:00 → 5:00/km
      runFitness: fitness,
    })!;
    expect(Math.round(v.goalPaceS)).toBe(300);
  });
});

/* C (owner, 1 November 2026): "Good runway" counted weeks only. The verdict
   now weighs where the long run starts against what the race's plan
   reaches in the weeks left. */
describe("getRaceGoalPlannerState — the runway from the running starting point", () => {
  const monday = "2026-11-02";
  const start = {
    version: 1 as const,
    experience: "building" as const,
    weeklyMinutes: 25,
    longestRunMinutes: 25,
    confirmedAt: monday,
    source: "recorded" as const,
  };
  const weeksOut = (weeks: number, weekday = 5) =>
    localDateString(addLocalDays(parseLocalDate(monday), weeks * 7 + weekday));
  const at = (
    distance: RaceDistance,
    targetDate: string,
    runningBaseline: typeof start | null
  ) =>
    getRaceGoalPlannerState({
      ...base,
      distance,
      targetDate,
      currentDate: monday,
      liftDays: 4,
      weeklyRunDays: 6,
      runningBaseline,
    });

  it("says plainly when the long run can't climb to the race's in the weeks left", () => {
    // A marathon thirteen weeks out is a full build by the weeks alone...
    const plain = at("marathon", weeksOut(12), null);
    expect(plain.status).toBe("healthy");
    expect(plain.statusTitle).toBe("Good runway");
    // ...but from a 25-minute longest run the long run reaches 1 h 15 min.
    // Both are said by time, as the plan's long runs are: no pace of theirs
    // is known (C1).
    const s = at("marathon", weeksOut(12), start);
    expect(s.status).toBe("healthy");
    // Run24 (6): a marathon plan with these weeks climbs 2 km a week to 26,
    // 2 h 15 min on the time ladder.
    expect(s.shortOfRace).toEqual({
      reaches: "1 h 15 min",
      raceNeeds: "2 h 15 min",
    });
    expect(s.statusTitle).toBe("Short runway for your running");
    expect(s.statusDescription).toBe(
      "Starting from your running now, the long run builds to about 1 h 15 min before race week, where a marathon plan with these weeks builds to 2 h 15 min. A later race or a shorter one gives it time."
    );
  });

  it("is a good runway when there's time to climb, as for the owner's April marathon", () => {
    const s = at("marathon", "2027-04-24", start);
    expect(s.shortOfRace).toBeNull();
    expect(s.statusTitle).toBe("Good runway");
    // Run24 (6): from 25 minutes, 2 km a week takes a half fourteen weeks
    // to climb to the 20 km its plan builds to; twelve reach 16 km.
    const half = at("half", weeksOut(14), start);
    expect(half.shortOfRace).toBeNull();
    expect(at("half", weeksOut(12), start).shortOfRace).toEqual({
      reaches: "1 h 15 min",
      raceNeeds: "1 h 45 min",
    });
  });

  it("says kilometres once a pace is known, and never mixes the two", () => {
    const s = getRaceGoalPlannerState({
      ...base,
      distance: "marathon",
      targetDate: weeksOut(12),
      currentDate: monday,
      liftDays: 4,
      weeklyRunDays: 6,
      runningBaseline: start,
      easyPaceSPerKm: 360,
    });
    expect(s.shortOfRace?.reaches).toMatch(/ km$/);
    expect(s.shortOfRace?.raceNeeds).toMatch(/ km$/);
  });

  it("adds the line to a compressed plan's", () => {
    const s = at("marathon", weeksOut(9), start);
    expect(s.status).toBe("compressed");
    expect(s.statusTitle).toBe("Short runway");
    // C's line leads, then what the weeks hold besides (deep dive D8).
    expect(s.statusDescription).toMatch(
      /^Starting from your running now, the long run builds to about .* gives it time\. No tempo or intervals\.$/
    );
  });
});

/* Deep dive D8: a race too close for a build was described by status, not
   by plan: "the long runs build in fewer weeks, with bigger jumps" for a
   marathon plan of twelve easy 30s. The line now says what the plan's
   weeks hold, and when the race is out of their reach (the welcome-back
   sheet's rule, `raceOutOfReach`) it says that first, as two distances. */
describe("getRaceGoalPlannerState — the words for a race too close", () => {
  const monday = "2026-06-01";
  const sunday = (weeks: number) =>
    localDateString(addLocalDays(parseLocalDate(monday), weeks * 7 - 1));
  const starting = (weeklyMinutes: number, longestRunMinutes: number) => ({
    version: 1 as const,
    experience: "regular" as const,
    weeklyMinutes,
    longestRunMinutes,
    confirmedAt: monday,
    source: "self_reported" as const,
  });
  const at = (
    distance: RaceDistance,
    weeks: number,
    extra: Partial<Parameters<typeof getRaceGoalPlannerState>[0]> = {}
  ) =>
    getRaceGoalPlannerState({
      distance,
      targetDate: sunday(weeks),
      currentDate: monday,
      liftDays: 0,
      weeklyRunDays: 4,
      ...extra,
    });

  it("a marathon four weeks out with no long run says so, not 'bigger jumps'", () => {
    const s = at("marathon", 4);
    expect(s.status).toBe("compressed");
    expect(s.statusDescription).toBe(
      "There’s no time for a long run before race day, and a marathon is 42.2 km. A later race or a shorter one gives it time. No tempo or intervals."
    );
  });

  it("with no pace known, the long run by time is weighed too and said in time (C1)", () => {
    const s = at("marathon", 5, { runningBaseline: starting(200, 90) });
    expect(s.statusDescription).toMatch(
      /^By race day the plan’s long run gets to 1 h( \d+ min)?, and a marathon is 42\.2 km\./
    );
  });

  it("from a 12 km longest run, gives both distances first", () => {
    const s = at("marathon", 4, {
      runningBaseline: starting(170, 83),
      easyPaceSPerKm: 416,
    });
    expect(s.statusDescription).toBe(
      "Your longest run now is about 12 km. By race day the plan’s long run gets to 6 km, and a marathon is 42.2 km. A later race or a shorter one gives it time. No tempo or intervals."
    );
  });

  it("from a 24 km longest run, says what the taper holds", () => {
    const s = at("marathon", 4, {
      runningBaseline: starting(330, 150),
      easyPaceSPerKm: 380,
    });
    expect(s.statusDescription).toBe(
      "The longest run before race week is 16 km. No tempo or intervals."
    );
  });

  it("in miles for a reader in miles", () => {
    const s = at("marathon", 4, { distanceUnit: "mi" });
    expect(s.statusDescription).toMatch(/a marathon is 26\.2 mi\./);
  });

  it("leaves a race they already run past alone, however close", () => {
    const s = at("10k", 2, {
      runningBaseline: starting(170, 83),
      easyPaceSPerKm: 416,
    });
    expect(s.statusDescription).toBe(
      "There’s no time for a long run before race day, only easy runs up to the race."
    );
  });

  it("keeps the mostly-easy words under the floor", () => {
    const s = at("marathon", 3, {
      runningBaseline: starting(170, 83),
      easyPaceSPerKm: 416,
    });
    expect(s.status).toBe("below-floor");
    expect(s.statusDescription).toBe(
      "Your longest run now is about 12 km. By race day the plan’s long run gets to 6 km, and a marathon is 42.2 km. A later race or a shorter one gives it time. Tropos can create a mostly-easy plan: easy running only, no quality sessions."
    );
  });

  it("leaves a new runner to their own line", () => {
    const s = at("marathon", 4, {
      newRunnerUntil: newRunnerUntil("new", monday),
    });
    expect(s.statusDescription).not.toMatch(/gives it time/);
  });
});

/* Run26 (2): the ultras and a trail race in setup's preview. A plan sizing
   its long runs in time states the longest in time, and is never weighed
   against the race's distance. */
describe("getRaceGoalPlannerState — ultras and trail (Run26 (2))", () => {
  const ultra = (
    distance: RaceDistance,
    weeksOut: number,
    extra: Partial<RaceGoalPlannerInput> = {}
  ) =>
    getRaceGoalPlannerState({
      ...base,
      distance,
      weeklyRunDays: 4,
      targetDate: localDateString(
        addLocalDays(parseLocalDate(TODAY), weeksOut * 7 + 5)
      ),
      ...extra,
    });

  it.each([
    ["50k", "50K", 16, 4],
    ["50mi", "50-mile race", 18, 5],
    ["100k", "100K", 18, 5],
  ] as const)(
    "a full %s build states its longest run in time",
    (distance, words, idealWeeks, recoveryWeeks) => {
      const s = ultra(distance, 22, { easyPaceSPerKm: 360 });
      expect(s.status).toBe("healthy");
      expect(s.idealWeeks).toBe(idealWeeks);
      expect(s.recoveryWeeks).toBe(recoveryWeeks);
      expect(s.statusDescription).toMatch(
        new RegExp(
          `^Full Base → Build → Taper → Race progression for your ${words}\\. Your longest run will be \\d+ h( \\d+ min)?\\.$`
        )
      );
    }
  );

  it("names the distances in words", () => {
    expect(ultra("50mi", 22).distanceLabel).toBe("50 Miles");
    expect(ultra("100k", 22).distanceLabel).toBe("100K");
  });

  it("says a tight ultra's long run in time, never out of reach", () => {
    const s = ultra("100k", 8);
    expect(s.status).toBe("compressed");
    expect(s.statusDescription).not.toMatch(/ km|a 100K is/);
    expect(s.statusDescription).toMatch(/\d+ h/);
  });

  it("takes the climb: a hilly half is a trail plan, in time", () => {
    const road = ultra("half", 14, { easyPaceSPerKm: 360 });
    const trail = ultra("half", 14, { easyPaceSPerKm: 360, climbM: 600 });
    expect(road.statusDescription).toMatch(/Your longest run will be \d+ km,/);
    expect(trail.statusDescription).toMatch(
      /Your longest run will be \d+ h( \d+ min)?\.$/
    );
  });

  it("asks an ultra for four runs a week, the weekend free", () => {
    expect(raceRunDaysNote("50k", 3)).toBe(
      "An ultra plan works best on four runs a week, with both weekend days free for the long runs. Add a day, or choose a shorter race."
    );
    expect(raceRunDaysNote("100k", 4)).toBeNull();
    // A road race's notes are unchanged.
    expect(raceRunDaysNote("marathon", 3)).toBeNull();
  });

  it("notes marathon durability range when recent weekly volume trails short-distance VDOT", () => {
    const fitness = {
      benchmark: { distanceM: 5000, timeS: 1200 }, // 20:00 5K (~49.8 VDOT)
      vdot: null,
      source: "manual" as const,
    };
    const lowVolume = raceTargetVerdict({
      distance: "marathon",
      targetTimeS: 3 * 3600 + 5 * 60, // a little faster than the 5K's own ~3:12
      runFitness: fitness,
      unit: "km",
      avgWeeklyKm: 22,
    });
    expect(lowVolume?.line).toMatch(
      /· at the 22 km a week you have run lately, \d:\d\d to \d:\d\d is more likely \(/
    );

    const highVolume = raceTargetVerdict({
      distance: "marathon",
      targetTimeS: 3 * 3600 + 12 * 60,
      runFitness: fitness,
      unit: "km",
      avgWeeklyKm: 95,
    });
    expect(highVolume?.line).not.toMatch(/likely/);
  });

  /* 4:00 read "3:59 to 4:24 is more likely", as if it were outside it. */
  it("says a range is more likely only of a goal faster than it", () => {
    const at = (targetTimeS: number, timeS = 52 * 60, avgWeeklyKm = 20) =>
      raceTargetVerdict({
        distance: "marathon",
        targetTimeS,
        runFitness: {
          benchmark: { distanceM: 10_000, timeS },
          vdot: null,
          source: "manual" as const,
        },
        unit: "km",
        avgWeeklyKm,
      })!.line;
    expect(at(3 * 3600 + 10 * 60)).toMatch(
      /, 3:59 to 4:24 is more likely \(a Tropos/
    );
    expect(at(3 * 3600 + 58 * 60)).toMatch(/, 3:59 to 4:24 is more likely \(/);
    for (const minutes of [239, 240, 245])
      expect(at(minutes * 60), String(minutes)).toMatch(
        /, 3:59 to 4:24 is likely, and this is at the fast end of it \(a Tropos/
      );
    // A slower runner on very little has a range wide enough to hold a goal
    // past its middle.
    expect(at(5 * 3600 + 40 * 60, 70 * 60, 5)).toMatch(
      /, 5:\d\d to 5:\d\d is likely, and this is within it \(/
    );
  });

  it("reads the minutes they gave where no running is on record (C3)", () => {
    const verdict = (
      more: Partial<Parameters<typeof raceTargetVerdict>[0]> = {}
    ) =>
      raceTargetVerdict({
        distance: "marathon",
        targetTimeS: 4 * 3600,
        runFitness: {
          benchmark: { distanceM: 10_000, timeS: 52 * 60 },
          vdot: null,
          source: "manual" as const,
        },
        unit: "km",
        statedWeeklyMinutes: 160,
        ...more,
      })!.line;
    expect(verdict()).toMatch(
      /^Goal pace 5:41 \/km · at the 160 minutes a week you told us, 3:59 to 4:2\d is likely, and this is at the fast end of it \(a Tropos estimate, not a promise\)\.$/
    );
    expect(verdict({ targetTimeS: 3 * 3600 + 10 * 60 })).toMatch(
      /at the 160 minutes a week you told us, 3:59 to 4:2\d is more likely \(/
    );
    // The race they typed is named, not running nobody has recorded.
    expect(verdict({ statedWeeklyMinutes: null })).toMatch(
      /· your 10K time points to this \(/
    );
    expect(verdict({ avgWeeklyKm: 95 })).toMatch(/· your recent running /);
    // Runs on record are read before what they said.
    expect(verdict({ avgWeeklyKm: 22 })).toMatch(
      /at the 22 km a week you have run lately/
    );
    // Neither, or a goal the week holds, says nothing.
    expect(verdict({ statedWeeklyMinutes: null })).not.toMatch(/likely/);
    expect(verdict({ targetTimeS: 4.5 * 3600 })).not.toMatch(/likely/);
    expect(verdict({ distance: "half", targetTimeS: 105 * 60 })).not.toMatch(
      /likely/
    );
  });
});

describe("raceTargetVerdict after a break (F3)", () => {
  it("does not call fitness from before a break recent running", () => {
    const input = {
      distance: "half" as const,
      targetTimeS: 6330,
      runFitness: { benchmark: { distanceM: 5000, timeS: 1500 }, vdot: null },
      unit: "km" as const,
    };
    const steady = raceTargetVerdict(input)!;
    const back = raceTargetVerdict({ ...input, afterBreak: true })!;
    expect(steady.line).toContain("your recent running");
    expect(back.line).not.toContain("recent running");
    expect(back.line).toContain("your running before your break");
    expect(back.band).toBe(steady.band);
  });
});

/* B5: the setup and the plan editor both read the line from here, so its
   number is the plan's own. */
describe("getRaceGoalPlannerState — days that can't hold their week", () => {
  const input = (
    weeklyRunDays: number,
    more: Partial<RaceGoalPlannerInput> = {}
  ): RaceGoalPlannerInput => ({
    ...base,
    distance: "marathon",
    targetDate: "2026-09-20",
    weeklyRunDays,
    weekSchedule: Array.from({ length: 7 }, (_, day) => ({
      day,
      type:
        [0, 2, 4, 5, 1, 3, 6].indexOf(day) < weeklyRunDays
          ? ("run" as const)
          : ("rest" as const),
    })),
    easyPaceSPerKm: 295,
    runningBaseline: {
      version: 1,
      experience: "regular",
      weeklyMinutes: 465,
      longestRunMinutes: 125,
      confirmedAt: TODAY,
      source: "self_reported",
    },
    ...more,
  });

  it("says so on four days, and nothing on seven", () => {
    expect(getRaceGoalPlannerState(input(4)).runDaysHold).toMatch(
      /^Four days hold about \d+ min a week\. Add a day to keep more of your 465\.$/
    );
    expect(getRaceGoalPlannerState(input(7)).runDaysHold).toBeNull();
  });

  it("says nothing where they asked for less", () => {
    expect(
      getRaceGoalPlannerState(
        input(4, { tuning: { volume: "lighter", difficulty: "standard" } })
      ).runDaysHold
    ).toBeNull();
    expect(
      getRaceGoalPlannerState(input(4, { recentLayoff: "detrained" }))
        .runDaysHold
    ).toBeNull();
  });
});

/* H3 beside C3 and B8: setup's draft week and Run plan's chart both draw
   `wholeWeeks`, so a sore knee's Saturday has to reach them. */
describe("getRaceGoalPlannerState: the weeks it hands the screens", () => {
  it("run long on Sunday, and on Saturday with a sore knee or lower back", () => {
    const longRunDay = (injuries: string[]) => {
      const [week] = getRaceGoalPlannerState({
        ...base,
        distance: "10k",
        targetDate: "2026-09-20",
        injuries,
      }).wholeWeeks;
      expect(week).toHaveLength(3);
      return week.find((run) => run.dayIndex === 0 || run.dayIndex === 6)
        ?.dayIndex;
    };
    expect(longRunDay([])).toBe(0);
    expect(longRunDay(["knee"])).toBe(6);
    expect(longRunDay(["lower_back"])).toBe(6);
    expect(longRunDay(["shoulder"])).toBe(0);
  });
});
