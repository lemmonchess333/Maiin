import { describe, it, expect } from "vitest";
import {
  blockConsequence,
  blockReleaseLine,
  focusRepSummary,
  blockPrefersShorterSessions,
  blockOfferBlockedByRace,
  represcribeSwapped,
  represcribeWorkouts,
  scaleLoadForReps,
} from "../represcribe";
import { advanceWeek, assignDayRoles, generateProgram } from "../programEngine";
import * as blockModule from "../trainingBlock";
import { FOCUS_ORDER } from "../trainingBlock";
import type {
  ActiveTrainingBlock,
  Experience,
  PrimaryGoal,
  ProgramExercise,
  ProgramState,
  WorkoutDay,
} from "../programTypes";

function ex(over: Partial<ProgramExercise> = {}): ProgramExercise {
  return {
    name: "Bench Press",
    exerciseId: "bench-press",
    movementCategory: "horizontal_push",
    sets: 4,
    reps: 8,
    baseReps: 8,
    baseSets: 4,
    weight: 60,
    progressionType: "double",
    lastSuccessfulWeight: 60,
    lastAttemptedWeight: 60,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
    ...over,
  };
}

const day = (exercises: ProgramExercise[], dayName = "Upper"): WorkoutDay => ({
  dayName,
  dayType: "lift",
  exercises,
  // Trained. These fixtures describe a lifter mid-stall (`plateauCount: 2`),
  // a state only reachable by actually training, and `advanceWeek` only rolls
  // the block — and only runs the adjustment rule — for a week that happened.
  completed: true,
});

describe("scaleLoadForReps", () => {
  // Epley: 1RM = w × (1 + reps/30). Hold the 1RM, solve for w.
  it("steps load down in proportion to the rep increase", () => {
    expect(scaleLoadForReps(100, 5, 8)).toBe(92.5); // ×0.921
    expect(scaleLoadForReps(100, 5, 12)).toBe(82.5); // ×0.833
    expect(scaleLoadForReps(100, 8, 12)).toBe(90); // ×0.905
  });

  // A flat multiplier fitted to one of these is wrong for the others, and
  // the five goal profiles span the whole range — this is why the identity
  // is Epley rather than a constant.
  it("is not a constant multiplier across the range", () => {
    const short = scaleLoadForReps(100, 5, 8) / 100;
    const long = scaleLoadForReps(100, 5, 12) / 100;
    expect(long).toBeLessThan(short - 0.05);
  });

  it("never increases a load — fewer reps holds the current weight", () => {
    expect(scaleLoadForReps(100, 12, 5)).toBe(100);
    expect(scaleLoadForReps(100, 8, 8)).toBe(100);
  });

  it("leaves bodyweight at 0 and survives junk input", () => {
    expect(scaleLoadForReps(0, 5, 12)).toBe(0);
    expect(scaleLoadForReps(NaN, 5, 12)).toBe(0);
    expect(scaleLoadForReps(60, NaN, 12)).toBe(60);
  });

  it("rounds to the 2.5 kg plate step", () => {
    const w = scaleLoadForReps(97.5, 5, 12);
    expect(w % 2.5).toBe(0);
  });
});

