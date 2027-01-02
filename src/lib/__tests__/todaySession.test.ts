import { afterEach, describe, expect, it, vi } from "vitest";
import {
  runStartTarget,
  todaySession,
  type TodaySessionInput,
} from "../todaySession";
import { layOutWeek } from "../layOutWeek";
import { heroLead } from "../homeHero";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import type { DayType } from "@/lib/scheduleUtils";
import type { ClaimState } from "@/lib/scheduledRunCompletion";
import type { SavedRun } from "@/lib/savedRuns";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import {
  programmeDraftIdentity,
  sessionDayContext,
} from "@/features/program/sessionDay";
import type { SessionVariant } from "@/features/program/expressSession";
import type { WorkoutDraft } from "@/hooks/useWorkoutDraft";
import type { StoredRunSummary } from "@/lib/runResumeStorage";
import { freeformPlanMetadata } from "@/lib/runPlanMetadata";
import { storedRunName } from "@/lib/sessionsInFlight";
import {
  routineDraftIdentity,
  type RoutineLayout,
} from "@/features/program/routineSession";
import {
  EMPTY_WORKOUT_DAY_INDEX,
  emptyWorkoutDraftIdentity,
} from "@/features/program/emptyWorkout";

/**
 * Today's session on Home, decided without the page. Every date here is a
 * key the test passes in; the module reads no clock, so none of them has
 * to sit inside a window the real day moves. 27 September 2026 is a
 * Sunday and 30 September a Wednesday.
 */
const SUNDAY = "2026-09-27";
const MONDAY = "2026-09-28";
const TUESDAY = "2026-09-29";
const WEDNESDAY = "2026-09-30";
const THURSDAY = "2026-10-01";
const FRIDAY = "2026-10-02";
const DAY = 86_400_000;

function profileWith(
  types: Partial<Record<number, DayType>>,
  extra: Partial<UserProfile> = {}
): UserProfile {
  return {
    uid: "u1",
    displayName: "Test",
    weekSchedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      type: types[day] ?? "rest",
    })),
    weeklyWorkoutsTarget: 3,
    ...extra,
  } as unknown as UserProfile;
}

function programStateWith(overrides: Record<string, unknown> = {}) {
  return {
    currentPhase: "base",
    weekNumber: 3,
    splitType: "ppl",
    workouts: [],
    updatedAt: 0,
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    programSchemaVersion: 2,
    runDays: [],
    ...overrides,
  } as unknown as ProgramState;
}

function workoutDay(
  dayName: string,
  extra: Record<string, unknown> = {},
  exerciseIds = ["lat-pulldown"]
) {
  return {
    dayName,
    dayType: "pull",
    exercises: exerciseIds.map((exerciseId) => ({
      name: exerciseId,
      exerciseId,
      sets: 3,
    })),
    completed: false,
    ...extra,
  };
}

function runDay(dateKey: string, overrides: Record<string, unknown> = {}) {
  return {
    id: `rd-${dateKey}`,
    dayIndex: parseLocalDate(dateKey).getDay(),
    date: dateKey,
    weekKey: localWeekKey(parseLocalDate(dateKey)),
    templateId: "easy_30",
    type: "easy",
    completed: false,
    status: "planned",
    ...overrides,
  };
}

const PUSH = workoutDay("Push — Chest Focus");
const PULL = workoutDay("Pull — Lat Focus");
const LEGS = workoutDay("Legs — Quad Focus");

/** An account well past its first fortnight, with sessions and meals. The
 *  week is laid out from the same plan and sessions, as Home lays it out,
 *  unless a test gives one. */
function input(extra: Partial<TodaySessionInput> = {}): TodaySessionInput {
  const nowMs = parseLocalDate(WEDNESDAY).getTime() + 12 * 3_600_000;
  const base = {
    today: WEDNESDAY,
    profile: profileWith({}),
    programState: programStateWith(),
    claimMap: new Map(),
    workouts: [{ id: "old", date: "2026-08-01" }],
    createdAtMs: nowMs - 90 * DAY,
    nowMs,
    lifetimeRuns: 12,
    lifetimeMeals: 40,
    ...extra,
  };
  return {
    ...base,
    week:
      extra.week ??
      layOutWeek({
        weekKey: localWeekKey(parseLocalDate(base.today)),
        today: base.today,
        profile: base.profile,
        programState: base.programState,
        workouts: base.workouts,
        runs: (extra.runs as SavedRun[] | undefined) ?? [],
        claimMap: base.claimMap,
      }),
  };
}

/** A new account: two days old, nothing logged yet. */
function newAccount(extra: Partial<TodaySessionInput> = {}) {
  const base = input();
  return input({
    workouts: [],
    createdAtMs: base.nowMs - 2 * DAY,
    lifetimeRuns: 0,
    lifetimeMeals: 0,
    ...extra,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("todaySession — a lifting day", () => {
  it("offers the programme's next workout, not the weekday's", () => {
    // Wednesday is the week's third lift day, but nothing is done yet:
    // Train starts at the first workout, and so does Home (ADR-0002).
    const session = todaySession(
      input({
        profile: profileWith({ 1: "lift", 2: "lift", 3: "lift" }),
        programState: programStateWith({ workouts: [PUSH, PULL, LEGS] }),
      })
    );
    expect(session).toMatchObject({ type: "lift", run: null, rest: null });
    expect(session.lift).toMatchObject({
      index: 0,
      isStartable: true,
      status: "planned",
    });
    expect(session.lift?.workout?.dayName).toBe("Push — Chest Focus");
    // Named as Train names it; the stored name stays the day's key.
    expect(session.lift?.name).toBe("Push");
  });

  it("names the card's day with its letter when the week repeats its type", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "lift" }),
        programState: programStateWith({
          workouts: [
            { ...PUSH, completed: true },
            workoutDay("Push — Shoulder Focus"),
          ],
        }),
      })
    );
    expect(session.lift).toMatchObject({ index: 1, name: "Push B" });
  });

  it("keeps a workout finished today on the card, done", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "lift" }),
        programState: programStateWith({
          workouts: [
            { ...PUSH, completed: true, completedWorkoutId: "w-today" },
            PULL,
          ],
        }),
        workouts: [{ id: "w-today", date: WEDNESDAY }],
      })
    );
    expect(session.lift).toMatchObject({
      index: 0,
      status: "completed",
      isStartable: false,
    });
  });

  it("offers no workout on a lifting day the programme has none for", () => {
    // StackedCTACards shows "Check your lifting plan" instead.
    const session = todaySession(
      input({ profile: profileWith({ 3: "lift" }) })
    );
    expect(session.type).toBe("lift");
    expect(session.lift?.workout).toBeNull();
  });

  it("names up to three muscle groups, then more", () => {
    const four = workoutDay("Upper — Mixed", {}, [
      "bench-press",
      "lat-pulldown",
      "overhead-press",
      "barbell-curl",
    ]);
    const three = workoutDay("Upper — Push", {}, [
      "bench-press",
      "overhead-press",
      "bench-press",
    ]);
    const lift = (workout: ReturnType<typeof workoutDay>) =>
      todaySession(
        input({
          profile: profileWith({ 3: "lift" }),
          programState: programStateWith({ workouts: [workout] }),
        })
      ).lift;
    expect(lift(four)?.muscleGroups).toBe("Chest · Back · Shoulders + more");
    expect(lift(three)?.muscleGroups).toBe("Chest · Shoulders");
  });
});

/* TrainWk1 step 2: the lift a day holds is the one the week lays on it
   (`layOutWeek`), the one Home's strip and day card draw there. Monday,
   Wednesday and Friday lift; 28 September 2026 is a Monday. */
