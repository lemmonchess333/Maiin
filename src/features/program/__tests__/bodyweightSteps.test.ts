/**
 * The easier and harder steps of a push-up and a pull-up (H5): when a
 * session leaves an offer, which step it comes to for a person, what the
 * step starts at, and the plan someone who can do under five pull-ups gets.
 */
import { describe, expect, it } from "vitest";
import { getExerciseById } from "@/lib/exercises";
import {
  afterStepOffer,
  weekStepOffers,
  offeredStep,
  PULL_UP_STEPS,
  PUSH_UP_STEPS,
  stepFor,
  stepOfferOf,
  UNASSISTED_PULL_IDS,
} from "../bodyweightSteps";
import { isCalfRaise } from "../calfRaise";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { applySessionSets } from "../programEngine";
import { asksPullUps, type PullUps } from "../programLabels";
import type {
  ProgramExercise,
  ProgramState,
  WorkoutDay,
} from "../programTypes";
import { applySessionProgression } from "../sessionCompletion";
import {
  adaptWorkoutDayForGymProfile,
  type GymProfile,
} from "@/lib/gymProfiles";
import { readSessionSets } from "../sessionSets";
import { keptSwap, swappedForToday } from "../sessionSwap";

const lift = (over: Partial<ProgramExercise>): ProgramExercise =>
  ({
    name: "Push-Ups",
    exerciseId: "push-ups",
    instanceId: "slot-1",
    sets: 3,
    reps: 8,
    baseReps: 8,
    repRangeMax: 12,
    weight: 0,
    progressionType: "double",
    movementCategory: "horizontal_push",
    ...over,
  }) as ProgramExercise;

const done = (
  ex: ProgramExercise,
  reps: number[],
  noLoad = true,
  rpe?: number
) =>
  applySessionSets(
    ex,
    readSessionSets(
      reps.map((r) => ({
        completed: true,
        type: "working",
        weight: 0,
        reps: r,
        ...(rpe !== undefined ? { rpe } : {}),
      })),
      ex.sets
    )!,
    false,
    1,
    "2026-12-24",
    "kg",
    noLoad
  );

describe("when a session leaves an offer", () => {
  it("offers the step below after a miss at about three reps a set", () => {
    expect(stepOfferOf(done(lift({}), [3, 3, 3]))).toEqual({
      exerciseId: "push-ups",
      way: "easier",
    });
    expect(done(lift({}), [5, 5, 5]).stepOffer).toBeUndefined();
  });

  it("offers it after any set of none", () => {
    expect(done(lift({}), [0, 0, 0]).stepOffer?.way).toBe("easier");
    expect(done(lift({}), [12, 12, 0]).stepOffer?.way).toBe("easier");
  });

  it("counts none as a miss, and never lowers the asked reps below one", () => {
    const pull = lift({
      exerciseId: "pull-ups",
      reps: 5,
      baseReps: 5,
      repRangeMax: 8,
    });
    const after = done(pull, [0, 0, 0]);
    expect(after.consecutiveFailures).toBe(1);
    expect(after.reps).toBeGreaterThanOrEqual(1);
  });

  it("offers the next step at the top of an easier one, and asks no more", () => {
    const knees = lift({ exerciseId: "knee-push-up", reps: 12 });
    const after = done(knees, [12, 12, 12]);
    expect(after.stepOffer?.way).toBe("harder");
    expect(after.reps).toBe(12);
    // With kit at home it is the step, not a plate.
    expect(done(knees, [12, 12, 12], false).notes).toBeUndefined();
    expect(done(knees, [12, 12, 11]).stepOffer).toBeUndefined();
    // All out, it can wait a week.
    expect(done(knees, [12, 12, 12], true, 10).stepOffer).toBeUndefined();
  });

  it("offers a harder push-up at 30 with nothing to load, not at 12", () => {
    expect(done(lift({ reps: 12 }), [12, 12, 12]).stepOffer).toBeUndefined();
    expect(done(lift({ reps: 30 }), [30, 30, 30]).stepOffer?.way).toBe(
      "harder"
    );
  });

  it("says nothing on a lift with no steps, or one with load added", () => {
    expect(
      done(lift({ exerciseId: "dips" }), [0, 0, 0]).stepOffer
    ).toBeUndefined();
    const weighted = lift({ exerciseId: "pull-ups", weight: 10, reps: 5 });
    const read = readSessionSets(
      [1, 1, 1].map((reps) => ({
        completed: true,
        type: "working",
        weight: 10,
        reps,
      })),
      3
    )!;
    expect(applySessionSets(weighted, read, false).stepOffer).toBeUndefined();
  });

  it("goes once the next session is done", () => {
    const offered = done(lift({}), [2, 2, 2]);
    expect(afterStepOffer(offered).stepOffer).toBeUndefined();
  });
});