describe("represcribeWorkouts — rep targets", () => {
  it("moves each lift to its role's row for the new focus", () => {
    const out = represcribeWorkouts(
      [
        day([
          ex(),
          ex({ isAccessory: true, exerciseId: "romanian-deadlift" }),
          ex({ isAccessory: true, exerciseId: "db-curl" }),
        ]),
      ],
      "strength",
      "beginner"
    );
    // Get stronger (`roleTable.ts`): main lifts a fixed 5, other compounds
    // 6-10, isolations 8-12. One day → "moderate", delta 0.
    expect(out[0].exercises[0].reps).toBe(5);
    expect(out[0].exercises[0].repRangeMax).toBeUndefined();
    expect(out[0].exercises[1].reps).toBe(6);
    expect(out[0].exercises[1].repRangeMax).toBe(10);
    expect(out[0].exercises[2].reps).toBe(8);
    expect(out[0].exercises[2].repRangeMax).toBe(12);
  });

  it("gives Build muscle's calves, side delts and abs 12-20", () => {
    const out = represcribeWorkouts(
      [day([ex({ isAccessory: true, exerciseId: "lateral-raise" })])],
      "hypertrophy",
      "intermediate"
    );
    expect(out[0].exercises[0].reps).toBe(12);
    expect(out[0].exercises[0].repRangeMax).toBe(20);
  });

  it("treats an unflagged slot as a MAIN, not an accessory", () => {
    // The whole transform is a silent no-op on legacy plans if `undefined`
    // falls to the accessory tier — those plans predate `isAccessory` being
    // persisted, so every slot on them is unflagged.
    const out = represcribeWorkouts(
      [day([ex({ isAccessory: undefined })])],
      "strength",
      "beginner"
    );
    expect(out[0].exercises[0].reps).toBe(5); // a main's 5, not a compound's 6
  });

  it("sets progressionType from the row, not the slot's old value", () => {
    const out = represcribeWorkouts(
      [day([ex({ progressionType: "double" }), ex({ isAccessory: true })])],
      "strength", // a fixed 5 steps ("linear"); a range climbs ("double")
      "beginner"
    );
    expect(out[0].exercises[0].progressionType).toBe("linear");
    expect(out[0].exercises[1].progressionType).toBe("double");
  });

  it("moves baseReps with reps", () => {
    // applyProgression resets the climbing target back to baseReps after a
    // load step, so a stale baseReps walks the user back to the retired
    // prescription one session later.
    const out = represcribeWorkouts([day([ex()])], "strength", "beginner");
    expect(out[0].exercises[0].baseReps).toBe(out[0].exercises[0].reps);
  });

  it("clamps to the prescribed ceiling, tighter for bodyweight lifts", () => {
    const out = represcribeWorkouts(
      [
        day([
          ex({ exerciseId: "pull-ups", weight: 0, isAccessory: true }),
          ex({ exerciseId: "hack-squat", isAccessory: true }),
        ]),
      ],
      "fat_loss", // built as Build muscle
      "beginner"
    );
    expect(out[0].exercises[0].reps).toBeLessThanOrEqual(15); // bodyweight
    expect(out[0].exercises[0].repRangeMax ?? 0).toBeLessThanOrEqual(15);
    expect(out[0].exercises[1].repRangeMax ?? 0).toBeLessThanOrEqual(20);
  });

  it("leaves timed holds entirely alone", () => {
    const plank = ex({
      exerciseId: "plank",
      repUnit: "seconds",
      reps: 45,
      weight: 0,
      isAccessory: true,
    });
    const out = represcribeWorkouts([day([plank])], "strength", "beginner");
    expect(out[0].exercises[0]).toEqual(plank);
  });
});

describe("represcribeWorkouts — undulation", () => {
  // The judge-caught failure: a flat per-tier rep write silently deletes
  // weekly undulation for every intermediate and advanced user, because
  // applyDayRoles shifts reps AFTER the goal profile and so is invisible to
  // anything reading GOAL_PROFILES alone.
  it("keeps the heavy/pump shift for an intermediate", () => {
    const four = [
      day([ex()], "D1"),
      day([ex()], "D2"),
      day([ex()], "D3"),
      day([ex()], "D4"),
    ];
    const out = represcribeWorkouts(four, "hypertrophy", "intermediate");
    const reps = out.map((d) => d.exercises[0].reps);
    // Build muscle's mains start at 6 → heavy(-2), heavy(-2), pump(+2), pump(+2)
    expect(reps).toEqual([4, 4, 8, 8]);
  });

  it("gives a beginner the table's flat 8", () => {
    const four = [
      day([ex()], "D1"),
      day([ex()], "D2"),
      day([ex()], "D3"),
      day([ex()], "D4"),
    ];
    const out = represcribeWorkouts(four, "hypertrophy", "beginner");
    expect(out.map((d) => d.exercises[0].reps)).toEqual([8, 8, 8, 8]);
  });

  it("keeps the range width constant across roles", () => {
    const four = [
      day([ex()], "D1"),
      day([ex()], "D2"),
      day([ex()], "D3"),
      day([ex()], "D4"),
    ];
    const out = represcribeWorkouts(four, "hypertrophy", "intermediate");
    for (const d of out) {
      const e = d.exercises[0];
      expect((e.repRangeMax ?? e.reps) - e.reps).toBe(4); // 6..10 span
    }
  });
});