describe("todaySession — the lift the week lays on the day", () => {
  const TUESDAY = "2026-09-29";
  const NEXT_SUNDAY = "2026-10-04";
  const MWF = profileWith({ 1: "lift", 3: "lift", 5: "lift" });
  const done = (day: ReturnType<typeof workoutDay>, id: string) => ({
    ...day,
    completed: true,
    completedWorkoutId: id,
  });

  it("offers a lift whose day passed on the next lift day, as Train's next", () => {
    // Monday's Push was not done: it is Wednesday's, moved from Monday.
    const given = input({
      profile: MWF,
      programState: programStateWith({ workouts: [PUSH, PULL, LEGS] }),
    });
    const session = todaySession(given);
    expect(session.type).toBe("lift");
    expect(session.lift).toMatchObject({
      index: 0,
      status: "planned",
      movedFrom: MONDAY,
    });
    expect(given.week.days[2].sessions[0]).toMatchObject({
      index: 0,
      movedFrom: MONDAY,
    });
  });

  it("says a lift moved only while it is a day late and still to do", () => {
    const on = (today: string, workouts: ReturnType<typeof workoutDay>[]) =>
      todaySession(
        input({
          today,
          profile: MWF,
          programState: programStateWith({ workouts }),
          workouts: workouts
            .filter((day) => day.completed)
            .map((day) => ({
              id: (day as { completedWorkoutId?: string }).completedWorkoutId!,
              date: today,
            })),
        })
      ).lift?.movedFrom;
    // On its own day.
    expect(on(MONDAY, [PUSH, PULL, LEGS])).toBeNull();
    // Monday's, done on Wednesday: the card says it is done.
    expect(on(WEDNESDAY, [done(PUSH, "w1"), PULL, LEGS])).toBeNull();
  });

  it("names the next lift on the day the week lays it, not the weekday's slot", () => {
    // Tuesday, Monday's Push not done: Wednesday holds Push, and the slot
    // rule named Pull, Wednesday's own.
    const session = todaySession(
      input({
        today: TUESDAY,
        profile: MWF,
        programState: programStateWith({ workouts: [PUSH, PULL, LEGS] }),
      })
    );
    expect(session.type).toBe("rest");
    expect(session.rest).toEqual({
      kind: "rest",
      tomorrow: { label: "Push", target: "/program?day=0" },
    });
  });

  it("has no lift on a lift day once the week's lifts are done", () => {
    // Done Monday, Tuesday and Wednesday: Friday holds nothing, where the
    // weekday's slot showed Legs again, done.
    const programState = programStateWith({
      workouts: [done(PUSH, "w1"), done(PULL, "w2"), done(LEGS, "w3")],
    });
    const workouts = [
      { id: "w1", date: MONDAY },
      { id: "w2", date: TUESDAY },
      { id: "w3", date: WEDNESDAY },
    ];
    const friday = todaySession(
      input({ today: FRIDAY, profile: MWF, programState, workouts })
    );
    expect(friday.type).toBe("rest");
    expect(friday.lift).toBeNull();
    // Nor does Thursday's line name Friday's slot, done already.
    const thursday = todaySession(
      input({ today: THURSDAY, profile: MWF, programState, workouts })
    );
    expect(thursday.rest).toEqual({ kind: "rest", tomorrow: null });
  });

  it("shows a lift done today on a day the week gave it none", () => {
    // Pull done from Train on Tuesday, a rest day: the day holds it.
    const session = todaySession(
      input({
        today: TUESDAY,
        profile: MWF,
        programState: programStateWith({
          workouts: [done(PUSH, "w1"), done(PULL, "w2"), LEGS],
        }),
        workouts: [
          { id: "w1", date: MONDAY },
          { id: "w2", date: TUESDAY },
        ],
      })
    );
    expect(session.type).toBe("lift");
    expect(session.lift).toMatchObject({ index: 1, status: "completed" });
    // Wednesday holds Legs, moved up from Friday.
    expect(session.next).toMatchObject({
      label: expect.stringMatching(/^Legs/),
      target: "/program?day=2",
      dateKey: WEDNESDAY,
    });
  });

  it("rests a race's rest days: no lift on the card or in the line", () => {
    // Race on Sunday: Friday, Saturday and Sunday take no lift, and the
    // app skipped Legs (`raceRestSkips`). The weekday's slot showed Legs
    // on Friday, skipped, and Thursday's line named it.
    const raceProfile = profileWith(
      { 1: "lift", 3: "lift", 5: "lift", 0: "run" },
      { runMode: "race_prep" }
    );
    const programState = programStateWith({
      raceWeek: "race",
      workouts: [done(PUSH, "w1"), { ...PULL, skipped: true }, LEGS],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "half", targetDate: NEXT_SUNDAY },
      },
      runDays: [runDay(NEXT_SUNDAY, { templateId: "race", type: "race" })],
    });
    const workouts = [{ id: "w1", date: MONDAY }];
    const friday = todaySession(
      input({
        today: FRIDAY,
        profile: raceProfile,
        programState: programStateWith({
          ...programState,
          workouts: [
            done(PUSH, "w1"),
            { ...PULL, skipped: true },
            {
              ...LEGS,
              skipped: true,
            },
          ],
        }),
        workouts,
      })
    );
    expect(friday.lift).toBeNull();
    expect(friday.type).toBe("rest");
    const thursday = todaySession(
      input({ today: THURSDAY, profile: raceProfile, programState, workouts })
    );
    expect(thursday.rest?.kind).toBe("rest");
    expect(
      thursday.rest?.kind === "rest" ? thursday.rest.tomorrow?.target : null
    ).toBe(`/program?tab=run&rday=${NEXT_SUNDAY}`);
  });
});

describe("todaySession — a run day", () => {
  it("offers the run planned on the date", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "run" }),
        programState: programStateWith({ runDays: [runDay(WEDNESDAY)] }),
      })
    );
    expect(session).toMatchObject({ type: "run", lift: null, rest: null });
    expect(session.run).toMatchObject({ completed: false, isFirst: false });
    expect(session.run?.runDay?.id).toBe(`rd-${WEDNESDAY}`);
  });

  it("reads the run as done when its completion is claimed", () => {
    const claimMap = new Map<string, ClaimState>([
      [`rd-${WEDNESDAY}`, { manualCompleted: true, legacyCompleted: false }],
    ]);
    const session = todaySession(
      input({
        profile: profileWith({ 3: "run" }),
        programState: programStateWith({ runDays: [runDay(WEDNESDAY)] }),
        claimMap,
      })
    );
    expect(session.run?.completed).toBe(true);
  });

  it("offers both on a day that has both", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "both" }),
        programState: programStateWith({
          workouts: [PUSH],
          runDays: [runDay(WEDNESDAY)],
        }),
      })
    );
    expect(session.type).toBe("both");
    expect(session.lift?.workout?.dayName).toBe("Push — Chest Focus");
    expect(session.run?.runDay?.id).toBe(`rd-${WEDNESDAY}`);
    expect(session.rest).toBeNull();
    expect(session.runFirst).toBeUndefined();
  });

  it("puts the run first on a day with both when running is the aim", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "both" }, { primaryGoal: "running" }),
        programState: programStateWith({
          workouts: [PUSH],
          runDays: [runDay(WEDNESDAY)],
        }),
      })
    );
    expect(session.type).toBe("both");
    expect(session.lift?.workout).toBeTruthy();
    expect(session.run?.runDay).toBeTruthy();
    expect(session.runFirst).toBe(true);
  });
});

/* A half, marathon or ultra plan past its free first week (Q85): its
   planned sessions wait on Pro, the race itself does not. Home left them
   out from 23 November to 23 December 2026, so on a lifting day
   the plan vanished with nothing said; the run is now named, marked locked,
   and its Start is a free run's. */