describe("an offer of the next step that isn't taken", () => {
  /** A plan of one day, through `sessions` sessions of every rep asked. */
  const season = (
    day: ProgramExercise[],
    sessions: number,
    did = (reps: number, _session: number) => reps
  ) => {
    let state = {
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 1,
      splitType: "full_body",
      updatedAt: 0,
      workouts: [
        {
          dayName: "A",
          dayType: "full_body",
          completed: false,
          exercises: day,
        },
      ],
    } as unknown as ProgramState;
    for (let i = 0; i < sessions; i++) {
      const { exercises } = state.workouts[0];
      state = applySessionProgression(state, 0, {
        completionId: `c-${String(i)}`,
        date: `2027-01-${String(4 + i).padStart(2, "0")}`,
        prescription: {
          exercises,
          progressionBaseline: exercises,
          bodyweightOnly: true,
        },
        setLogs: exercises.map((ex) =>
          Array.from({ length: ex.sets }, () => ({
            completed: true,
            type: "working" as const,
            weight: 0,
            reps: did(ex.reps, i),
          }))
        ),
      });
    }
    return state.workouts[0].exercises;
  };
  const every = [
    ...PUSH_UP_STEPS.slice(0, 3),
    "band-assisted-pull-up",
    "pull-up-negative",
  ];

  it("shows it once at the top of the range, then climbs a rep a session", () => {
    const knees = lift({ exerciseId: "knee-push-up", reps: 12 });
    expect(season([knees], 1)[0]).toMatchObject({ reps: 12 });
    expect(season([knees], 1)[0].stepOffer?.way).toBe("harder");
    expect(season([knees], 2)[0].reps).toBe(13);
    expect(season([knees], 6)[0].reps).toBe(17);
    expect(season([knees], 25)[0].reps).toBe(30);
  });

  it("goes on from where it was after a session short of a rep", () => {
    const knees = lift({ exerciseId: "knee-push-up", reps: 12 });
    // 12, 13, 14, then 14 of 15 and all 15.
    const short = (reps: number, session: number) =>
      session === 4 ? reps - 1 : reps;
    expect(season([knees], 5, short)[0].reps).toBe(15);
    expect(season([knees], 6, short)[0].reps).toBe(16);
  });

  it("never leaves a floor beginner stuck with no line to say why", () => {
    // Her day holds the full push-up already, and a diamond one isn't a
    // beginner's, so there is no step to offer.
    const limits = { equipment: "no_equipment", experience: "beginner" };
    const day = [
      lift({ exerciseId: "knee-push-up", reps: 12 }),
      lift({ instanceId: "slot-2", reps: 6 }),
    ];
    const [knees] = season(day, 1);
    expect(
      offeredStep(knees, limits, [], ["knee-push-up", "push-ups"])
    ).toBeNull();
    expect(season(day, 5)[0].reps).toBe(16);
  });

  it.each(every)("offers a step from %s, or keeps climbing", (exerciseId) => {
    for (const equipment of ["no_equipment", "minimal", "home_gym", "full_gym"])
      for (const experience of ["beginner", "intermediate"])
        for (const pullUpBar of [true, false])
          for (const onDay of [[exerciseId], [exerciseId, "push-ups"]]) {
            const at = lift({ exerciseId, reps: 12 });
            const [first] = season([at], 1);
            const [later] = season([at], 3);
            expect(first.stepOffer?.way).toBe("harder");
            const shown = offeredStep(
              first,
              { equipment, experience, pullUpBar },
              [],
              onDay
            );
            expect(shown !== null || later.reps > first.reps).toBe(true);
            expect(later.reps).toBe(14);
          }
  });
});