describe("represcribeWorkouts — what it must not touch", () => {
  it("preserves identity, volume and logged history", () => {
    const trained = ex({
      instanceId: "abc",
      sets: 5,
      baseSets: 5,
      lastSuccessfulWeight: 82.5,
      lastAttemptedWeight: 85,
      performanceHistory: [
        { date: "2026-01-01", weight: 80, repsCompleted: 8, repsTarget: 8 },
      ],
      lastPerformance: { sets: 4, reps: 8, weight: 80, completed: true },
    });
    const out = represcribeWorkouts([day([trained])], "strength", "beginner");
    const o = out[0].exercises[0];
    expect(o.exerciseId).toBe("bench-press");
    expect(o.instanceId).toBe("abc");
    expect(o.movementCategory).toBe("horizontal_push");
    expect(o.name).toBe("Bench Press");
    expect(o.sets).toBe(5);
    expect(o.baseSets).toBe(5);
    expect(o.performanceHistory).toEqual(trained.performanceHistory);
    expect(o.lastPerformance).toEqual(trained.lastPerformance);
    expect(o.lastSuccessfulWeight).toBe(82.5);
    expect(o.lastAttemptedWeight).toBe(85);
  });

  it("clears failure counters earned against the retired target", () => {
    const stalled = ex({ consecutiveFailures: 2, plateauCount: 3 });
    const out = represcribeWorkouts([day([stalled])], "strength", "beginner");
    expect(out[0].exercises[0].consecutiveFailures).toBe(0);
    expect(out[0].exercises[0].plateauCount).toBe(0);
  });

  it("drops a lowered lift's way back and its line, both about the retired target", () => {
    const lowered = ex({
      weight: 55,
      lowered: { exerciseId: "bench-press", from: 60, unit: "kg", target: 8 },
    });
    const o = represcribeWorkouts([day([lowered])], "strength", "beginner")[0]
      .exercises[0];
    expect("lowered" in o).toBe(false);
  });

  it("moves the weight a lighter week goes back to as well", () => {
    // The week after a marathon: half weight now, the plan's stashed. With
    // the first moved alone, the next week asked for a weight for 5, at 8.
    const at = (over: Partial<ProgramExercise>) =>
      represcribeWorkouts(
        [day([ex({ reps: 5, baseReps: 5, ...over })])],
        "hypertrophy",
        "beginner"
      )[0].exercises[0];
    const full = at({ weight: 100 }).weight;
    expect(full).toBeLessThan(100);
    expect(at({ weight: 50, preDeloadWeight: 100 }).preDeloadWeight).toBe(full);
    const back = at({
      weight: 90,
      lowered: {
        exerciseId: "bench-press",
        from: 100,
        unit: "kg",
        target: 5,
        rested: "race",
      },
    });
    expect(back.lowered).toMatchObject({ from: full, target: back.reps });
  });

  it("drops a stretched target's record, whose ceiling was the retired range's (Pgm7 A3)", () => {
    const stretched = ex({
      weight: 10,
      reps: 9,
      stretched: {
        exerciseId: "bench-press",
        weight: 10,
        next: 12.5,
        ceiling: 16,
      },
    });
    const o = represcribeWorkouts([day([stretched])], "strength", "beginner")[0]
      .exercises[0];
    expect("stretched" in o).toBe(false);
  });

  it("preserves day structure and does not mutate the input", () => {
    const input = [day([ex()], "Upper"), day([ex()], "Lower")];
    const snapshot = JSON.parse(JSON.stringify(input));
    const out = represcribeWorkouts(input, "strength", "intermediate");
    expect(out.map((d) => d.dayName)).toEqual(["Upper", "Lower"]);
    expect(input).toEqual(snapshot);
  });
});

describe("represcribeWorkouts — invertibility", () => {
  // This is why a block stores one scalar and not a per-slot snapshot.
  it("re-applying with a second focus equals going there directly", () => {
    const start = generateProgram(
      4,
      undefined,
      "hypertrophy",
      undefined
    ).workouts;
    const viaBlock = represcribeWorkouts(
      represcribeWorkouts(start, "strength", "intermediate"),
      "hypertrophy",
      "intermediate"
    );
    const direct = represcribeWorkouts(start, "hypertrophy", "intermediate");
    const shape = (ws: WorkoutDay[]) =>
      ws.flatMap((d) =>
        d.exercises.map((e) => [
          e.exerciseId,
          e.reps,
          e.repRangeMax,
          e.progressionType,
        ])
      );
    expect(shape(viaBlock)).toEqual(shape(direct));
  });

  it("a round trip restores the rep prescription it started from", () => {
    const start = represcribeWorkouts(
      generateProgram(4, undefined, "hypertrophy", undefined).workouts,
      "hypertrophy",
      "intermediate"
    );
    const out = represcribeWorkouts(
      represcribeWorkouts(start, "strength", "intermediate"),
      "hypertrophy",
      "intermediate"
    );
    for (let d = 0; d < start.length; d++) {
      for (let i = 0; i < start[d].exercises.length; i++) {
        expect(out[d].exercises[i].reps).toBe(start[d].exercises[i].reps);
        expect(out[d].exercises[i].repRangeMax).toBe(
          start[d].exercises[i].repRangeMax
        );
      }
    }
  });
});

/* Lift4 (11): the week's order carries over by moving whole days, so the
   session that opens a week changes. The heavier and lighter days belong to
   the sessions (Lift4 (5)), and a block's start and end shift the reps by
   them: read from a day's position, they moved to other sessions, so a
   block started after a carried-over week made a lighter session heavy, and
   its end didn't put back what its start replaced. */