describe("todaySession — a planned run on a locked race plan", () => {
  it("names it under a lift, which leads", () => {
    const both = {
      profile: profileWith({ 3: "both" }, { primaryGoal: "running" }),
      programState: programStateWith({
        workouts: [PUSH],
        runDays: [runDay(WEDNESDAY)],
      }),
    };
    // Anchored: unlocked, the same day offers both, and the run leads.
    const open = todaySession(input(both));
    expect(open.run?.locked).toBeUndefined();
    expect(heroLead(open)).toBe("run");
    const session = todaySession(input({ ...both, runPlanLocked: true }));
    expect(session.type).toBe("both");
    expect(session.lift?.workout?.dayName).toBe("Push — Chest Focus");
    expect(session.run).toMatchObject({
      locked: true,
      name: open.run?.name,
      startTarget: runStartTarget(null),
    });
    expect(heroLead(session)).toBe("lift");
    expect(session.rest).toBeNull();
  });

  it("is the day's session on a day with no lift, and starts a free run", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "run" }, { runMode: "race_prep" }),
        programState: programStateWith({ runDays: [runDay(WEDNESDAY)] }),
        runPlanLocked: true,
      })
    );
    expect(session.type).toBe("run");
    expect(session.run?.runDay?.id).toBe(`rd-${WEDNESDAY}`);
    expect(session.run?.locked).toBe(true);
    expect(session.run?.startTarget).toBe(runStartTarget(null));
    // Not "Your first run" over a run that does not start.
    expect(session.run?.isFirst).toBe(false);
    expect(session.rest).toBeNull();
  });

  it("keeps the race itself, which starts on any plan", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "run" }, { runMode: "race_prep" }),
        programState: programStateWith({
          runDays: [
            runDay(WEDNESDAY, { templateId: "marathon_race", type: "race" }),
          ],
        }),
        runPlanLocked: true,
      })
    );
    expect(session.run?.runDay?.id).toBe(`rd-${WEDNESDAY}`);
    expect(session.rest).toBeNull();
  });

  it("keeps a planned run already done, which offers nothing to start", () => {
    const claimMap = new Map<string, ClaimState>([
      [`rd-${WEDNESDAY}`, { manualCompleted: true, legacyCompleted: false }],
    ]);
    const session = todaySession(
      input({
        profile: profileWith({ 3: "run" }, { runMode: "race_prep" }),
        programState: programStateWith({ runDays: [runDay(WEDNESDAY)] }),
        claimMap,
        runPlanLocked: true,
      })
    );
    expect(session.run?.completed).toBe(true);
    expect(session.run?.locked).toBeUndefined();
  });
});

/* F14 and F21 (the training-engine simulator): runs are pinned to dates
   and lifts to the week's pattern (ADR-0002), but the card asked the
   weekday whether there was a run. A Sunday race read as a rest day for 7
   of the 10 race personas, and a run moved to another weekday showed rest
   there, 11 times of 11. */
describe("todaySession — a run sits on its date, whatever the weekday", () => {
  it("offers a race on a Sunday the week leaves to rest", () => {
    const session = todaySession(
      input({
        today: SUNDAY,
        profile: profileWith({ 2: "run", 4: "run" }),
        programState: programStateWith({
          runDays: [runDay(SUNDAY, { templateId: "half_race", type: "race" })],
        }),
      })
    );
    expect(session.type).toBe("run");
    expect(session.run?.runDay?.id).toBe(`rd-${SUNDAY}`);
    expect(session.rest).toBeNull();
  });

  it("offers a run moved to a lifting day, with the lift", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "lift", 4: "run" }),
        programState: programStateWith({
          workouts: [PUSH],
          runDays: [runDay(WEDNESDAY, { movedFromDate: THURSDAY })],
        }),
      })
    );
    expect(session.type).toBe("both");
    expect(session.lift?.workout?.dayName).toBe("Push — Chest Focus");
    expect(session.run?.runDay?.id).toBe(`rd-${WEDNESDAY}`);
  });

  it("offers no run on the weekday a run moved from, once the week's runs are written", () => {
    const session = todaySession(
      input({
        today: THURSDAY,
        profile: profileWith({ 4: "run" }),
        programState: programStateWith({
          runDays: [runDay(FRIDAY, { movedFromDate: THURSDAY })],
        }),
      })
    );
    expect(session.type).toBe("rest");
    expect(session.run).toBeNull();
  });

  it("still offers a run on a free runner's run weekday, where no runs are written", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "run" }, { runMode: "freeform" }),
        programState: programStateWith({ runDays: [] }),
      })
    );
    expect(session.type).toBe("run");
    expect(session.run?.runDay).toBeNull();
  });
});

/* Run21 (5): Home's card states the run's dose. A timed run states its
   time; a long run its distance, and its minutes at the runner's own easy
   pace once a benchmark is confirmed. The template's "about 80 min" for
   15 km assumed 5:20 /km. */
describe("todaySession — a free run already done today", () => {
  const freeRunner = profileWith(
    {},
    { runMode: "freeform", weeklyWorkoutsTarget: 0 }
  );
  const saved = (id: string, day: string, distance = 7900) =>
    ({ id, day, date: day, distance, duration: 2760 }) as SavedRun;
  const done = {
    target: "/run/r1",
    distanceM: 7900,
    duration: 2760,
  };

  it("is the rest-day card's, with another still to start", () => {
    const session = todaySession(
      input({ profile: freeRunner, runs: [saved("r1", WEDNESDAY)] })
    );
    expect(session.rest).toEqual({
      kind: "free-run",
      startTarget: "/run?start=1",
      done,
    });
  });

  it("completes a run day with no run of the plan written", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "run" }, { runMode: "freeform" }),
        lifetimeRuns: 0,
        createdAtMs: parseLocalDate(WEDNESDAY).getTime(),
        runs: [saved("r1", WEDNESDAY)],
      })
    );
    expect(session.type).toBe("run");
    expect(session.run).toMatchObject({
      runDay: null,
      completed: true,
      isFirst: false,
      done,
    });
  });

  it("is today's only: yesterday's run leaves today's still to run", () => {
    const session = todaySession(
      input({ profile: freeRunner, runs: [saved("r1", TUESDAY)] })
    );
    expect(session.rest).toEqual({
      kind: "free-run",
      startTarget: "/run?start=1",
    });
  });

  it("is the newest of two, the one Train's card leads with", () => {
    const session = todaySession(
      input({
        profile: freeRunner,
        runs: [saved("r2", WEDNESDAY, 3000), saved("r1", WEDNESDAY)],
      })
    );
    expect(session.rest).toMatchObject({ done: { target: "/run/r2" } });
  });

  it("leaves Start for a run that counts in no total", () => {
    const notCounted: [string, Partial<SavedRun>][] = [
      // 12 km in five minutes, saved over the warning.
      [
        "saved anyway",
        {
          activityType: "treadmill",
          distance: 12_000,
          duration: 300,
          isInvalid: true,
          savedAnyway: true,
        },
      ],
      ["a tap by mistake", { distance: 20, duration: 12 }],
      [
        "a treadmill tapped by mistake",
        { place: "treadmill", distance: 0, duration: 12 },
      ],
      ["no fix all the way", { activityType: "freerun", distance: 0 }],
    ];
    for (const [what, run] of notCounted) {
      const session = todaySession(
        input({
          profile: freeRunner,
          runs: [{ ...saved("r1", WEDNESDAY), ...run } as SavedRun],
        })
      );
      expect(session.rest, what).toEqual({
        kind: "free-run",
        startTarget: "/run?start=1",
      });
    }
  });

  it("is an earlier run that counts, under a later one that does not", () => {
    const session = todaySession(
      input({
        profile: freeRunner,
        runs: [
          { ...saved("r2", WEDNESDAY, 20), duration: 12 },
          saved("r1", WEDNESDAY),
        ],
      })
    );
    expect(session.rest).toMatchObject({ done });
  });

  it("is a treadmill run whose distance was never typed in", () => {
    const session = todaySession(
      input({
        profile: freeRunner,
        // The app flags a run with no distance as it saves it.
        runs: [
          {
            ...saved("r1", WEDNESDAY, 0),
            duration: 1800,
            place: "treadmill",
            isInvalid: true,
            savedAnyway: true,
          } as SavedRun,
        ],
      })
    );
    expect(session.rest).toMatchObject({
      done: { target: "/run/r1", distanceM: 0, duration: 1800 },
    });
  });

  it("gives another run under way its own strip, and keeps the one done", () => {
    const session = todaySession(
      input({
        profile: freeRunner,
        runs: [saved("r1", WEDNESDAY)],
        inFlight: { drafts: [], run: storedRun() },
      })
    );
    expect(session.rest).toMatchObject({ kind: "free-run", done });
    expect(session.rest).not.toHaveProperty("inProgress");
    expect(session.inProgressElsewhere).toEqual([
      expect.objectContaining({ sport: "run" }),
    ]);
  });
});