describe("the step a person is offered", () => {
  const offer = (exerciseId: string, way: "easier" | "harder") => ({
    exerciseId,
    stepOffer: { exerciseId, way },
  });

  it("names every step in the catalogue", () => {
    for (const id of [...PUSH_UP_STEPS, ...PULL_UP_STEPS])
      expect(getExerciseById(id)?.equipment, id).toBe("Bodyweight");
  });

  it("goes down the push-ups one at a time, past the bench where there is none", () => {
    const down = (id: string, equipment: string) =>
      stepFor(id, "easier", { equipment });
    expect(down("push-ups", "no_equipment")).toBe("knee-push-up");
    expect(down("knee-push-up", "home_gym")).toBe("incline-push-up");
    expect(down("knee-push-up", "no_equipment")).toBe("wall-push-up");
    expect(down("wall-push-up", "no_equipment")).toBeNull();
  });

  it("goes down a pull-up only with a bar, and a chin-up by the same steps", () => {
    expect(stepFor("chin-ups", "easier", { equipment: "full_gym" })).toBe(
      "pull-up-negative"
    );
    expect(
      stepFor("pull-ups", "easier", {
        equipment: "no_equipment",
        pullUpBar: false,
      })
    ).toBeNull();
    expect(stepFor("pull-up-negative", "easier", {})).toBe(
      "band-assisted-pull-up"
    );
  });

  it("never offers a sore wrist or elbow the step it rules out", () => {
    expect(
      offeredStep(offer("push-ups", "easier"), { injuries: ["wrist"] })
    ).toBeNull();
    expect(
      offeredStep(offer("pull-up-negative", "harder"), { injuries: ["elbow"] })
    ).toBeNull();
  });

  it("offers diamond push-ups past beginner level only", () => {
    const up = (experience: string) =>
      offeredStep(offer("push-ups", "harder"), { experience })?.name ?? null;
    expect(up("beginner")).toBeNull();
    expect(up("intermediate")).toBe("Diamond Push-Ups");
  });

  it("says the item's own words for hands on a bench", () => {
    expect(
      offeredStep(offer("knee-push-up", "easier"), { equipment: "full_gym" })
        ?.line
    ).toBe("Try these with your hands on a bench. Same push, less weight.");
  });

  it("is left behind by a swap to another lift", () => {
    expect(
      offeredStep(
        {
          exerciseId: "db-row",
          stepOffer: { exerciseId: "push-ups", way: "easier" },
        },
        {}
      )
    ).toBeNull();
  });
});

describe("what a step starts at", () => {
  it("starts a full push-up at the bottom, not where the knees got to", () => {
    const knees = lift({ exerciseId: "knee-push-up", reps: 12 });
    const today = swappedForToday(knees, "push-ups");
    expect(today).toMatchObject({ reps: 8, baseReps: 8, repRangeMax: 12 });
  });

  it("starts the lowering-only pull-up at its own four to eight", () => {
    const pull = lift({
      exerciseId: "pull-ups",
      movementCategory: "vertical_pull",
    });
    const kept = keptSwap(pull, swappedForToday(pull, "pull-up-negative"));
    expect(kept).toMatchObject({ reps: 4, baseReps: 4, repRangeMax: 8 });
    expect(kept.stepOffer).toBeUndefined();
  });

  it("holds the lowering-only pull-up to three sets in place of any lift", () => {
    for (const over of [
      { exerciseId: "pull-ups" },
      { exerciseId: "lat-pulldown", weight: 50 },
      { exerciseId: "superman-hold", repUnit: "seconds" as const, reps: 30 },
    ]) {
      const slot = lift({
        ...over,
        sets: 4,
        baseSets: 4,
        movementCategory: "vertical_pull",
      });
      const today = swappedForToday(slot, "pull-up-negative");
      const own = {
        sets: 3,
        baseSets: 3,
        reps: 4,
        baseReps: 4,
        repRangeMax: 8,
        progressionType: "double",
      };
      expect(today, over.exerciseId).toMatchObject(own);
      expect(today.repUnit).toBeUndefined();
      expect(keptSwap(slot, today), over.exerciseId).toMatchObject(own);
    }
  });

  it("keeps the way back a step's slot had, and no other swap's", () => {
    const floor = lift({ swappedFrom: { exerciseId: "bench-press" } });
    expect(
      keptSwap(floor, swappedForToday(floor, "knee-push-up")).swappedFrom
    ).toEqual({ exerciseId: "bench-press" });
    expect(
      keptSwap(floor, swappedForToday(floor, "plank")).swappedFrom
    ).toBeUndefined();
    const own = lift({
      exerciseId: "pull-up-negative",
      swappedFrom: { exerciseId: "pull-ups" },
    });
    expect(
      keptSwap(own, swappedForToday(own, "pull-ups")).swappedFrom
    ).toBeUndefined();
  });
});

/* ── The plan under five pull-ups ─────────────────────────────────── */

const RACE = { distance: "10k", targetDate: "2027-05-16" } as const;
const LEVELS = ["beginner", "intermediate", "advanced"] as const;
const KITS: Partial<PlanBuilderInput>[] = [
  { equipment: "full_gym" },
  { equipment: "home_gym", pullUpBar: true },
  { equipment: "home_gym", pullUpBar: true, barbellAtHome: true },
  { equipment: "minimal", pullUpBar: true },
  { equipment: "no_equipment", pullUpBar: true },
];