describe("represcribeWorkouts — a session keeps its role as the order carries over", () => {
  const plan = () =>
    generateProgram(
      4,
      undefined,
      "hypertrophy",
      undefined,
      undefined,
      "intermediate"
    ).workouts;
  /** The week opened with its second session: the first moved to the end. */
  const carriedOver = (ws: WorkoutDay[]) => [...ws.slice(1), ws[0]];
  const reps = (ws: WorkoutDay[]) =>
    Object.fromEntries(
      ws.map((d) => [
        d.dayName,
        d.exercises.map((e) => [e.reps, e.repRangeMax]),
      ])
    );

  it("has a name for each session", () => {
    const names = plan().map((d) => d.dayName);
    expect(new Set(names).size).toBe(names.length);
  });

  it("gives each session the same prescription wherever it sits in the week", () => {
    const inOrder = represcribeWorkouts(plan(), "strength", "intermediate");
    const rotated = represcribeWorkouts(
      carriedOver(plan()),
      "strength",
      "intermediate"
    );
    expect(reps(rotated)).toEqual(reps(inOrder));
  });

  it("ends a block on the prescription it started from, across a carried-over week", () => {
    const before = plan();
    const started = represcribeWorkouts(before, "strength", "intermediate");
    const ended = represcribeWorkouts(
      carriedOver(started),
      "hypertrophy",
      "intermediate"
    );
    expect(reps(ended)).toEqual(reps(before));
  });

  it("keeps the role it read on a plan built before roles were kept", () => {
    const older = plan().map(({ dayRole: _role, ...day }) => day);
    const started = represcribeWorkouts(older, "strength", "intermediate");
    expect(started.map((d) => d.dayRole)).toEqual(assignDayRoles(4));
    // From here the roles travel with the sessions.
    const ended = represcribeWorkouts(
      carriedOver(started),
      "hypertrophy",
      "intermediate"
    );
    expect(reps(ended)).toEqual(
      reps(represcribeWorkouts(older, "hypertrophy", "intermediate"))
    );
  });
});

describe("an easing block holds nothing (Eng1 call 8)", () => {
  it("has no progression hold to call", () => {
    /* `isProgressionHeld` and `EASING_HOLD_WEEKS` held every weight in an
       "Easing back in" block's first two weeks; coming back has one way
       in now, Welcome back's Ease back in (Lift4 (11)). */
    expect("isProgressionHeld" in blockModule).toBe(false);
    expect("EASING_HOLD_WEEKS" in blockModule).toBe(false);
  });
});

describe("advanceWeek — a block's first weeks", () => {
  // A block that changes the focus moves every rep target at once, so its
  // first weeks can read as a programme-wide stall. Nothing at the rollover
  // responds to one (Lift4 (13)): every lift keeps its identity, history and
  // sets, with a block or without, and the misses stay recorded for the
  // lowering rule.
  const stalledState = (trainingBlock?: ActiveTrainingBlock): ProgramState => ({
    goal: "recomp",
    currentPhase: "progression",
    weekNumber: 1,
    splitType: "upper_lower",
    workouts: [
      day([
        ex({ plateauCount: 2, exerciseId: "bench-press" }),
        ex({ plateauCount: 2, exerciseId: "barbell-row" }),
        ex({ plateauCount: 2, exerciseId: "squat" }),
        ex({
          plateauCount: 2,
          exerciseId: "dumbbell-curl",
          name: "Dumbbell Curl",
          movementCategory: "arms_biceps",
          isAccessory: true,
          sets: 4,
          baseSets: 4,
        }),
      ]),
    ],
    updatedAt: 0,
    primaryGoal: "strength",
    ...(trainingBlock ? { trainingBlock } : {}),
  });

  const activeBlock: ActiveTrainingBlock = {
    id: "x",
    owned: true,
    focus: "strength",
    pace: "full",
    durationWeeks: 8,
    startDate: "2026-08-01",
    goalBefore: "hypertrophy",
    weeklyLiftTarget: 1,
    anchorExerciseIds: [],
    why: "",
    createdAt: 1,
    schemaVersion: 1,
  };

  it("keeps every lift, its history and its sets, with a block or without", () => {
    for (const block of [activeBlock, undefined]) {
      const before = stalledState(block);
      before.workouts[0].exercises[0].performanceHistory = [
        { date: "2026-07-01", weight: 60, repsCompleted: 8, repsTarget: 8 },
      ];
      const after = advanceWeek(before, "intermediate");
      const exs = after.workouts[0].exercises;
      expect(exs.map((e) => e.exerciseId)).toEqual([
        "bench-press",
        "barbell-row",
        "squat",
        "dumbbell-curl",
      ]);
      expect(exs.map((e) => e.sets)).toEqual(
        before.workouts[0].exercises.map((e) => e.sets)
      );
      expect(exs[0].performanceHistory).toHaveLength(1);
      expect(exs[0].instanceId).toBe(
        before.workouts[0].exercises[0].instanceId
      );
    }
  });

  it("leaves plateauCount accumulating truthfully", () => {
    const after = advanceWeek(stalledState(activeBlock), "intermediate");
    expect(
      after.workouts[0].exercises.every((e) => (e.plateauCount ?? 0) > 0)
    ).toBe(true);
  });
});