describe("todaySession — what race day's Start is called", () => {
  const raceDay = (entry: "race" | "own", templateId = "10k_race") =>
    todaySession(
      input({
        profile: profileWith({ 3: "run" }, {
          runMode: "race_prep",
          raceGoal: { distance: "10k", targetDate: WEDNESDAY, entry },
        } as Partial<UserProfile>),
        programState: programStateWith({
          runDays: [
            runDay(WEDNESDAY, {
              templateId,
              type: templateId === "10k_race" ? "race" : "easy",
            }),
          ],
        }),
      })
    ).run;

  it("starts the race, or the distance run on the person's own", () => {
    expect(raceDay("race")?.startLabel).toBe("Start race");
    expect(raceDay("own")?.startLabel).toBe("Start your 10K");
  });

  it("says nothing of a plan's other runs", () => {
    expect(raceDay("race", "easy_30")).not.toHaveProperty("startLabel");
  });
});

describe("todaySession — a run's dose", () => {
  // A 25-minute 5K, confirmed: an easy pace of about 6:32 /km.
  const confirmed = {
    runFitness: {
      benchmark: { distanceM: 5000, timeS: 25 * 60 },
      vdot: 38.3,
      source: "manual",
    },
  } as Partial<UserProfile>;
  const dose = (templateId: string, extra: Partial<UserProfile> = {}) =>
    todaySession(
      input({
        profile: profileWith({ 3: "run" }, extra),
        programState: programStateWith({
          runDays: [runDay(WEDNESDAY, { templateId })],
        }),
      })
    ).run?.dose;

  // FV3: the first-visit walk names today's run as its card does.
  it("names the run as its card does", () => {
    const run = (templateId: string) =>
      todaySession(
        input({
          profile: profileWith({ 3: "run" }),
          programState: programStateWith({
            runDays: [runDay(WEDNESDAY, { templateId })],
          }),
        })
      ).run;
    expect(run("easy_40")?.name).toBe("Easy 40");
    expect(run("long_15k")?.name).toBe("Long 15K");
  });

  it("is a timed run's own time", () => {
    expect(dose("easy_40")).toBe("40 min");
    expect(dose("easy_40", confirmed)).toBe("40 min");
  });

  it("is a long run's distance, and its minutes at a confirmed pace", () => {
    expect(dose("long_15k")).toBe("15 km");
    expect(dose("long_15k", confirmed)).toBe("15 km · about 100 min");
    // In the unit its name is in ("Long 9.3 mi").
    expect(
      dose("long_15k", { ...confirmed, preferredDistanceUnit: "mi" })
    ).toBe("9.3 mi · about 100 min");
  });

  // Deep dive D15: an interval session's minutes at the runner's own
  // repeat pace, with the rest that pace gives.
  it("is an interval session's minutes at a confirmed pace", () => {
    expect(dose("4x1k")).toBe("34 min");
    expect(dose("4x1k", confirmed)).toMatch(/^about \d+ min$/);
  });

  it("carries the interval pace the hero's rest is given at", () => {
    const run = (extra: Partial<UserProfile> = {}) =>
      todaySession(
        input({
          profile: profileWith({ 3: "run" }, extra),
          programState: programStateWith({
            runDays: [runDay(WEDNESDAY, { templateId: "4x1k" })],
          }),
        })
      ).run;
    expect(run()?.intervalPaceSPerKm).toBeNull();
    expect(run(confirmed)?.intervalPaceSPerKm).toBeGreaterThan(240);
  });

  it("waits for a derived benchmark to be confirmed", () => {
    expect(
      dose("long_15k", {
        runFitness: {
          ...confirmed.runFitness!,
          source: "derived",
          pendingConfirmation: true,
        },
      } as Partial<UserProfile>)
    ).toBe("15 km");
  });

  it("is the day's override when the person swapped the run", () => {
    expect(
      todaySession(
        input({
          profile: profileWith({ 3: "run" }),
          programState: programStateWith({
            runDays: [
              runDay(WEDNESDAY, {
                templateId: "long_15k",
                userOverride: "easy_30",
              }),
            ],
          }),
        })
      ).run?.dose
    ).toBe("30 min");
  });
});

describe("todaySession — a new person's first run", () => {
  const runDayInput = {
    profile: profileWith({ 3: "run" }),
    programState: programStateWith({ runDays: [runDay(WEDNESDAY)] }),
  };

  it("frames the run as their first", () => {
    expect(todaySession(newAccount(runDayInput)).run?.isFirst).toBe(true);
  });

  it("does not while their runs are still being counted", () => {
    // Read as having some, so "Your first run" never flashes and goes.
    expect(
      todaySession(newAccount({ ...runDayInput, lifetimeRuns: null })).run
        ?.isFirst
    ).toBe(false);
  });

  it("does not after the first fortnight", () => {
    const nowMs = input().nowMs;
    expect(
      todaySession(
        newAccount({ ...runDayInput, createdAtMs: nowMs - 20 * DAY })
      ).run?.isFirst
    ).toBe(false);
  });
});