const input = (over: Partial<PlanBuilderInput>) =>
  ({
    primaryGoal: "general",
    nutritionPhase: "recomp",
    experience: "intermediate",
    bodyweightKg: 65,
    sex: "female",
    liftDays: 4,
    sessionMinutes: 60,
    preferredSplit: "auto",
    runMode: "freeform",
    weeklyRunDays: 0,
    injuries: [],
    equipment: "full_gym",
    currentDate: "2026-12-21",
    ...over,
  }) as PlanBuilderInput;

const idsOf = (workouts: readonly WorkoutDay[]) =>
  workouts.flatMap((day) => day.exercises.map((ex) => ex.exerciseId));

describe("the week's offers", () => {
  it("shows Monday's offer on Friday's push-ups, and on no other lift", () => {
    const week = weekStepOffers([
      {
        exercises: [
          lift({ stepOffer: { exerciseId: "push-ups", way: "easier" } }),
          // Left behind by a swap: made for another lift.
          lift({
            exerciseId: "bench-press",
            stepOffer: { exerciseId: "pull-ups", way: "easier" },
          }),
        ],
      },
      { exercises: [lift({ instanceId: "slot-2" })] },
    ]);
    expect(week).toEqual([{ exerciseId: "push-ups", way: "easier" }]);
    expect(offeredStep(lift({}), {}, week)?.exerciseId).toBe("knee-push-up");
    expect(offeredStep(lift({ exerciseId: "pull-ups" }), {}, week)).toBeNull();
    expect(offeredStep(lift({}), {})).toBeNull();
  });

  it("offers the pike push-up the easier push-up the plan has come down to", () => {
    const pike = lift({
      exerciseId: "pike-push-up",
      movementCategory: "vertical_push",
    });
    const week = weekStepOffers([
      { exercises: [lift({ exerciseId: "knee-push-up" })] },
      { exercises: [pike] },
    ]);
    const floor = { equipment: "no_equipment", experience: "intermediate" };
    expect(offeredStep(pike, floor, week)?.exerciseId).toBe("knee-push-up");
    // A day that has it already goes one further down.
    expect(
      offeredStep(pike, floor, week, ["knee-push-up", "pike-push-up"])
        ?.exerciseId
    ).toBe("wall-push-up");
    // With full push-ups in the plan, a pike push-up says nothing until it
    // is too hard itself.
    expect(
      weekStepOffers([{ exercises: [lift({})] }, { exercises: [pike] }])
    ).toEqual([]);
    expect(done(pike, [2, 2, 2]).stepOffer?.way).toBe("easier");
    expect(stepFor("pike-push-up", "easier", floor)).toBe("push-ups");
  });

  it("goes from lowering only to the floor's own back work, where there is no band", () => {
    const floor = { equipment: "no_equipment", pullUpBar: true };
    expect(stepFor("pull-up-negative", "easier", floor)).toBe("superman-hold");
    expect(
      stepFor("pull-up-negative", "easier", { ...floor, equipment: "minimal" })
    ).toBe("band-assisted-pull-up");
    expect(
      swappedForToday(
        lift({ exerciseId: "pull-up-negative", reps: 4, sets: 3 }),
        "superman-hold"
      )
    ).toMatchObject({ reps: 30, repUnit: "seconds" });
  });
});