describe("blockConsequence — the copy that carries GsPb1", () => {
  const label = (
    g: "hypertrophy" | "strength" | "fat_loss" | "general" | "running"
  ) =>
    ({
      hypertrophy: "Build muscle",
      strength: "Get stronger",
      fat_loss: "Lose fat",
      general: "General fitness",
      running: "Support my running",
    })[g];

  it("names the exact new target when the focus changes", () => {
    const s = blockConsequence({
      focus: "strength",
      currentFocus: "hypertrophy",
      pace: "full",
      durationWeeks: 8,
      focusLabel: label,
      experience: "intermediate",
    });
    expect(s).toContain("move to sets of 5 for 8 weeks");
    expect(s).toContain("Same exercises, same days");
    // …and the range, at the level's column of the table
    const back = (experience: Experience) =>
      blockConsequence({
        focus: "hypertrophy",
        currentFocus: "strength",
        pace: "full",
        durationWeeks: 8,
        focusLabel: label,
        experience,
      });
    expect(back("intermediate")).toContain("sets of 6–10");
    expect(back("beginner")).toContain("sets of 8 ");
  });

  // Get stronger and Support my running share every row of the table, so a
  // block between them re-aims nothing; the copy must not claim it does.
  it("says the main lifts stay when the two focuses share every target", () => {
    const s = blockConsequence({
      focus: "running",
      currentFocus: "strength",
      pace: "full",
      durationWeeks: 8,
      focusLabel: label,
      experience: "intermediate",
    });
    expect(s).toContain("stay at sets of 5");
    expect(s).toMatch(/same weights\.$/i);
    expect(s).not.toMatch(/aiming for changes|come down/i);
  });

  // "Showing up is the whole goal" is only honest if it is literally true,
  // so a same-focus block must not claim a change it does not make.
  it("says nothing changes when the focus is unchanged", () => {
    const s = blockConsequence({
      focus: "hypertrophy",
      currentFocus: "hypertrophy",
      pace: "full",
      durationWeeks: 8,
      focusLabel: label,
      experience: "intermediate",
    });
    expect(s).toMatch(/Nothing about your sessions changes/i);
    expect(s).not.toMatch(/sets of/);
  });

  it("promises no weight hold for any pace (Eng1 call 8)", () => {
    const of = (pace: "full" | "lighter" | "easing") =>
      blockConsequence({
        focus: "hypertrophy",
        currentFocus: "hypertrophy",
        pace,
        durationWeeks: 4,
        focusLabel: label,
        experience: "intermediate",
      });
    for (const pace of ["full", "lighter", "easing"] as const) {
      expect(of(pace), pace).not.toMatch(/hold/i);
    }
    // Easing back in says what Lighter says: the short session first.
    expect(of("easing")).toBe(of("lighter"));
    expect(of("lighter")).toMatch(/short session/i);
  });

  it("combines a focus change with an easing pace, as with lighter", () => {
    const of = (pace: "lighter" | "easing") =>
      blockConsequence({
        focus: "strength",
        currentFocus: "hypertrophy",
        pace,
        durationWeeks: 12,
        focusLabel: label,
        experience: "intermediate",
      });
    const s = of("easing");
    expect(s).toContain("sets of 5");
    expect(s).toMatch(/short session/i);
    expect(s).not.toMatch(/hold/i);
    expect(s).toBe(of("lighter"));
  });
});

describe("blockOfferBlockedByRace", () => {
  it("refuses inside the taper + race-week window", () => {
    // marathon floor = 4 weeks (3 taper + race week)
    expect(
      blockOfferBlockedByRace({
        runMode: "race_prep",
        raceDistance: "marathon",
        raceTargetDate: "2026-08-15",
        today: "2026-08-01",
      })
    ).toBe(true);
  });

  it("allows a block well before the taper", () => {
    expect(
      blockOfferBlockedByRace({
        runMode: "race_prep",
        raceDistance: "marathon",
        raceTargetDate: "2026-11-01",
        today: "2026-08-01",
      })
    ).toBe(false);
  });

  // Post-race recovery is the OPPOSITE case: running volume is down and
  // the athlete has room for a lifting focus.
  it("allows a block after the race has passed", () => {
    expect(
      blockOfferBlockedByRace({
        runMode: "race_prep",
        raceDistance: "marathon",
        raceTargetDate: "2026-07-20",
        today: "2026-08-01",
      })
    ).toBe(false);
  });

  it("never blocks a freeform runner", () => {
    expect(
      blockOfferBlockedByRace({
        runMode: "freeform",
        raceDistance: "marathon",
        raceTargetDate: "2026-08-02",
        today: "2026-08-01",
      })
    ).toBe(false);
    expect(blockOfferBlockedByRace({ today: "2026-08-01" })).toBe(false);
  });
});