describe("todaySession — what a rest day offers", () => {
  const firstWorkoutReady = {
    programState: programStateWith({ workouts: [PUSH, PULL] }),
  };
  /* Free running plans no day, so the plan's other parts say who runs
     (`trainingKind`): no lift days, or a running level. */
  const freeRunner = profileWith(
    {},
    { runMode: "freeform", weeklyWorkoutsTarget: 0 }
  );

  it("a new lifter's first workout, whatever the weekday", () => {
    const session = todaySession(newAccount(firstWorkoutReady));
    expect(session).toMatchObject({ type: "rest", lift: null, run: null });
    expect(session.rest).toMatchObject({
      kind: "first-workout",
      index: 0,
      name: "Push",
      // Where its card and the first-week card both go.
      dayTarget: "/program?day=0",
      startTarget: "/program?day=0&start=1",
    });
  });

  it("names its muscles, as a lifting day's workout does", () => {
    // The hero says them as words ("Back and biceps", homeHero.ts).
    const session = todaySession(newAccount(firstWorkoutReady));
    expect(session.rest).toMatchObject({
      kind: "first-workout",
      muscleGroups: expect.stringMatching(/\S/),
    });
  });

  it("the workout chosen to go next, when one was", () => {
    const session = todaySession(
      newAccount({
        programState: programStateWith({
          workouts: [PUSH, PULL],
          nextWorkoutOverride: 1,
        }),
      })
    );
    expect(session.rest).toMatchObject({ kind: "first-workout", index: 1 });
  });

  it("the first workout before a free run", () => {
    expect(
      todaySession(newAccount({ ...firstWorkoutReady, profile: freeRunner }))
        .rest?.kind
    ).toBe("first-workout");
  });

  it("a run to someone who runs freely", () => {
    expect(todaySession(input({ profile: freeRunner })).rest).toEqual({
      kind: "free-run",
      startTarget: "/run?start=1",
    });
    // A lifter who does not run is not offered one: they have no run day.
    expect(
      todaySession(
        input({
          profile: profileWith(
            {},
            { runMode: "freeform", runFrequency: "none" }
          ),
          programState: programStateWith({ workouts: [PUSH, PULL] }),
        })
      ).rest?.kind
    ).toBe("rest");
  });

  it("a run to anyone whose plan runs, whatever setup said (App1 Q23)", () => {
    const lifts = programStateWith({ workouts: [PUSH, PULL] });
    // Set up as a runner, lift days added since: both, so still a run.
    expect(
      todaySession(
        input({
          profile: profileWith(
            {},
            {
              runMode: "freeform",
              athleteType: "Runner",
              runFrequency: "regular",
            }
          ),
          programState: lifts,
        })
      ).rest?.kind
    ).toBe("free-run");
    // Set up as a lifter, a weekly running goal since.
    expect(
      todaySession(
        input({
          profile: profileWith(
            {},
            {
              runMode: "freeform",
              athleteType: "Lifter",
              runFrequency: "none",
              nonRaceGoal: { kind: "runs", target: 2 },
            }
          ),
          programState: lifts,
        })
      ).rest?.kind
    ).toBe("free-run");
  });

  it("a free run before a new person's first meal", () => {
    expect(todaySession(newAccount({ profile: freeRunner })).rest).toEqual({
      kind: "free-run",
      startTarget: "/run?start=1",
    });
  });

  it("a new person's first meal, when there is no workout to offer", () => {
    expect(todaySession(newAccount()).rest).toEqual({ kind: "first-meal" });
    // A meal logged ends it.
    expect(todaySession(newAccount({ lifetimeMeals: 1 })).rest?.kind).toBe(
      "rest"
    );
  });

  it("keeps a race-plan rest day and names the next run without starting one", () => {
    const raceProfile = profileWith(
      { 5: "run" },
      { athleteType: "Runner", runMode: "race_prep" }
    );
    const plan = programStateWith({ runDays: [runDay(FRIDAY)] });
    const expected = {
      kind: "rest",
      tomorrow: {
        label: "Easy 30",
        target: `/program?tab=run&rday=${FRIDAY}`,
        dateKey: FRIDAY,
      },
    };
    const session = todaySession(
      newAccount({ profile: raceProfile, programState: plan })
    );
    expect(session.rest).toEqual(expected);
    expect(session.run).toBeNull();
    // App1: whichever journey the account was stamped with, the rule is the
    // same. An older account no longer gets the food prompt on that day.
    for (const activationJourneyVersion of [1, 2] as const) {
      expect(
        todaySession(
          newAccount({
            profile: { ...raceProfile, activationJourneyVersion },
            programState: plan,
          })
        ).rest
      ).toEqual(expected);
    }
  });

  it("keeps a starter goal's rest day, as a race plan's (Run9)", () => {
    const starterProfile = profileWith(
      { 5: "run" },
      { athleteType: "Runner", runMode: "starter" }
    );
    const plan = programStateWith({
      runDays: [{ ...runDay(FRIDAY), templateId: "run_walk_1" }],
    });
    const session = todaySession(
      newAccount({ profile: starterProfile, programState: plan })
    );
    expect(session.rest?.kind).toBe("rest");
    expect(session.run).toBeNull();
  });

  it("otherwise a rest day, with nothing tomorrow when tomorrow rests too", () => {
    expect(todaySession(input()).rest).toEqual({
      kind: "rest",
      tomorrow: null,
    });
  });
});

describe("todaySession — the rest day names tomorrow", () => {
  it("names Monday's run on a Sunday, before the new week's runs are written", () => {
    /* The plan holds this week's runs only; Monday's run is written when
       the week rolls over. Tomorrow is still a run day. */
    const session = todaySession(
      input({
        today: SUNDAY,
        profile: profileWith({ 1: "run" }),
        programState: programStateWith({
          runDays: [runDay("2026-09-21", { status: "completed_exact" })],
        }),
      })
    );
    // Runs are pinned to dates (ADR-0002), so the day opens by its date.
    expect(session.rest).toEqual({
      kind: "rest",
      tomorrow: { label: "Run", target: `/program?tab=run&rday=${MONDAY}` },
    });
  });

  it("names the run planned for tomorrow", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 4: "run" }),
        programState: programStateWith({ runDays: [runDay(THURSDAY)] }),
      })
    );
    expect(session.rest).toMatchObject({
      tomorrow: {
        label: "Easy 30",
        target: `/program?tab=run&rday=${THURSDAY}`,
      },
    });
  });

  it("names nothing for a day whose run was moved to another day", () => {
    /* Moving a run changes its date and leaves the weekly schedule alone,
       so Thursday is still a run day after its run moves to Friday. The
       week's runs are written, and none is on Thursday. */
    const session = todaySession(
      input({
        profile: profileWith({ 4: "run" }),
        programState: programStateWith({
          runDays: [runDay(FRIDAY, { movedFromDate: THURSDAY })],
        }),
      })
    );
    expect(session.rest).toEqual({ kind: "rest", tomorrow: null });
  });

  it("reads a run with no date or week as this week's, as the resolver does", () => {
    const undated = (dayIndex: number) =>
      runDay(WEDNESDAY, {
        id: `rd-undated-${dayIndex}`,
        dayIndex,
        date: undefined,
        weekKey: undefined,
      });
    const withRuns = (runDays: unknown[]) =>
      todaySession(
        input({
          profile: profileWith({ 1: "run", 4: "run" }),
          programState: programStateWith({ runDays }),
        })
      ).rest;
    // Anchor: the same plan with a Thursday run names it.
    expect(withRuns([undated(1), undated(4)])).toMatchObject({
      tomorrow: { label: "Easy 30" },
    });
    expect(withRuns([undated(1)])).toEqual({ kind: "rest", tomorrow: null });
  });

  it("names a lift day as Train names it, and opens it", () => {
    // The day's type: a week of one Pull day gives it no letter.
    const session = todaySession(
      input({
        profile: profileWith({ 4: "lift" }),
        programState: programStateWith({ workouts: [PULL] }),
      })
    );
    expect(session.rest).toEqual({
      kind: "rest",
      tomorrow: { label: "Pull", target: "/program?day=0" },
    });
  });

  it("letters the day when its week holds another of its type", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 4: "lift" }),
        programState: programStateWith({
          workouts: [PULL, workoutDay("Pull — Row Focus")],
        }),
      })
    );
    expect(session.rest).toMatchObject({
      tomorrow: { label: "Pull A", target: "/program?day=0" },
    });
  });

  it("names the workout that will be next by then, in the programme's order", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 4: "lift" }),
        programState: programStateWith({
          workouts: [{ ...PUSH, completed: true }, PULL, LEGS],
        }),
      })
    );
    expect(session.rest).toMatchObject({
      tomorrow: { label: "Pull", target: "/program?day=1" },
    });
  });

  it("names both sessions of a day that has both", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 4: "both" }),
        programState: programStateWith({
          workouts: [PULL],
          runDays: [runDay(THURSDAY)],
        }),
      })
    );
    expect(session.rest).toEqual({
      kind: "rest",
      tomorrow: {
        label: "Pull and Easy 30",
        target: "/program?day=0",
      },
    });
  });
});

describe("todaySession — one day", () => {
  it("reads the day it is given, not the clock's", () => {
    // The clock says Monday, a lifting day; the day Home passes is Sunday.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(parseLocalDate(MONDAY).getTime() + 9 * 3_600_000);
    const session = todaySession(
      input({
        today: SUNDAY,
        profile: profileWith({ 1: "lift" }),
        programState: programStateWith({ workouts: [PULL] }),
      })
    );
    expect(session.type).toBe("rest");
    expect(session.rest).toMatchObject({
      tomorrow: { label: "Pull" },
    });
  });

  it("judges which days have come by that day too", () => {
    /* Home's day can trail the clock; here the clock still says Sunday
       and the day is Monday, whose workout, the week's only one, was done
       that morning. Against the clock Monday would not have come yet, and
       a day that has not come holds no session done. The week lays a lift
       done on the day its session was saved (TrainWk1). */
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(parseLocalDate(SUNDAY).getTime() + 23 * 3_600_000);
    const session = todaySession(
      input({
        today: MONDAY,
        profile: profileWith({ 1: "lift" }),
        programState: programStateWith({
          workouts: [
            { ...PULL, completed: true, completedWorkoutId: "w-monday" },
          ],
        }),
        workouts: [{ id: "w-monday", date: MONDAY }],
      })
    );
    expect(session.lift).toMatchObject({
      status: "completed",
      isStartable: false,
    });
  });
});