describe("a plan for someone who can do under five pull-ups", () => {
  it("never holds one, at any kit, level, goal, length or limit", () => {
    for (const kit of KITS)
      for (const experience of LEVELS)
        for (const primaryGoal of ["general", "strength"] as const)
          for (const liftDays of [2, 3, 4, 6])
            for (const injuries of [[], ["lower_back"], ["shoulder"]])
              for (const pullUps of [0, 1] as const) {
                const { workouts } = buildPlan(
                  input({
                    ...kit,
                    experience,
                    primaryGoal,
                    liftDays,
                    injuries,
                    pullUps,
                  })
                ).programState;
                const where = `${kit.equipment} ${experience} ${primaryGoal} ${liftDays} ${injuries} ${pullUps}`;
                expect(
                  idsOf(workouts).filter((id) => UNASSISTED_PULL_IDS.has(id)),
                  where
                ).toEqual([]);
                for (const day of workouts) {
                  const ids = day.exercises.map((ex) => ex.exerciseId);
                  expect(new Set(ids).size, where).toBe(ids.length);
                  for (const ex of day.exercises)
                    expect(ex.notes ?? "", where).not.toMatch(
                      /needs equipment|until you can/
                    );
                }
              }
  }, 60_000);

  it("gives the pulldown in a gym and the lowering-only pull-up on a home bar", () => {
    const gym = idsOf(buildPlan(input({ pullUps: 0 })).programState.workouts);
    expect(gym).toContain("lat-pulldown");
    expect(gym).not.toContain("pull-up-negative");
    const home = buildPlan(
      input({ equipment: "home_gym", pullUpBar: true, pullUps: 0 })
    ).programState.workouts.flatMap((day) => day.exercises);
    const lowering = home.filter((ex) => ex.exerciseId === "pull-up-negative");
    expect(lowering.length).toBeGreaterThan(0);
    for (const ex of lowering) {
      expect(ex.reps).toBe(4);
      expect(ex.repRangeMax).toBe(8);
      expect(ex.sets).toBeLessThanOrEqual(3);
    }
  });

  it("gives a beginner with dumbbells and a bar what they said they can do", () => {
    const home = (pullUps?: PullUps) =>
      idsOf(
        buildPlan(
          input({
            equipment: "home_gym",
            pullUpBar: true,
            experience: "beginner",
            liftDays: 4,
            pullUps,
          })
        ).programState.workouts
      );
    for (const pullUps of [undefined, 0] as const) {
      expect(home(pullUps)).not.toContain("pull-ups");
      expect(home(pullUps)).not.toContain("pull-up-negative");
    }
    expect(home(1)).toContain("pull-up-negative");
    expect(home(5)).toContain("pull-ups");
  });

  it("starts five or more at five, with the top where it was", () => {
    const pulls = (pullUps?: PullUps) =>
      buildPlan(input({ equipment: "home_gym", pullUpBar: true, pullUps }))
        .programState.workouts.flatMap((day) => day.exercises)
        .filter((ex) => ex.exerciseId === "pull-ups");
    const before = pulls();
    const after = pulls(5);
    expect(after.length).toBeGreaterThan(0);
    after.forEach((ex, i) => {
      expect(ex).toMatchObject({
        reps: 5,
        baseReps: 5,
        repRangeMax: before[i].repRangeMax,
      });
      expect(before[i].reps).toBeGreaterThan(5);
    });
  });

  it("gives someone who can do none no legs to raise from their own bar", () => {
    for (const experience of LEVELS)
      for (const liftDays of [2, 3, 4, 5, 6])
        for (const equipment of ["home_gym", "minimal", "no_equipment"]) {
          const ids = idsOf(
            buildPlan(
              input({
                equipment,
                pullUpBar: true,
                experience,
                liftDays,
                pullUps: 0,
              } as Partial<PlanBuilderInput>)
            ).programState.workouts
          );
          expect(ids, `${equipment} ${experience} ${liftDays}`).not.toContain(
            "leg-raise"
          );
        }
  });

  it("changes no lift at five or more, or unanswered", () => {
    for (const kit of KITS.slice(0, 4))
      expect(
        idsOf(buildPlan(input({ ...kit, pullUps: 5 })).programState.workouts)
      ).toEqual(idsOf(buildPlan(input(kit)).programState.workouts));
  });

  it("gives a beginner with only a bar a pull once they have said", () => {
    const floor = (pullUps?: PullUps) =>
      idsOf(
        buildPlan(
          input({
            equipment: "no_equipment",
            pullUpBar: true,
            experience: "beginner",
            liftDays: 3,
            pullUps,
          })
        ).programState.workouts
      );
    expect(floor()).not.toContain("pull-up-negative");
    // One who can do none keeps the superman hold for their back.
    expect(floor(0)).toEqual(floor());
    expect(floor(0)).toContain("superman-hold");
    expect(floor(1)).toContain("pull-up-negative");
    expect(floor(5)).toContain("pull-ups");
    for (const pullUps of [1, 5] as const)
      for (const id of ["pull-up-negative", "pull-ups"])
        expect(
          floor(pullUps).filter((x) => x === id).length
        ).toBeLessThanOrEqual(2);
  });
});