describe("blockPrefersShorterSessions", () => {
  // This shipped missing, and the copy shipped anyway: PACE_OPTIONS and
  // blockConsequence both promised shorter sessions while nothing read
  // `pace` at all. A promise with no mechanism is worse than no promise.
  const b = (pace: "full" | "lighter" | "easing") =>
    ({ pace }) as Pick<ActiveTrainingBlock, "pace">;

  it("is true for both non-full paces and false otherwise", () => {
    expect(blockPrefersShorterSessions(b("lighter"))).toBe(true);
    expect(blockPrefersShorterSessions(b("easing"))).toBe(true);
    expect(blockPrefersShorterSessions(b("full"))).toBe(false);
    expect(blockPrefersShorterSessions(undefined)).toBe(false);
  });
});

describe("blockConsequence — copy matches the mechanism", () => {
  const label = () => "Build muscle";

  // The specific defect: the copy said "trimmed to about 30 minutes",
  // which claimed the session WAS shortened. What actually happens is the
  // short option is offered first and the full one stays one tap away.
  // The sentence has to describe a promotion, not a trim.
  it("describes a promotion, never a forced trim", () => {
    for (const pace of ["lighter", "easing"] as const) {
      const s = blockConsequence({
        focus: "hypertrophy",
        currentFocus: "hypertrophy",
        pace,
        durationWeeks: 8,
        focusLabel: label,
        experience: "intermediate",
      });
      expect(s).toMatch(/short session/i);
      expect(s).not.toMatch(/trimmed to/i);
      expect(s).not.toMatch(/30 minutes/);
    }
  });

  it("still promises nothing at all for a full same-focus block", () => {
    const s = blockConsequence({
      focus: "hypertrophy",
      currentFocus: "hypertrophy",
      pace: "full",
      durationWeeks: 8,
      focusLabel: label,
      experience: "intermediate",
    });
    expect(s).toMatch(/Nothing about your sessions changes/i);
    expect(s).not.toMatch(/short session/i);
  });
});

/** Every ordered pair of different focuses. */
const ORDERED_PAIRS = FOCUS_ORDER.flatMap((from) =>
  FOCUS_ORDER.filter((to) => to !== from).map(
    (to) => [from, to] as [PrimaryGoal, PrimaryGoal]
  )
);
const LEVELS: Experience[] = ["beginner", "intermediate", "advanced"];

/** A day holding one lift from each row of the table. */
const rowDay = () => [
  day([
    ex(),
    ex({ exerciseId: "romanian-deadlift", isAccessory: true }),
    ex({ exerciseId: "db-curl", isAccessory: true }),
    ex({ exerciseId: "lateral-raise", isAccessory: true }),
  ]),
];

/**
 * Whether re-prescribing a week from one focus to another brings any weight
 * down: the mechanism the copy's "come down a little" has to agree with.
 * Read off the transform itself rather than off the table.
 */
function weightsDrop(
  from: PrimaryGoal,
  to: PrimaryGoal,
  experience: Experience
): boolean {
  const at = represcribeWorkouts(rowDay(), from, experience);
  const moved = represcribeWorkouts(at, to, experience);
  return moved[0].exercises.some(
    (e, i) => e.weight < at[0].exercises[i].weight
  );
}

/** Whether two focuses prescribe every lift alike (Get stronger and
 *  Support my running do; so do Build muscle and Lose fat). */
function sameTargets(
  a: PrimaryGoal,
  b: PrimaryGoal,
  experience: Experience
): boolean {
  const x = represcribeWorkouts(rowDay(), a, experience)[0].exercises;
  const y = represcribeWorkouts(rowDay(), b, experience)[0].exercises;
  return x.every(
    (e, i) => e.reps === y[i].reps && e.repRangeMax === y[i].repRangeMax
  );
}

describe("blockConsequence — the load claim tracks the transform", () => {
  const label = () => "x";
  const say = (
    focus: PrimaryGoal,
    currentFocus: PrimaryGoal,
    experience: Experience
  ) =>
    blockConsequence({
      focus,
      currentFocus,
      pace: "full",
      durationWeeks: 8,
      focusLabel: label,
      experience,
    });

  // The copy said "the weights come down a little" for EVERY focus change.
  // scaleLoadForReps only reduces a load when a rep target goes UP, so it
  // was false for most of the ordered pairs — including the pair the picker
  // puts first.
  //
  // The pairs are DERIVED, not listed. The listed version rotted: this block
  // used to cite "hypertrophy 8 → fat_loss 12" as a pair that rises, and
  // fat_loss later moved to 8-12 — the same mains as general — when the
  // deficit row was rewritten around Fleck & Kraemer's
  // maintain-intensity-cut-volume finding. The pair stopped rising, and the
  // anchor went on asserting copy the model no longer produces.
  const cases = LEVELS.flatMap((level) =>
    ORDERED_PAIRS.map(([from, to]) => ({
      from,
      to,
      level,
      drops: weightsDrop(from, to, level),
    }))
  );

  // Without this the agreement test below is vacuous in one direction: a
  // table where NO pair raises a target (or where every pair does) is
  // satisfied by copy that never varies at all.
  it("has focus pairs on both sides of the claim", () => {
    expect(cases.some((c) => c.drops)).toBe(true);
    expect(cases.some((c) => !c.drops)).toBe(true);
  });

  it("agrees with the transform on every ordered focus pair and level", () => {
    for (const { from, to, level, drops } of cases) {
      const said = say(to, from, level);
      const at = `${from} -> ${to} (${level})`;
      expect(/come down a little/i.test(said), at).toBe(drops);
      expect(/same weights|stay where they are/i.test(said), at).toBe(!drops);
    }
  });
});