describe("todaySession — race pace in a long run is the plan's alone (Eng1 call 12)", () => {
  // Half, 10 weeks: week 6 is the build. A goal time gave a long run of
  // 12 km or more a race-pace finish here; since Eng1 call 12 (owner, 28
  // November 2026) only the plan's race-pace long run carries race pace.
  const racePlan = (runDays: unknown[]) =>
    programStateWith({
      runDays,
      runPlan: {
        mode: "race_prep",
        currentWeek: 5,
        totalWeeks: 10,
        raceGoal: { distance: "half", targetDate: "2099-01-01" },
      },
    });
  const racer = (
    types: Partial<Record<number, DayType>>,
    targetTimeS?: number
  ) =>
    profileWith(types, {
      runMode: "race_prep",
      raceGoal: {
        distance: "half",
        targetDate: "2099-01-01",
        ...(targetTimeS ? { targetTimeS } : {}),
      },
    });
  const long15 = { templateId: "long_15k", type: "long" };

  it("gives a plain long run no race pace, and its plain name", () => {
    const session = todaySession(
      input({
        profile: racer({ 3: "run" }, 6330),
        programState: racePlan([runDay(WEDNESDAY, long15)]),
      })
    );
    expect(session.run?.racePace).toBeNull();
    // Named as its card names it, which the first-visit walk reads (FV3).
    expect(session.run?.name).toBe("Long 15K");
  });

  it("gives the plan's race-pace long run its blocks at the goal pace", () => {
    const session = todaySession(
      input({
        profile: racer({ 3: "run" }, 6330),
        programState: racePlan([
          runDay(WEDNESDAY, { templateId: "long_16k_hmp", type: "long" }),
        ]),
      })
    );
    expect(session.run?.racePace).toMatchObject({ kind: "blocks" });
  });

  it("gives none without a goal time", () => {
    const session = todaySession(
      input({
        profile: racer({ 3: "run" }),
        programState: racePlan([runDay(WEDNESDAY, long15)]),
      })
    );
    expect(session.run?.racePace).toBeNull();
  });

  it("gives a tempo at the goal pace its race pace, and names it so", () => {
    const tempo = { templateId: "tempo_20", type: "tempo" };
    const today = todaySession(
      input({
        profile: racer({ 3: "run" }, 6330),
        programState: racePlan([runDay(WEDNESDAY, tempo)]),
      })
    );
    expect(today.run?.racePace).toMatchObject({ kind: "tempo" });
    const restDay = todaySession(
      input({
        profile: racer({ 4: "run" }, 6330),
        programState: racePlan([runDay(THURSDAY, tempo)]),
      })
    );
    expect(restDay.rest).toMatchObject({
      tomorrow: { label: "20 Min Tempo at race pace" },
    });
  });

  it("names a plain long run as itself on the rest day before it", () => {
    const session = todaySession(
      input({
        profile: racer({ 4: "run" }, 6330),
        programState: racePlan([runDay(THURSDAY, long15)]),
      })
    );
    expect(session.rest).toMatchObject({
      tomorrow: { label: "Long 15K" },
    });
  });
});

/* A session under way on this phone: a workout's draft, or the stored run.
   The draft's identity is the one Train's workout screen gives it, built
   by the same code (`sessionDay.ts`), so the card offers only what Resume
   will open. */
function draftFor(
  state: ProgramState,
  profile: UserProfile,
  dayIndex: number,
  {
    variant = "full",
    ticked = 2,
    savedAt = 1_000,
    weekNumber = state.weekNumber,
  }: {
    variant?: SessionVariant;
    ticked?: number;
    savedAt?: number;
    weekNumber?: number;
  } = {}
): WorkoutDraft {
  const day = state.workouts[dayIndex];
  return {
    dayIndex,
    dayName: day.dayName,
    setLogs: [
      Array.from({ length: 3 }, (_, i) => ({
        reps: 8,
        weight: 40,
        completed: i < ticked,
        type: "working" as const,
      })),
    ],
    exerciseNotes: {},
    elapsedSeconds: 1120,
    currentExIndex: 0,
    savedAt,
    identity: programmeDraftIdentity(
      day,
      dayIndex,
      weekNumber,
      variant,
      sessionDayContext(state, profile)
    ),
    completionId: "c1",
    completionCommandId: "c1",
  };
}

function storedRun(extra: Partial<StoredRunSummary> = {}): StoredRunSummary {
  return {
    v: 2,
    config: {
      activityType: "freerun",
      autoPause: true,
      audioCues: true,
      audioCueFrequency: "every_km",
      paceAlerts: false,
      voiceRate: 0.9,
      displayStats: ["pace", "distance", "time"],
      target: { type: "none" },
      planMetadata: freeformPlanMetadata("freeform"),
    },
    startedAt: 0,
    accumulatedSeconds: 1500,
    isRunning: false,
    lastWriteAt: 0,
    phase: "paused",
    ...extra,
  };
}