describe("a later save", () => {
  const save = (
    first: ReturnType<typeof buildPlan>,
    over: Partial<PlanBuilderInput>
  ) =>
    buildPlan(
      input({
        previousExperience: "intermediate",
        previousSessionMinutes: 60,
        existingState: first.programState,
        preserveHistory: true,
        ...over,
      })
    ).programState.workouts;

  it("keeps the pulldown and its record while the answer stays", () => {
    const first = buildPlan(input({ pullUps: 0 }));
    for (const day of first.programState.workouts)
      day.exercises = day.exercises.map((ex) =>
        ex.exerciseId === "lat-pulldown"
          ? {
              ...applySessionSets(
                ex,
                readSessionSets(
                  Array.from({ length: ex.sets }, () => ({
                    completed: true,
                    weight: 42.5,
                    reps: ex.reps,
                  })),
                  ex.sets
                )!,
                false
              ),
              weight: 42.5,
            }
          : ex
      );
    const again = save(first, { pullUps: 0, previousPullUps: 0 });
    expect(idsOf(again)).toEqual(idsOf(first.programState.workouts));
    expect(
      again
        .flatMap((d) => d.exercises)
        .filter((ex) => ex.exerciseId === "lat-pulldown")
        .map((ex) => ex.weight)
    ).toEqual([42.5, 42.5]);
  });

  it("swaps the pull-ups out when the answer comes, and back at five", () => {
    const first = buildPlan(input({}));
    expect(idsOf(first.programState.workouts)).toContain("pull-ups");
    const under = save(first, { pullUps: 1 });
    expect(idsOf(under)).not.toContain("pull-ups");
    const swapped = under
      .flatMap((d) => d.exercises)
      .find((ex) => ex.swappedFrom?.exerciseId === "pull-ups")!;
    expect(swapped.notes).toBe("In place of Pull-Ups, until you can do 5.");
    const back = save(
      { ...first, programState: { ...first.programState, workouts: under } },
      { pullUps: 5, previousPullUps: 1 }
    );
    expect(idsOf(back)).toEqual(idsOf(first.programState.workouts));
  });

  it("never brings a pull-up in when the kit changes or a sore area goes", () => {
    const save2 = (
      first: ReturnType<typeof buildPlan>,
      from: Partial<PlanBuilderInput>,
      to: Partial<PlanBuilderInput>
    ) =>
      save(first, {
        ...to,
        pullUps: 1,
        previousPullUps: 1,
        previousLimits: {
          injuries: from.injuries ?? [],
          equipment: from.equipment ?? "full_gym",
          pullUpBar: from.pullUpBar,
          pullUps: 1,
        },
      });
    const home = { equipment: "home_gym", pullUpBar: true } as const;
    const setups = [
      {},
      home,
      { injuries: ["shoulder"] },
      { ...home, injuries: ["shoulder"] },
    ];
    for (const from of setups)
      for (const to of setups) {
        const first = buildPlan(input({ ...from, pullUps: 1 }));
        const after = save2(first, from, to).flatMap((day) => day.exercises);
        const where = JSON.stringify([from, to]);
        const ids = after.map((ex) => ex.exerciseId);
        expect(
          ids.filter((id) => UNASSISTED_PULL_IDS.has(id)),
          where
        ).toEqual([]);
        // Their plan never held the pull-up a note would name.
        for (const ex of after)
          expect(ex.notes ?? "", where).not.toMatch(/until you can/);
      }
    const gym = buildPlan(input({ pullUps: 1 }));
    expect(
      save2(gym, {}, home).flatMap((d) => d.exercises.map((x) => x.exerciseId))
    ).toContain("pull-up-negative");
    const bar = buildPlan(input({ ...home, pullUps: 1 }));
    expect(idsOf(save2(bar, home, {}))).toContain("lat-pulldown");
  });

  it("leaves a pull-up someone worked up to", () => {
    const home = { equipment: "home_gym", pullUpBar: true } as const;
    const first = buildPlan(input({ ...home, pullUps: 1 }));
    const workouts = first.programState.workouts.map((day) => ({
      ...day,
      exercises: day.exercises.map((ex) =>
        ex.exerciseId === "pull-up-negative"
          ? keptSwap(ex, swappedForToday(ex, "pull-ups"))
          : ex
      ),
    }));
    const stepped = {
      ...first,
      programState: { ...first.programState, workouts },
    };
    expect(
      idsOf(save(stepped, { ...home, pullUps: 1, previousPullUps: 1 }))
    ).toEqual(idsOf(workouts));
  });
});