describe("blockConsequence — L2, the lead and tail must not contradict", () => {
  const label = () => "x";
  it("drops 'same exercises, same days' once a trim is being promoted", () => {
    for (const pace of ["lighter", "easing"] as const) {
      const s = blockConsequence({
        focus: "strength",
        currentFocus: "hypertrophy",
        pace,
        durationWeeks: 8,
        focusLabel: label,
        experience: "intermediate",
      });
      // The lead promotes the short session, which drops accessories and
      // cuts sets — so the tail cannot also claim the day is unchanged.
      expect(s).toMatch(/short session/i);
      expect(s).not.toMatch(/same exercises, same days/i);
    }
  });

  it("keeps it at pace full, where the day really is unchanged", () => {
    const s = blockConsequence({
      focus: "strength",
      currentFocus: "hypertrophy",
      pace: "full",
      durationWeeks: 8,
      focusLabel: label,
      experience: "intermediate",
    });
    expect(s).toMatch(/same exercises, same days/i);
  });
});

describe("blockReleaseLine — ending a block says what happens (Lift4)", () => {
  const label = (g: PrimaryGoal) =>
    ({
      hypertrophy: "Build muscle",
      strength: "Get stronger",
      fat_loss: "Lose fat",
      general: "General fitness",
      running: "Support my running",
    })[g];
  const line = (
    focus: PrimaryGoal,
    goalBefore: PrimaryGoal,
    over: Partial<Pick<ActiveTrainingBlock, "pace" | "owned">> = {}
  ) =>
    blockReleaseLine({
      block: { focus, goalBefore, pace: "full", owned: true, ...over },
      focusLabel: label,
      experience: "intermediate",
    });
  const orderedPairs = FOCUS_ORDER.flatMap((focus) =>
    FOCUS_ORDER.filter((before) => before !== focus).map(
      (before) => [focus, before] as [PrimaryGoal, PrimaryGoal]
    )
  );

  it("names the rep range it goes back to, and whose it is", () => {
    expect(line("strength", "hypertrophy")).toContain(
      `sets of ${focusRepSummary("hypertrophy", "intermediate")} (Build muscle)`
    );
    expect(focusRepSummary("hypertrophy", "intermediate")).toBe("6–10");
  });

  // It said the lifts went back to how they were prescribed before the
  // block. The release keeps the weights lifted now; nothing winds back.
  it("never says the week goes back to how it was", () => {
    for (const [focus, before] of orderedPairs)
      expect(line(focus, before), `${focus} -> ${before}`).not.toMatch(
        /before the block|how it was|how they were/i
      );
  });

  it("agrees with what the release does to the weight, on every pair", () => {
    for (const [focus, before] of orderedPairs) {
      const said = line(focus, before);
      // Nothing to hand back between focuses that share every target.
      if (sameTargets(focus, before, "intermediate")) {
        expect(said, `${focus} -> ${before}`).toBe(
          "Your sessions stay as they are."
        );
        continue;
      }
      const moved = weightsDrop(focus, before, "intermediate");
      expect(/come down a little/i.test(said), `${focus} -> ${before}`).toBe(
        moved
      );
      expect(/weights you lift now/i.test(said), `${focus} -> ${before}`).toBe(
        !moved
      );
    }
  });

  it("says the sessions stay when the block hands back its own focus", () => {
    expect(line("strength", "strength")).toBe(
      "Your sessions stay as they are."
    );
    // …or one whose every target is the same
    expect(line("running", "strength")).toBe("Your sessions stay as they are.");
  });

  it("says the sessions stay for a block that never owned them", () => {
    expect(line("strength", "hypertrophy", { owned: false })).toBe(
      "Your sessions stay as they are."
    );
  });

  it("tells a lighter or easing block the full session comes first again", () => {
    for (const pace of ["lighter", "easing"] as const) {
      expect(line("strength", "hypertrophy", { pace })).toMatch(
        /full session first again/
      );
      expect(line("strength", "strength", { pace })).toMatch(
        /full session first again/
      );
    }
    expect(line("strength", "hypertrophy")).not.toMatch(/full session/);
  });
});