describe("todaySession — a session under way", () => {
  const liftDay = profileWith({ 3: "lift" });
  const plan = programStateWith({ workouts: [PUSH, PULL, LEGS] });

  it("puts today's workout under way on its own card, in Start's place", () => {
    const session = todaySession(
      input({
        profile: liftDay,
        programState: plan,
        inFlight: { drafts: [draftFor(plan, liftDay, 0)], run: null },
      })
    );
    expect(session.lift?.inProgress).toEqual({
      sport: "lift",
      name: "Push",
      sets: 2,
      totalSets: 3,
      elapsedSeconds: 1120,
      resumeTarget: "/program?day=0&resume=1",
    });
    expect(session.inProgressElsewhere).toEqual([]);
  });

  it("gives another day's workout under way a strip of its own", () => {
    const session = todaySession(
      input({
        profile: liftDay,
        programState: plan,
        inFlight: { drafts: [draftFor(plan, liftDay, 1)], run: null },
      })
    );
    expect(session.lift?.inProgress).toBeUndefined();
    expect(session.inProgressElsewhere).toEqual([
      expect.objectContaining({ name: "Pull", sets: 2 }),
    ]);
  });

  it("recognises a workout started short or easier, as it was started", () => {
    const budget = profileWith({ 3: "lift" }, { liftTimeBudgetMinutes: 30 });
    for (const variant of ["time_budget", "easier_today", "express30"] as const)
      expect(
        todaySession(
          input({
            profile: budget,
            programState: plan,
            inFlight: {
              drafts: [draftFor(plan, budget, 0, { variant })],
              run: null,
            },
          })
        ).lift?.inProgress
      ).toMatchObject({ resumeTarget: "/program?day=0&resume=1" });
  });

  it("offers nothing Resume could not open: last week's, an edited day, a finished day", () => {
    const lastWeek = draftFor(plan, liftDay, 0, { weekNumber: 2 });
    const edited = draftFor(
      programStateWith({
        workouts: [workoutDay("Push — Chest Focus", {}, ["bench-press"])],
      }),
      liftDay,
      0
    );
    const finished = draftFor(plan, liftDay, 0);
    const finishedPlan = programStateWith({
      workouts: [{ ...PUSH, completed: true }, PULL, LEGS],
    });
    const waiting = { ...draftFor(plan, liftDay, 0), completionPending: true };
    const routine = {
      ...draftFor(plan, liftDay, 0),
      identity: "v1|routine:abc|e0|d-1|Push — Chest Focus|lat-pulldownx3",
    };
    for (const [state, draft] of [
      [plan, lastWeek],
      [plan, edited],
      [finishedPlan, finished],
      [plan, waiting],
      [plan, routine],
    ] as const) {
      const session = todaySession(
        input({
          profile: liftDay,
          programState: state,
          inFlight: { drafts: [draft], run: null },
        })
      );
      expect(session.lift?.inProgress).toBeUndefined();
      expect(session.inProgressElsewhere).toEqual([]);
    }
  });

  it("offers the newest of two workouts under way", () => {
    const session = todaySession(
      input({
        profile: liftDay,
        programState: plan,
        inFlight: {
          drafts: [
            draftFor(plan, liftDay, 0, { savedAt: 1 }),
            draftFor(plan, liftDay, 2, { savedAt: 2 }),
          ],
          run: null,
        },
      })
    );
    // Named as Train names the day in its week.
    expect(session.inProgressElsewhere).toEqual([
      expect.objectContaining({
        name: "Legs · Quad focus",
        resumeTarget: "/program?day=2&resume=1",
      }),
    ]);
  });

  it("puts a new lifter's first workout under way on the rest day's card", () => {
    const rest = profileWith({});
    const session = todaySession(
      newAccount({
        profile: rest,
        programState: plan,
        inFlight: { drafts: [draftFor(plan, rest, 0)], run: null },
      })
    );
    expect(session.rest).toMatchObject({
      kind: "first-workout",
      inProgress: { name: "Push" },
    });
  });

  it("puts a run under way on today's run card while it could start one", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "run" }),
        programState: programStateWith({ runDays: [runDay(WEDNESDAY)] }),
        inFlight: { drafts: [], run: storedRun() },
      })
    );
    expect(session.run?.inProgress).toEqual({
      sport: "run",
      name: "Free run",
      sets: null,
      elapsedSeconds: 1500,
      resumeTarget: "/run?resume=1",
    });
  });

  it("names a run by the plan's session it was started from", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "run" }),
        programState: programStateWith({ runDays: [runDay(WEDNESDAY)] }),
        inFlight: {
          drafts: [],
          run: storedRun({
            config: {
              ...storedRun().config,
              activityType: "easy",
              planMetadata: {
                ...freeformPlanMetadata("freeform"),
                actualTemplateId: "easy_30",
              },
            },
          }),
        },
      })
    );
    expect(session.run?.inProgress?.name).toBe(session.run?.name);
  });

  it("gives a run under way its own strip on a lifting day, or when today's run is done", () => {
    const onLiftDay = todaySession(
      input({
        profile: liftDay,
        programState: plan,
        inFlight: { drafts: [], run: storedRun() },
      })
    );
    expect(onLiftDay.inProgressElsewhere).toEqual([
      expect.objectContaining({ sport: "run" }),
    ]);
    const doneToday = todaySession(
      input({
        profile: profileWith({ 3: "run" }),
        programState: programStateWith({
          runDays: [
            runDay(WEDNESDAY, { completed: true, status: "completed" }),
          ],
        }),
        inFlight: { drafts: [], run: storedRun() },
      })
    );
    expect(doneToday.run?.inProgress).toBeUndefined();
    expect(doneToday.inProgressElsewhere).toEqual([
      expect.objectContaining({ sport: "run" }),
    ]);
  });

  it("puts a run under way on a free runner's rest-day card", () => {
    const session = todaySession(
      input({
        profile: profileWith(
          {},
          { runMode: "freeform", weeklyWorkoutsTarget: 0 }
        ),
        inFlight: { drafts: [], run: storedRun() },
      })
    );
    expect(session.rest).toMatchObject({
      kind: "free-run",
      inProgress: { sport: "run" },
    });
  });

  it("names a type started without a template in sentence case", () => {
    expect(
      storedRunName(
        { ...storedRun().config, activityType: "tempo" },
        null,
        "km"
      )
    ).toBe("Tempo run");
  });
});

/* A saved routine's workout under way. Its draft's identity is the one its
   page gives it (`routineSession.ts`), and it is offered only while the
   routine, as it is now, builds the same session. */
describe("todaySession — a routine's workout under way", () => {
  const liftDay = profileWith({ 3: "lift" });
  const plan = programStateWith({ workouts: [PUSH, PULL, LEGS] });
  const ARMS: RoutineLayout = {
    id: "r1",
    name: "Arms",
    exercises: [
      {
        name: "Barbell Curl",
        exerciseId: "barbell-curl",
        summary: "3×10",
        setCount: 3,
        targetReps: 10,
        targetWeightKg: 30,
      },
    ],
  };
  const [CURL] = ARMS.exercises;
  function routineDraft(
    routine: RoutineLayout,
    extra: Partial<WorkoutDraft> = {}
  ): WorkoutDraft {
    return {
      dayIndex: -1,
      dayName: routine.name,
      setLogs: [
        Array.from({ length: 3 }, (_, i) => ({
          reps: 10,
          weight: 30,
          completed: i === 0,
          type: "working" as const,
        })),
      ],
      exerciseNotes: {},
      elapsedSeconds: 640,
      currentExIndex: 0,
      savedAt: 2_000,
      identity: routineDraftIdentity(routine),
      completionId: "c2",
      completionCommandId: "c2",
      ...extra,
    };
  }
  const routinesNow = (...routines: RoutineLayout[]) =>
    new Map(routines.map((routine) => [routine.id, routine]));
  function offered(
    drafts: WorkoutDraft[],
    routines: ReadonlyMap<string, RoutineLayout> | undefined,
    extra: Partial<TodaySessionInput> = {}
  ) {
    return todaySession(
      input({
        profile: liftDay,
        programState: plan,
        inFlight: { drafts, run: null, routines },
        ...extra,
      })
    );
  }

  it("gives it a strip of its own, named as the routine, whose Resume opens its page", () => {
    const session = offered([routineDraft(ARMS)], routinesNow(ARMS));
    expect(session.inProgressElsewhere).toEqual([
      {
        sport: "lift",
        name: "Arms",
        sets: 1,
        totalSets: 3,
        elapsedSeconds: 640,
        resumeTarget: "/routine/r1?resume=1",
      },
    ]);
    // Today's own card still offers its Start.
    expect(session.lift).toMatchObject({ index: 0, name: "Push" });
    expect(session.lift?.inProgress).toBeUndefined();
  });

  it("is offered to someone with no programme too", () => {
    const session = offered([routineDraft(ARMS)], routinesNow(ARMS), {
      profile: profileWith({}),
      programState: null,
    });
    expect(session.inProgressElsewhere).toEqual([
      expect.objectContaining({ name: "Arms" }),
    ]);
  });

  it("offers nothing Resume could not open: a routine deleted, renamed, or with an exercise or a set count changed", () => {
    // The control: as kept, it is offered.
    expect(
      offered([routineDraft(ARMS)], routinesNow(ARMS)).inProgressElsewhere
    ).toHaveLength(1);
    for (const now of [
      // Deleted since, or not read yet.
      routinesNow(),
      undefined,
      routinesNow({ ...ARMS, name: "Arms day" }),
      routinesNow({ ...ARMS, exercises: [{ ...CURL, setCount: 4 }] }),
      routinesNow({
        ...ARMS,
        exercises: [
          CURL,
          { ...CURL, name: "Hammer Curl", exerciseId: "hammer-curl" },
        ],
      }),
      // Another routine's document.
      routinesNow({ ...ARMS, id: "r2" }),
    ])
      expect(offered([routineDraft(ARMS)], now).inProgressElsewhere).toEqual(
        []
      );
    // A finished workout waiting for the server is not under way.
    expect(
      offered(
        [routineDraft(ARMS, { completionPending: true })],
        routinesNow(ARMS)
      ).inProgressElsewhere
    ).toEqual([]);
  });

  it("offers the newer of a routine's workout and a programme day's", () => {
    const routine = routineDraft(ARMS, { savedAt: 2_000 });
    const newerRoutine = offered(
      [draftFor(plan, liftDay, 0, { savedAt: 1_000 }), routine],
      routinesNow(ARMS)
    );
    expect(newerRoutine.inProgressElsewhere).toEqual([
      expect.objectContaining({ name: "Arms" }),
    ]);
    expect(newerRoutine.lift?.inProgress).toBeUndefined();

    const newerDay = offered(
      [draftFor(plan, liftDay, 0, { savedAt: 3_000 }), routine],
      routinesNow(ARMS)
    );
    expect(newerDay.lift?.inProgress).toMatchObject({
      resumeTarget: "/program?day=0&resume=1",
    });
    expect(newerDay.inProgressElsewhere).toEqual([]);
  });
});