describe("what else the answer moves in a gym's week", () => {
  it("takes out no lift, a runner's calf raise and the pull among them, and adds a set to none", () => {
    for (const experience of ["intermediate", "advanced"] as const)
      for (const primaryGoal of ["general", "strength", "running"] as const)
        for (const sessionMinutes of [30, 45, 60, 75])
          for (const [liftDays, weeklyRunDays] of [
            [1, 3],
            [2, 4],
            [3, 3],
            [4, 2],
          ])
            for (const injuries of [[], ["knee"]]) {
              const week = (pullUps?: PullUps) => {
                const sets = new Map<string, number>();
                for (const ex of buildPlan(
                  input({
                    experience,
                    primaryGoal,
                    sessionMinutes,
                    liftDays,
                    weeklyRunDays,
                    runMode: "race_prep",
                    raceGoal: RACE,
                    injuries,
                    pullUps,
                  } as Partial<PlanBuilderInput>)
                ).programState.workouts.flatMap((day) => day.exercises)) {
                  const pull =
                    ex.movementCategory === "vertical_pull"
                      ? "pull"
                      : ex.exerciseId;
                  sets.set(pull, (sets.get(pull) ?? 0) + ex.sets);
                }
                return sets;
              };
              const before = week();
              const after = week(0);
              const where = `${experience} ${primaryGoal} ${sessionMinutes} ${liftDays}+${weeklyRunDays} ${injuries}`;
              const raises = (week: Map<string, number>) =>
                [...week].filter(([exerciseId]) => isCalfRaise({ exerciseId }));
              const others = (week: Map<string, number>) =>
                [...week.keys()]
                  .filter((exerciseId) => !isCalfRaise({ exerciseId }))
                  .sort();
              expect(others(after), where).toEqual(others(before));
              // Two sets of a calf raise can be the ones a runner's full
              // week gets back in the time it has left (`calfRaise.ts`),
              // which the pulldown's warm-up moves, and the sets it takes to
              // fit them are then one week's only. A deeper one was sized
              // with the week, and stays.
              if (raises(before).some(([, sets]) => sets > 2))
                expect(raises(after), where).not.toEqual([]);
              // Where those sets moved, the one lift that gave a set up for
              // them has it back. No other lift gains any.
              const moved = raises(after).join() !== raises(before).join();
              const gained = [...after].filter(
                ([exerciseId, sets]) =>
                  !(moved && isCalfRaise({ exerciseId })) &&
                  sets > before.get(exerciseId)!
              );
              expect(gained.length, `${where} ${gained}`).toBeLessThanOrEqual(
                moved ? 1 : 0
              );
              for (const [id, sets] of gained)
                expect(sets, `${where} ${id}`).toBe(before.get(id)! + 1);
            }
  }, 60_000);
});

describe("a step a person has kept", () => {
  /** The plan with every lift `from` swapped for the step and kept. */
  const stepped = (
    first: ReturnType<typeof buildPlan>,
    from: string,
    to: string
  ) => ({
    ...first.programState,
    workouts: first.programState.workouts.map((day) => ({
      ...day,
      exercises: day.exercises.map((ex) =>
        ex.exerciseId === from ? keptSwap(ex, swappedForToday(ex, to)) : ex
      ),
    })),
  });
  const answers = (over: Partial<PlanBuilderInput>) => ({
    ...input(over),
    previousPullUps: over.pullUps,
    previousExperience: over.experience ?? "intermediate",
    previousSessionMinutes: 60,
    previousLimits: {
      injuries: over.injuries ?? [],
      equipment: over.equipment ?? "full_gym",
      pullUpBar: over.pullUpBar,
      barbellAtHome: over.barbellAtHome,
      pullUps: over.pullUps,
    },
    preserveHistory: true,
  });

  it("is still there after any save, at every kit that offers it", () => {
    let held = 0;
    for (const kit of KITS)
      for (const experience of LEVELS)
        for (const pullUps of [0, 1, 5] as const) {
          const person = { ...kit, experience, pullUps };
          const first = buildPlan(input(person));
          const ids = new Set(idsOf(first.programState.workouts));
          for (const from of ids)
            for (const way of ["easier", "harder"] as const) {
              // Every step the offers can come to, one after another.
              const steps: string[] = [];
              let at: string | null = from;
              while ((at = stepFor(at, way, person))) steps.push(at);
              for (const to of steps) {
                if (ids.has(to)) continue;
                const existingState = stepped(first, from, to);
                const where = JSON.stringify([person, from, to]);
                for (const change of [
                  {},
                  { sessionMinutes: 45 },
                  { runMode: "race_prep", raceGoal: RACE, weeklyRunDays: 3 },
                ] as Partial<PlanBuilderInput>[]) {
                  const after = buildPlan({
                    ...answers(person),
                    ...change,
                    existingState,
                  }).programState.workouts;
                  expect(idsOf(after), where).toContain(to);
                  held += 1;
                }
                // Another gym with the same kit leaves it for today too.
                const day = existingState.workouts.find((d) =>
                  idsOf([d]).includes(to)
                )!;
                const today = adaptWorkoutDayForGymProfile(
                  day,
                  {
                    id: "same",
                    name: "Same",
                    summary: "",
                    equipment: kit.equipment!,
                    barbellAtHome: kit.barbellAtHome === true,
                    pullUpBar: kit.pullUpBar === true,
                    builtIn: false,
                  } as GymProfile,
                  [],
                  experience,
                  { pullUps }
                );
                expect(idsOf([today.adaptedDay]), where).toContain(to);
              }
            }
        }
    expect(held).toBeGreaterThan(50);
  }, 60_000);

  it("moves with the plan to another number of days, at its own reps", () => {
    const person = {
      equipment: "no_equipment",
      pullUpBar: true,
      pullUps: 1,
    } as const;
    const first = buildPlan(input(person));
    const held = stepped(first, "push-ups", "knee-push-up");
    for (const ex of held.workouts.flatMap((day) => day.exercises))
      if (ex.exerciseId === "knee-push-up") ex.reps = 11;
    const after = buildPlan({
      ...answers(person),
      liftDays: 3,
      existingState: held,
    }).programState.workouts;
    expect(idsOf(after)).not.toContain("push-ups");
    const knees = after
      .flatMap((day) => day.exercises)
      .filter((ex) => ex.exerciseId === "knee-push-up");
    expect(knees.length).toBeGreaterThan(0);
    for (const ex of knees) expect(ex.reps).toBe(11);
  });

  it("keeps the full pull-up they worked up to when their days change", () => {
    const person = {
      equipment: "home_gym",
      pullUpBar: true,
      pullUps: 1,
    } as const;
    const held = stepped(
      buildPlan(input(person)),
      "pull-up-negative",
      "pull-ups"
    );
    const { workouts } = buildPlan({
      ...answers(person),
      liftDays: 3,
      existingState: held,
    }).programState;
    const after = idsOf(workouts);
    expect(after).toContain("pull-ups");
    expect(after).not.toContain("pull-up-negative");
    // From five, as for someone who answers "5 or more", and not the
    // table's eight: they are new to the full one.
    for (const ex of workouts.flatMap((day) => day.exercises)) {
      if (ex.exerciseId === "pull-ups") expect(ex.reps).toBe(5);
    }
  });

  it("gives the bench back when they join a gym", () => {
    const person = {
      equipment: "no_equipment",
      experience: "beginner",
    } as const;
    const held = stepped(buildPlan(input(person)), "push-ups", "knee-push-up");
    const after = idsOf(
      buildPlan({
        ...answers(person),
        equipment: "full_gym",
        existingState: held,
      }).programState.workouts
    );
    expect(after).toContain("bench-press");
    expect(after).not.toContain("knee-push-up");
  });
});