describe("represcribeSwapped — a swapped-in lift takes its own role's numbers (Lift4 (5))", () => {
  const legExtension = ex({
    name: "Leg Extension",
    exerciseId: "leg-extension",
    movementCategory: "knee_dominant",
    isAccessory: true,
    sets: 2,
    baseSets: 2,
    reps: 10,
    baseReps: 10,
    repRangeMax: 15,
    weight: 40,
  });
  const bench = ex({ reps: 9, repRangeMax: 11 });

  it("gives the new lift its role's reps, range and progression, at no more sets than its slot had", () => {
    // The knee swap put a split squat (another compound) where a leg
    // extension (an isolation) was: 8–12, not the isolation's 10–15.
    const before = [day([bench, legExtension])];
    const after = [
      day([
        bench,
        {
          ...legExtension,
          exerciseId: "bulgarian-split",
          name: "Bulgarian Split Squat",
        },
      ]),
    ];
    const [out] = represcribeSwapped(
      before,
      after,
      "hypertrophy",
      "intermediate"
    );
    expect(out.exercises[1]).toMatchObject({
      exerciseId: "bulgarian-split",
      sets: 2,
      baseSets: 2,
      reps: 8,
      baseReps: 8,
      repRangeMax: 12,
      progressionType: "double",
    });
    // Fewer reps than the slot had: the load holds (a represcribe never
    // raises one; progression does).
    expect(out.exercises[1].weight).toBe(40);
  });

  it("moves the load down to a swapped-in lift's higher reps", () => {
    const split = {
      ...legExtension,
      exerciseId: "bulgarian-split",
      name: "Bulgarian Split Squat",
      reps: 8,
      baseReps: 8,
      repRangeMax: 12,
    };
    const [out] = represcribeSwapped(
      [day([bench, split])],
      [
        day([
          bench,
          { ...split, exerciseId: "leg-extension", name: "Leg Extension" },
        ]),
      ],
      "hypertrophy",
      "intermediate"
    );
    expect(out.exercises[1]).toMatchObject({ reps: 10, repRangeMax: 15 });
    expect(out.exercises[1].weight).toBeLessThan(40);
  });

  it("leaves every slot the swap didn't touch as it was", () => {
    const week = [day([bench, legExtension])];
    expect(
      represcribeSwapped(week, week, "hypertrophy", "intermediate")
    ).toEqual(week);
  });

  /* Audit M28 (1 December 2026): an injury swap's lift is held at 8 to 12
     (`injurySwapReps`), and its load was the one its role's 5 reps were
     given, so on a low-rep focus it was prescribed about 8% heavy. */
  describe("an injury swap held at 8 to 12", () => {
    const deadlift = ex({
      name: "Deadlift",
      exerciseId: "deadlift",
      movementCategory: "hip_dominant",
      sets: 3,
      baseSets: 3,
      reps: 5,
      baseReps: 5,
      repRangeMax: undefined,
      progressionType: "linear",
      weight: 66,
    });
    const swapIn = (weight: number) => [
      day([
        {
          ...deadlift,
          name: "Hip Thrust",
          exerciseId: "hip-thrust",
          swappedFrom: { exerciseId: "deadlift" },
          weight,
        },
      ]),
    ];
    const held = (weight: number, smallPlates?: boolean) =>
      represcribeSwapped(
        [day([deadlift])],
        swapIn(weight),
        "strength",
        "intermediate",
        "kg",
        ["lower_back"],
        smallPlates
      )[0].exercises[0];

    it("gets a weight for its 8 reps, on the kit", () => {
      const out = held(100);
      expect(out).toMatchObject({ reps: 8, repRangeMax: 12 });
      expect(out.weight).toBe(
        scaleLoadForReps(100, 5, 8, "kg", { exerciseId: "hip-thrust" })
      );
      expect(out.weight).toBeLessThan(100);
    });

    it("moves the weight behind a lighter week too", () => {
      const lighter = represcribeSwapped(
        [day([deadlift])],
        swapIn(50).map((d) => ({
          ...d,
          exercises: d.exercises.map((e) => ({ ...e, preDeloadWeight: 100 })),
        })),
        "strength",
        "intermediate",
        "kg",
        ["lower_back"]
      )[0].exercises[0];
      expect(lighter.preDeloadWeight).toBe(held(100).weight);
    });

    it("steps on small plates where the plan has them", () => {
      // 66 kg for 5 is 60.8 kg for 8: 60 on 2.5 kg steps, 61.25 on 1.25.
      expect(held(66).weight).toBe(60);
      expect(held(66, true).weight).toBe(61.25);
    });
  });
});