/* An empty workout under way (Mob1 call 1): one at a time, its draft named
   by its page (`emptyWorkout.ts`), offered back on a strip of its own. */
describe("todaySession — an empty workout under way", () => {
  const liftDay = profileWith({ 3: "lift" });
  const plan = programStateWith({ workouts: [PUSH, PULL, LEGS] });
  const emptyDraft = (extra: Partial<WorkoutDraft> = {}): WorkoutDraft => ({
    dayIndex: EMPTY_WORKOUT_DAY_INDEX,
    dayName: "Workout",
    // An exercise added since it began: the draft holds it, not its name.
    setLogs: [
      [
        { reps: 12, weight: 8, completed: true, type: "working" },
        { reps: 12, weight: 8, completed: false, type: "working" },
      ],
    ],
    exerciseNotes: {},
    elapsedSeconds: 300,
    currentExIndex: 0,
    savedAt: 2_000,
    identity: emptyWorkoutDraftIdentity("s1"),
    completionId: "c3",
    completionCommandId: "c3",
    ...extra,
  });
  const offered = (
    drafts: WorkoutDraft[],
    extra: Partial<TodaySessionInput> = {}
  ) =>
    todaySession(
      input({
        profile: liftDay,
        programState: plan,
        inFlight: { drafts, run: null, routines: new Map() },
        ...extra,
      })
    );

  it("gives it a strip of its own whose Resume opens its page", () => {
    const session = offered([emptyDraft()]);
    expect(session.inProgressElsewhere).toEqual([
      {
        sport: "lift",
        name: "Workout",
        sets: 1,
        totalSets: 2,
        elapsedSeconds: 300,
        resumeTarget: "/empty-workout?session=s1&resume=1",
      },
    ]);
    // Today's planned day is untouched: its card still offers Start.
    expect(session.lift).toMatchObject({ index: 0, name: "Push" });
    expect(session.lift?.inProgress).toBeUndefined();
  });

  it("is offered to someone with no programme, and not once it is saved", () => {
    expect(
      offered([emptyDraft()], { profile: profileWith({}), programState: null })
        .inProgressElsewhere
    ).toEqual([expect.objectContaining({ name: "Workout" })]);
    expect(
      offered([emptyDraft({ completionPending: true })]).inProgressElsewhere
    ).toEqual([]);
  });
});

/* The next session, for the week's line under Home's hero ("Long run
   tomorrow"): looked for in the six days after today, whatever today is,
   and named as the rest day's card names tomorrow's. */
describe("the next session after today", () => {
  it("names tomorrow's run on a lifting day", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 3: "lift", 4: "run" }),
        programState: programStateWith({
          workouts: [PUSH, PULL],
          runDays: [runDay(THURSDAY)],
        }),
      })
    );
    expect(session.lift?.workout).toBeTruthy();
    expect(session.next).toEqual({
      label: "Easy 30",
      target: `/program?tab=run&rday=${THURSDAY}`,
      dateKey: THURSDAY,
      daysAhead: 1,
      sport: "run",
    });
  });

  it("names the lift after today's, as Train's order will have it", () => {
    // Wednesday lifts and Friday lifts: Friday's is the one after today's.
    const session = todaySession(
      input({
        profile: profileWith({ 3: "lift", 5: "lift" }),
        programState: programStateWith({ workouts: [PUSH, PULL, LEGS] }),
      })
    );
    expect(session.next?.daysAhead).toBe(2);
    expect(session.next?.dateKey).toBe(FRIDAY);
    expect(session.next?.sport).toBe("lift");
    expect(session.next?.label).toBeTruthy();
    expect(session.next?.label).not.toBe(session.lift?.name);
  });

  it("looks up to six days ahead, so it never names today's weekday", () => {
    const programState = programStateWith({ workouts: [PUSH] });
    // Tuesday is six days after a Wednesday: named.
    const tuesday = todaySession(
      input({ profile: profileWith({ 2: "lift" }), programState })
    );
    expect(tuesday.next?.daysAhead).toBe(6);
    expect(tuesday.next?.dateKey).toBe("2026-10-06");
    // Next Wednesday is seven: not looked for.
    const wednesday = todaySession(
      input({ profile: profileWith({ 3: "lift" }), programState })
    );
    expect(wednesday.next).toBeNull();
  });

  it("is the same answer on a rest day as the rest card's tomorrow", () => {
    const session = todaySession(
      input({
        profile: profileWith({ 4: "lift" }),
        programState: programStateWith({ workouts: [PUSH] }),
      })
    );
    expect(session.next?.daysAhead).toBe(1);
    expect(session.rest).toEqual({
      kind: "rest",
      tomorrow: { label: session.next!.label, target: session.next!.target },
    });
  });
});

describe("while something hurts, or the person is ill (D2)", () => {
  // Lifts on Monday and Thursday, runs on Wednesday and Friday; a plan with
  // no race date.
  const profile = profileWith(
    { 1: "lift", 3: "run", 4: "lift", 5: "run" },
    { runMode: "freeform" }
  );
  const plan = (pause: object | null, runDays: object[] = []) =>
    programStateWith({
      workouts: [PUSH, PULL],
      runDays,
      runPlan: {
        mode: "rolling",
        rollingGoal: "keep_fit",
        ...(pause ? { pause } : {}),
      },
    });
  const off = { kind: "stopped", since: MONDAY, askedWeek: MONDAY };

  it("holds no run on a run day whose runs are off, and names none ahead", () => {
    const session = todaySession(input({ profile, programState: plan(off) }));
    expect(session.type).toBe("rest");
    expect(session.run).toBeNull();
    // Thursday's lift, not Friday's run or next Wednesday's.
    expect(session.next).toMatchObject({ daysAhead: 1, sport: "lift" });
    const friday = todaySession(
      input({
        today: FRIDAY,
        profile: profileWith({ 3: "run", 5: "run" }, { runMode: "freeform" }),
        programState: plan(off),
      })
    );
    expect(friday.next).toBeNull();
    expect(session.pause).toEqual({
      title: "Your runs are off",
      body: "Running comes back when you say so.",
      off: true,
      target: "/program?tab=run&adjust=1",
      action: "How is it?",
    });
  });

  it("keeps the easy run of an eased week, and says so", () => {
    const session = todaySession(
      input({
        profile,
        programState: plan({ ...off, kind: "sore" }, [runDay(WEDNESDAY)]),
      })
    );
    expect(session.type).toBe("run");
    expect(session.pause).toMatchObject({
      title: "Easy running for now",
      off: false,
    });
  });

  it("says nothing with no pause, or no plan of runs to pause", () => {
    expect(
      todaySession(input({ profile, programState: plan(null) })).pause
    ).toBeNull();
    expect(
      todaySession(
        input({
          profile,
          programState: programStateWith({ runPlan: { pause: off } }),
        })
      ).pause
    ).toBeNull();
  });
});