describe("the lowering-only pull-up a later save brings in", () => {
  it("has its own four to eight and three sets at most", () => {
    let seen = 0;
    for (const kit of KITS)
      for (const experience of LEVELS)
        for (const primaryGoal of ["general", "strength"] as const)
          for (const injuries of [[], ["lower_back"]]) {
            const person = { ...kit, experience, primaryGoal, injuries };
            const first = buildPlan(input(person));
            const after = buildPlan({
              ...input({ ...person, pullUps: 1 }),
              existingState: first.programState,
              preserveHistory: true,
              previousExperience: experience,
              previousSessionMinutes: 60,
              previousLimits: {
                injuries,
                equipment: kit.equipment!,
                pullUpBar: kit.pullUpBar,
              },
            } as PlanBuilderInput).programState.workouts;
            for (const ex of after.flatMap((day) => day.exercises)) {
              if (ex.exerciseId !== "pull-up-negative") continue;
              seen += 1;
              const where = JSON.stringify(person);
              expect(ex, where).toMatchObject({
                reps: 4,
                baseReps: 4,
                repRangeMax: 8,
              });
              expect(ex.sets, where).toBeLessThanOrEqual(3);
            }
          }
    expect(seen).toBeGreaterThan(5);
  }, 60_000);
});

describe("a beginner's floor plan", () => {
  it("presses with push-ups, never the pike push-up", () => {
    for (const primaryGoal of ["general", "strength", "running"] as const)
      for (const liftDays of [2, 3, 4, 5, 6])
        for (const injuries of [[], ["knee"], ["lower_back"]]) {
          const floor = (experience: PlanBuilderInput["experience"]) =>
            idsOf(
              buildPlan(
                input({
                  equipment: "no_equipment",
                  experience,
                  primaryGoal,
                  liftDays,
                  injuries,
                })
              ).programState.workouts
            );
          const where = `${primaryGoal} ${liftDays} ${injuries}`;
          expect(floor("beginner"), where).not.toContain("pike-push-up");
          expect(floor("beginner"), where).toContain("knee-push-up");
          expect(floor("intermediate"), where).not.toContain("knee-push-up");
          expect(floor("intermediate"), where).toContain("pike-push-up");
        }
  });
});

describe("where the question is asked", () => {
  it("is asked where the answer changes the plan", () => {
    expect(asksPullUps("full_gym", undefined, "intermediate")).toBe(true);
    expect(asksPullUps("full_gym", undefined, "beginner")).toBe(false);
    expect(asksPullUps("minimal", false, "advanced")).toBe(false);
    expect(asksPullUps("no_equipment", true, "beginner")).toBe(true);
    expect(asksPullUps("home_gym", true, "beginner")).toBe(true);
    expect(asksPullUps("minimal", true, "beginner")).toBe(true);
    expect(asksPullUps("home_gym", false, "beginner")).toBe(false);
    expect(asksPullUps("no_equipment", undefined, "advanced")).toBe(false);
  });
});
