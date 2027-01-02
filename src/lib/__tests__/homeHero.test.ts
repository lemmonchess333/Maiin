import { describe, expect, it } from "vitest";
import {
  FIRST_BODYWEIGHT_STEP,
  FIRST_LIFT_STEP,
  FIRST_WEIGHT_NOTE,
  focusPhrase,
  freeRunHeroLine,
  heroIsFreeRun,
  heroKicker,
  heroLead,
  heroLeadExercise,
  liftCardNote,
  liftHeroLine,
  nextSessionLine,
  planPosition,
  runHeroLine,
  runHeroRepeats,
  runHeroTitle,
  weekSessions,
  type HeroExercise,
} from "../homeHero";
import type { LighterThan } from "@/features/program/fullLoad";
import type { LastSet } from "@/features/program/lastSets";
import {
  liftTargets,
  runStartTarget,
  type TodayLift,
  type TodayRun,
  type TodaySession,
} from "../todaySession";
import { sessionLeadArt } from "../formArtCutouts";
import { liftPlanWeek } from "../liftWeekLabel";
import { RUN_TEMPLATES } from "../workoutTemplates";
import type { ProgramState } from "@/features/program/programTypes";
import { lbToKg } from "@/lib/weightUnits";

/**
 * Home's hero, decided without the page. Every date is a key passed in;
 * the module reads no clock. 27 September 2026 is a Sunday.
 */
const TODAY = "2026-09-27";

const WORKOUT = {
  dayName: "Pull A",
  dayType: "pull",
  exercises: [],
  completed: false,
} as unknown as NonNullable<TodayLift["workout"]>;

function lift(extra: Partial<TodayLift> = {}): TodayLift {
  return {
    workout: WORKOUT,
    index: 0,
    ...liftTargets(0),
    isStartable: true,
    status: "planned",
    muscleGroups: "",
    ...extra,
  };
}

function run(extra: Partial<TodayRun> = {}): TodayRun {
  return {
    runDay: null,
    startTarget: runStartTarget(null),
    completed: false,
    isFirst: false,
    dose: null,
    ...extra,
  };
}

function day(extra: Partial<TodaySession>): TodaySession {
  return {
    type: "rest",
    restContext: {},
    lift: null,
    run: null,
    rest: null,
    ...extra,
  };
}

const template = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;

describe("which session the hero draws", () => {
  it("the lift on a day with both, the run when running is the aim", () => {
    const both = day({ type: "both", lift: lift(), run: run() });
    expect(heroLead(both)).toBe("lift");
    expect(heroLead({ ...both, runFirst: true })).toBe("run");
  });

  it("the one still to do, once the other of the two is done", () => {
    const liftDone = day({
      type: "both",
      lift: lift({ status: "completed" }),
      run: run(),
    });
    expect(heroLead(liftDone)).toBe("run");
    // A skipped lift is never the day's: the week lays the next one there
    // (TrainWk1 step 2), so the card has no skipped lift to lead with.
    const runDone = day({
      type: "both",
      lift: lift(),
      run: run({ completed: true }),
      runFirst: true,
    });
    expect(heroLead(runDone)).toBe("lift");
    // Both done, or both to do: the aim's order.
    const bothDone = day({
      type: "both",
      lift: lift({ status: "completed" }),
      run: run({ completed: true }),
    });
    expect(heroLead(bothDone)).toBe("lift");
    expect(heroLead({ ...bothDone, runFirst: true })).toBe("run");
  });

  it("the run when the lifting day has no workout to draw", () => {
    expect(
      heroLead(day({ type: "both", lift: lift({ workout: null }), run: run() }))
    ).toBe("run");
    expect(heroLead(day({ type: "lift", lift: lift({ workout: null }) }))).toBe(
      null
    );
  });

  it("a rest day's offer by its kind", () => {
    expect(heroLead(day({ rest: { kind: "rest", tomorrow: null } }))).toBe(
      "rest"
    );
    expect(heroLead(day({ rest: { kind: "first-meal" } }))).toBe("first-meal");
    expect(
      heroLead(
        day({
          rest: { kind: "free-run", startTarget: runStartTarget(null) },
        })
      )
    ).toBe("run");
    expect(
      heroLead(
        day({
          rest: {
            kind: "first-workout",
            workout: WORKOUT,
            index: 0,
            ...liftTargets(0),
          },
        })
      )
    ).toBe("lift");
  });
});

describe("the plan's position, beside the date", () => {
  it("a training block's week", () => {
    const state = {
      weekNumber: 9,
      trainingBlock: { startDate: "2026-09-07", durationWeeks: 12 },
    } as unknown as ProgramState;
    expect(planPosition(state, TODAY)).toBe("Week 3 of 12");
    expect(liftPlanWeek(state, TODAY)).toMatchObject({ week: 3, weeks: 12 });
  });

  it("a race plan's week", () => {
    const state = {
      runPlan: {
        mode: "race_prep",
        currentWeek: 8,
        totalWeeks: 12,
        raceGoal: { distance: "half", targetDate: "2026-11-29" },
      },
    } as unknown as ProgramState;
    expect(planPosition(state, TODAY)).toBe("Week 9 of 12");
    // The week Train's lifting counts during the race plan, so the two
    // screens say one number.
    const lifting = liftPlanWeek(state, TODAY);
    expect(lifting).not.toBeNull();
    expect(planPosition(state, TODAY)).toBe(
      `Week ${lifting!.week} of ${lifting!.weeks}`
    );
  });

  it("nothing for a plan with no length, or no plan", () => {
    // "Week 7" alone says nothing about where the plan ends.
    expect(
      planPosition({ weekNumber: 7 } as unknown as ProgramState, TODAY)
    ).toBeNull();
    expect(planPosition(null, TODAY)).toBeNull();
  });

  it("nothing once race day has passed with no recovery", () => {
    const state = {
      runPlan: {
        mode: "race_prep",
        currentWeek: 11,
        totalWeeks: 12,
        raceGoal: { distance: "half", targetDate: "2026-09-20" },
      },
    } as unknown as ProgramState;
    expect(planPosition(state, TODAY)).toBeNull();
  });
});

describe("the kicker beside the date", () => {
  it("is the plan's position on an ordinary day", () => {
    expect(
      heroKicker(day({ type: "lift", lift: lift() }), "Week 9 of 12")
    ).toBe("Week 9 of 12");
    expect(heroKicker(day({ type: "lift", lift: lift() }), null)).toBeNull();
  });

  it("names a new person's first session in its place", () => {
    const firstWorkout = day({
      rest: {
        kind: "first-workout",
        workout: WORKOUT,
        index: 0,
        ...liftTargets(0),
      },
    });
    expect(heroKicker(firstWorkout, "Week 1 of 8")).toBe("Your first workout");
    expect(
      heroKicker(day({ type: "run", run: run({ isFirst: true }) }), null)
    ).toBe("Your first run");
  });

  it("never calls a lifting day's workout the first (ADR-0002)", () => {
    // Only the run's first is named: a lift's is the rotation's call, and
    // Home resolves it by weekday.
    expect(
      heroKicker(
        day({ type: "both", lift: lift(), run: run({ isFirst: true }) }),
        null
      )
    ).toBeNull();
  });

  it("tells a free runner the day's run is theirs to place", () => {
    expect(
      heroKicker(
        day({
          rest: { kind: "free-run", startTarget: runStartTarget(null) },
        }),
        "Week 2 of 8"
      )
    ).toBe("Run when it suits you");
  });

  it("does not say so once today's run is done", () => {
    expect(
      heroKicker(
        day({
          rest: {
            kind: "free-run",
            startTarget: runStartTarget(null),
            done: { target: "/run/r1", distanceM: 7900, duration: 2760 },
          },
        }),
        null
      )
    ).toBeNull();
  });
});

describe("the lift line: today's lead lift against last time", () => {
  const row = (extra: Partial<HeroExercise> = {}): HeroExercise => ({
    name: "Barbell row",
    exerciseId: "barbell-row",
    sets: 3,
    reps: 8,
    weight: 35,
    ...extra,
  });
  /** Last time's counted sets by exercise, as Train's "Last:" line reads
   *  them (`lastSetsBySlot`). */
  const lastOf =
    (byId: Record<string, LastSet[]>) =>
    (ex: { exerciseId?: string }): LastSet[] | undefined =>
      byId[ex.exerciseId ?? ""];
  const sets = (weightKg: number, ...reps: number[]): LastSet[] =>
    reps.map((r) => ({ weightKg, reps: r }));
  const rowedAt = lastOf({ "barbell-row": sets(32.5, 8, 8, 8) });
  const never = lastOf({});

  it("says how much heavier, in the lifter's unit", () => {
    expect(liftHeroLine([row()], "kg", rowedAt)).toEqual({
      title: "Barbell row 35 kg × 8",
      detail: "2.5 kg more than last time",
      mark: "up",
    });
    expect(liftHeroLine([row()], "lbs", rowedAt)).toEqual({
      title: "Barbell row 75 lb × 8",
      detail: "5 lb more than last time",
      mark: "up",
    });
  });

  it("reads a kg plan in lb as weights the plates make, and compares those", () => {
    /* Lifting weight changed to lb in Settings: Home said "170.9 lb" where
       Train's row, and the workout, said 170. */
    const inLb = (weight: number, last: number, smallPlates?: boolean) => {
      const line = liftHeroLine(
        [row({ weight })],
        "lbs",
        lastOf({ "barbell-row": sets(last, 8) }),
        smallPlates
      );
      return [line?.title, line?.detail];
    };
    expect(inLb(77.5, 75)).toEqual([
      "Barbell row 170 lb × 8",
      "5 lb more than last time",
    ]);
    // Held at the weight it was: no step, whatever the rounding does to it.
    expect(inLb(77.5, 77.5)[1]).toBe("Same as last time");
    expect(inLb(10, 10)).toEqual([
      "Barbell row 20 lb × 8",
      "Same as last time",
    ]);
    // Then lifted at what it said, 170 lb.
    expect(inLb(77.5, lbToKg(170))[1]).toBe("Same as last time");
    expect(inLb(78, 75, true)).toEqual([
      "Barbell row 172.5 lb × 8",
      "7.5 lb more than last time",
    ]);
    // A weight lifted in lb is what it was, though no plates make it.
    expect(inLb(lbToKg(75), lbToKg(72))[1]).toBe("3 lb more than last time");
    // A kettlebell keeps the name on the bell.
    expect(
      liftHeroLine(
        [row({ exerciseId: "kettlebell-swing", name: "Swing", weight: 16 })],
        "lbs",
        never
      )?.title
    ).toBe("Swing 35 lb × 8");
  });

  it("calls no gain what a race's light week gave back", () => {
    /* Eight days after a marathon: "42.5 kg more than last time". */
    const after = (
      weight: number,
      last: number,
      own: Partial<LighterThan> = {},
      reps = 8
    ) =>
      liftHeroLine(
        [row({ weight, reps })],
        "kg",
        lastOf({
          "barbell-row": sets(last, 8, 8, 8).map((set) => ({
            ...set,
            lighterThan: { weightKg: 105, reps: 8, ...own },
          })),
        })
      );
    expect(after(95, 52.5)).toMatchObject({
      detail: "Climbing back to 105 kg",
      mark: "up",
    });
    expect(after(105, 52.5)).toMatchObject({
      detail: "Back at your usual weight",
      mark: "same",
    });
    // At other reps, 95 kg can be as much as 105 was.
    expect(after(95, 52.5, {}, 12)).toMatchObject({
      detail: "Last time was a lighter session",
      mark: "same",
    });
    // On the way up each step is one, and lighter is still said plainly.
    expect(after(97.5, 95, { climbing: true })).toMatchObject({
      detail: "2.5 kg more than last time",
      mark: "up",
    });
    expect(after(52.5, 95, { climbing: true })).toMatchObject({
      detail: "42.5 kg less than last time",
      mark: "down",
    });
  });

  it("says a lighter weight plainly", () => {
    expect(
      liftHeroLine(
        [row({ weight: 30 })],
        "kg",
        lastOf({ "barbell-row": sets(35, 8, 7, 6) })
      )
    ).toMatchObject({ detail: "5 kg less than last time", mark: "down" });
  });

  it("says a weight the plan has down on purpose is planned", () => {
    const line = (weight: number, preDeloadWeight: number) =>
      liftHeroLine(
        [{ ...row({ weight }), preDeloadWeight }],
        "kg",
        lastOf({ "barbell-row": sets(105, 8, 8, 6) })
      );
    expect(line(52.5, 105)).toMatchObject({
      detail: "52.5 kg less than last time, as planned",
      mark: "down",
    });
    // A record left at the lift's own weight holds nothing down.
    expect(line(95, 95)).toMatchObject({
      detail: "10 kg less than last time",
    });
    expect(line(107.5, 110)).toMatchObject({
      detail: "2.5 kg more than last time",
    });
  });

  it("says a leg lift is light for the long run on the same day, with a last time or none", () => {
    const line = (
      last: Parameters<typeof liftHeroLine>[2],
      over: Partial<HeroExercise> = { preDeloadWeight: 105 }
    ) =>
      liftHeroLine(
        [{ ...row({ weight: 52.5 }), ...over }],
        "kg",
        last,
        false,
        true
      );
    const light = { detail: "Lighter for today’s long run", mark: "down" };
    expect(line(lastOf({ "barbell-row": sets(105, 8, 8, 6) }))).toMatchObject(
      light
    );
    expect(line(lastOf({}))).toMatchObject(light);
    // A lift that kept its weight has its usual line.
    expect(line(lastOf({}), {})).toMatchObject({ detail: FIRST_WEIGHT_NOTE });
  });

  it("is the last time Train's row lists, not the plan's own record", () => {
    /* The owner's Pull A (23 Nov 2026): Train's row read "Last: 60 kg ×
       10, 10" while the hero said "7.5 kg less than last time", against
       the 42.5 kg the plan last recorded for the slot. Both name one last
       time: the saved session's sets. */
    const pullA = {
      ...row({ weight: 35 }),
      lastPerformance: { sets: 3, reps: 8, weight: 42.5, completed: true },
    };
    expect(
      liftHeroLine([pullA], "kg", lastOf({ "barbell-row": sets(60, 10, 10) }))
    ).toEqual({
      title: "Barbell row 35 kg × 8",
      detail: "25 kg less than last time",
      mark: "down",
    });
    // With no saved session it has no last time, whatever the plan holds.
    expect(liftHeroLine([pullA], "kg", never)).toMatchObject({
      title: "Barbell row 35 kg × 8",
      detail: FIRST_WEIGHT_NOTE,
    });
  });

  it("reads the slot the lift fills", () => {
    const slots: Record<string, LastSet[]> = {
      heavy: sets(100, 5, 5),
      light: sets(70, 9, 9),
    };
    const bySlot = (ex: { instanceId?: string }) => slots[ex.instanceId ?? ""];
    expect(
      liftHeroLine(
        [
          row({
            name: "Squat",
            exerciseId: "squat",
            instanceId: "light",
            weight: 72.5,
            reps: 9,
          }),
        ],
        "kg",
        bySlot
      )?.detail
    ).toBe("2.5 kg more than last time");
  });

  it("compares the reps at the same weight", () => {
    const at = (reps: number, ...lastReps: number[]) =>
      liftHeroLine(
        [row({ reps, weight: 35 })],
        "kg",
        lastOf({ "barbell-row": sets(35, ...lastReps) })
      );
    expect(at(9, 8, 8, 8)).toMatchObject({
      detail: "1 rep more than last time",
      mark: "up",
    });
    expect(at(8, 10, 10)).toMatchObject({
      detail: "2 reps fewer than last time",
      mark: "down",
    });
    expect(at(8, 8, 8, 8)).toMatchObject({
      detail: "Same as last time",
      mark: "same",
    });
  });

  it("counts a bodyweight lift's reps and a hold's seconds", () => {
    expect(
      liftHeroLine(
        [row({ name: "Pull-up", exerciseId: "pull-up", weight: 0, reps: 7 })],
        "kg",
        lastOf({ "pull-up": sets(0, 6, 6, 6) })
      )
    ).toEqual({
      title: "Pull-up × 7",
      detail: "1 rep more than last time",
      mark: "up",
    });
    expect(
      liftHeroLine(
        [
          row({
            name: "Plank",
            exerciseId: "plank",
            weight: 0,
            reps: 40,
            repUnit: "seconds",
          }),
        ],
        "kg",
        lastOf({ plank: sets(0, 30, 30, 30) })
      )
    ).toEqual({
      title: "Plank 40 s",
      detail: "10 s longer than last time",
      mark: "up",
    });
  });

  it("with no last time, the plan's own weight, said to be a start", () => {
    /* A new account's Home told it to "Pick a weight" over a row that read
       "Barbell Squat · 90 kg" (audit, 23 December 2026). */
    const squat = row({
      name: "Barbell Squat",
      exerciseId: "squat",
      weight: 90,
      reps: 6,
    });
    expect(liftHeroLine([squat], "kg", never)).toEqual({
      title: "Barbell Squat 90 kg × 6",
      detail: FIRST_WEIGHT_NOTE,
      mark: "lift",
    });
    expect(FIRST_WEIGHT_NOTE).toBe(
      "A starting weight. Change it if it feels off."
    );
  });

  it("with no last time and no weight, the day's size and what to do", () => {
    expect(
      liftHeroLine(
        [
          row({ weight: 0 }),
          row({ name: "Lat pulldown", sets: 3 }),
          row({ name: "Curl", sets: 2 }),
        ],
        "kg",
        never
      )
    ).toEqual({
      title: "3 exercises · 8 sets",
      detail: FIRST_LIFT_STEP,
      mark: "lift",
    });
    expect(FIRST_LIFT_STEP).toBe(
      "Pick a weight you could lift 3 more times than the reps ask."
    );
    expect(liftHeroLine([], "kg", never)).toBeNull();
  });

  it("with nothing to load, asks for the reps in reserve, not a weight", () => {
    // A no-equipment day: push-ups, the inverted row, a pike push-up.
    const bodyweight = (name: string, exerciseId: string) =>
      row({ name, exerciseId, weight: 0 });
    const day = [
      bodyweight("Push-Ups", "push-ups"),
      bodyweight("Inverted Row", "inverted-row"),
      bodyweight("Pike Push-Up", "pike-push-up"),
    ];
    expect(liftHeroLine(day, "kg", never)?.detail).toBe(FIRST_BODYWEIGHT_STEP);
    expect(FIRST_BODYWEIGHT_STEP).toBe(
      "Stop each set when you could do 3 more reps."
    );
    // One lift with a weight to pick, and the step is the weight's.
    const curl = row({ name: "Curl", exerciseId: "barbell-curl", weight: 0 });
    expect(liftHeroLine([...day, curl], "kg", never)?.detail).toBe(
      FIRST_LIFT_STEP
    );
    // The plan has set it: nothing to pick, whichever lift leads.
    expect(
      liftHeroLine([...day, { ...curl, weight: 20 }], "kg", never)?.detail
    ).toBe(FIRST_BODYWEIGHT_STEP);
  });

  it("is about the lift the picture shows", () => {
    const exercises: HeroExercise[] = [
      { name: "No art", exerciseId: "not-a-real-exercise" },
      row(),
    ];
    const art = sessionLeadArt(exercises);
    expect(heroLeadExercise(exercises)?.name).toBe(
      art?.exerciseName ?? "No art"
    );
    expect(heroLeadExercise([{ name: "Only one" }])?.name).toBe("Only one");
  });

  it("is about the day's main lift when an accessory is drawn first", () => {
    const pullA: HeroExercise[] = [
      { name: "Straight-Arm Pulldown", exerciseId: "straight-arm-pulldown" },
      row(),
    ];
    expect(heroLeadExercise(pullA)?.exerciseId).toBe("barbell-row");
    expect(sessionLeadArt(pullA)?.exerciseName).toBe(
      heroLeadExercise(pullA)?.name
    );
  });

  describe("what Train's card says above the list", () => {
    const note = (row: HeroExercise, last: LastSet[] | undefined) =>
      liftCardNote([row], "kg", () => last);
    const lighter = (weightKg: number, own: Partial<LighterThan> = {}) =>
      sets(weightKg, 8, 8, 8).map((set) => ({
        ...set,
        lighterThan: { weightKg: 105, reps: 8, ...own },
      }));

    it("a first session's step, without the weight the list's first row has", () => {
      expect(note(row(), undefined)).toBe(FIRST_WEIGHT_NOTE);
      expect(note(row({ weight: 0 }), undefined)).toBe(FIRST_LIFT_STEP);
    });

    it.each([
      ["Back at your usual weight", row({ weight: 105 })],
      ["Climbing back to 105 kg", row({ weight: 95 })],
      ["Last time was a lighter session", row({ weight: 95, reps: 12 })],
    ])("why the weight goes back up: %s", (words, lift) => {
      expect(note(lift, lighter(52.5))).toBe(words);
    });

    it("nothing the row shows by itself: more, less or the same as last time", () => {
      expect(note(row(), sets(32.5, 8, 8))).toBeNull();
      expect(note(row(), sets(40, 8, 8))).toBeNull();
      expect(note(row(), sets(35, 8, 8))).toBeNull();
      expect(
        note(row({ weight: 97.5 }), lighter(95, { climbing: true }))
      ).toBeNull();
      expect(liftCardNote([], "kg", never)).toBeNull();
    });

    it("is about the first row, where the person has moved another lift there", () => {
      const press = row({ name: "Leg press", exerciseId: "leg-press" });
      const lastOfPress = lastOf({ "leg-press": sets(35, 8, 8) });
      expect(liftCardNote([press, row()], "kg", lastOfPress)).toBeNull();
      expect(liftCardNote([row(), press], "kg", lastOfPress)).toBe(
        FIRST_WEIGHT_NOTE
      );
    });
  });
});

describe("the run line: the run in its own numbers", () => {
  it("an interval session's repeats and the rest between", () => {
    const intervals = RUN_TEMPLATES.find((t) => t.type === "intervals")!;
    const line = runHeroLine(intervals, null, "km");
    expect(line?.title).toMatch(/^\d+ × /);
    expect(line?.detail).toMatch(/ easy between$/);
    expect(line?.mark).toBe("run");
  });

  it("a tempo's minutes at effort", () => {
    expect(runHeroLine(template("tempo_20"), null, "km")).toEqual({
      title: expect.stringMatching(/^\d+ min comfortably hard$/),
      detail: "An easy warm-up and cool-down",
      mark: "run",
    });
  });

  it("the first hard session back goes by feel (F3)", () => {
    expect(runHeroLine(template("tempo_20"), null, "km", true)).toMatchObject({
      title: expect.stringMatching(/^\d+ min comfortably hard$/),
      detail: "First harder run back. Go by feel.",
    });
  });

  it("an easy run's pace, only from a confirmed benchmark", () => {
    const easy = template("easy_30");
    expect(runHeroLine(easy, 370, "km")).toEqual({
      title: "About 6:10 /km",
      detail: "Your confirmed easy pace",
      mark: "run",
    });
    expect(runHeroLine(easy, null, "km")).toBeNull();
    expect(runHeroLine(null, 370, "km")).toBeNull();
  });

  it("a run-walk's runs", () => {
    const runWalk = template("run_walk_1");
    expect(runHeroLine(runWalk, null, "km")?.title).toMatch(/running|runs/);
  });
});

describe("a free run, with no planned run to describe", () => {
  it("is the free runner's rest-day offer, or a run day with nothing written", () => {
    expect(
      heroIsFreeRun(
        day({ rest: { kind: "free-run", startTarget: runStartTarget(null) } })
      )
    ).toBe(true);
    expect(heroIsFreeRun(day({ type: "run", run: run({ name: null }) }))).toBe(
      true
    );
  });

  it("is not a planned run, nor a run under a lift that leads", () => {
    expect(
      heroIsFreeRun(day({ type: "run", run: run({ name: "Easy 30" }) }))
    ).toBe(false);
    expect(
      heroIsFreeRun(
        day({ type: "both", lift: lift(), run: run({ name: null }) })
      )
    ).toBe(false);
    expect(heroIsFreeRun(day({ rest: { kind: "rest", tomorrow: null } }))).toBe(
      false
    );
  });
});

describe("the free run line: this week's distance against last week's", () => {
  // TODAY is Sunday 27 September: this week runs from Monday the 21st,
  // last week from the 14th to the 20th.
  const run = (day: string, distance: number) => ({
    day,
    distance,
    duration: Math.round(distance * 0.33),
  });
  const runs = [
    run("2026-09-12", 9_000), // the week before: not counted
    run("2026-09-15", 10_000),
    run("2026-09-19", 8_200),
    run("2026-09-22", 5_000),
    run("2026-09-26", 7_400),
  ];

  it("counts the runs that count, as every week count does", () => {
    // A run flagged invalid and one saved anyway count nowhere
    // (`weekDone`, trainingWeek.ts).
    expect(
      freeRunHeroLine({
        runs: [
          run("2026-09-22", 5_000),
          { ...run("2026-09-23", 20_000), isInvalid: true },
          { ...run("2026-09-24", 20_000), savedAnyway: true },
        ],
        todayKey: TODAY,
        unit: "km",
        first: false,
      })
    ).toEqual({
      title: "5.0 km this week",
      detail: "1 run so far",
      mark: "run",
    });
  });

  it("gives this week's distance and last week's beside it", () => {
    expect(
      freeRunHeroLine({ runs, todayKey: TODAY, unit: "km", first: false })
    ).toEqual({
      title: "12.4 km this week",
      detail: "18.2 km last week",
      mark: "run",
    });
  });

  it("draws an empty week at zero, against last week", () => {
    expect(
      freeRunHeroLine({
        runs: runs.filter((r) => r.day < "2026-09-21"),
        todayKey: TODAY,
        unit: "km",
        first: false,
      })
    ).toEqual({
      title: "0 km this week",
      detail: "18.2 km last week",
      mark: "run",
    });
  });

  it("counts the runs when last week had none to compare with", () => {
    expect(
      freeRunHeroLine({
        runs: runs.filter((r) => r.day >= "2026-09-21"),
        todayKey: TODAY,
        unit: "km",
        first: false,
      })
    ).toEqual({
      title: "12.4 km this week",
      detail: "2 runs so far",
      mark: "run",
    });
    expect(
      freeRunHeroLine({
        runs: [run("2026-09-27", 5_000)],
        todayKey: TODAY,
        unit: "km",
        first: false,
      })?.detail
    ).toBe("1 run so far");
  });

  it("is a first step, with the week at zero, before the first run", () => {
    expect(
      freeRunHeroLine({ runs: [], todayKey: TODAY, unit: "km", first: true })
    ).toEqual({
      title: "0 km this week",
      detail: "Finish your first run and it counts here",
      mark: "run",
    });
    // Back after a fortnight away: the same step, without "first".
    expect(
      freeRunHeroLine({
        runs: [run("2026-09-12", 9_000)],
        todayKey: TODAY,
        unit: "km",
        first: false,
      })?.detail
    ).toBe("Finish a run and it counts here");
  });

  it("asks for no run beside one just done with no distance typed in", () => {
    const input = { todayKey: TODAY, unit: "km" as const, first: false };
    const treadmill = run(TODAY, 0);
    expect(
      freeRunHeroLine({ ...input, runs: [treadmill], doneToday: true })
    ).toBeNull();
    // Last week's distance is still worth having beside it.
    expect(
      freeRunHeroLine({
        ...input,
        runs: [run("2026-09-15", 9_000), treadmill],
        doneToday: true,
      })
    ).toMatchObject({ title: "0 km this week", detail: "9.0 km last week" });
  });

  it("speaks the reader's unit", () => {
    expect(
      freeRunHeroLine({
        runs: [run("2026-09-22", 8_046.72)],
        todayKey: TODAY,
        unit: "mi",
        first: false,
      })?.title
    ).toBe("5.0 mi this week");
  });

  it("says nothing while the runs are read", () => {
    expect(
      freeRunHeroLine({ runs: null, todayKey: TODAY, unit: "km", first: false })
    ).toBeNull();
  });
});

describe("the muscles as words", () => {
  it("joins two with and, three with commas, and says when there are more", () => {
    expect(focusPhrase("Back · Biceps")).toBe("Back and biceps");
    expect(focusPhrase("Chest · Back · Shoulders")).toBe(
      "Chest, back and shoulders"
    );
    expect(focusPhrase("Back · Shoulders · Legs + more")).toBe(
      "Back, shoulders, legs and more"
    );
    expect(focusPhrase("Legs")).toBe("Legs");
    expect(focusPhrase("")).toBe("");
  });
});

describe("the week's sessions", () => {
  it("done out of planned, lifts and runs together", () => {
    expect(
      weekSessions({
        lifts: { done: 2, planned: 3 },
        runs: { done: 2, planned: 3 },
      })
    ).toEqual({ done: 4, of: 6, extra: { lifts: 0, runs: 0 } });
  });

  it("keeps the planned total fixed and reports unplanned work as extra", () => {
    // A lifting plan, with a free run done beside it: 1 of 3 · +1 run,
    // instead of raising the plan total to 2 of 4.
    expect(
      weekSessions({
        lifts: { done: 1, planned: 3 },
        runs: { done: 1, planned: null },
      })
    ).toEqual({ done: 1, of: 3, extra: { lifts: 0, runs: 1 } });
    // Completing more planned lifts than scheduled also counts the surplus as extra.
    expect(
      weekSessions({
        lifts: { done: 4, planned: 3 },
        runs: { done: 0, planned: null },
      })
    ).toEqual({ done: 3, of: 3, extra: { lifts: 1, runs: 0 } });
  });

  it("leaves a free runner's runs to the line that always lists them", () => {
    const counts = {
      lifts: { done: 1, planned: 3 },
      runs: { done: 2, planned: null },
    };
    expect(weekSessions(counts, true).extra).toEqual({ lifts: 0, runs: 0 });
    // With run days planned, what is past them is still an extra.
    expect(
      weekSessions({ ...counts, runs: { done: 4, planned: 3 } }, true).extra
    ).toEqual({ lifts: 0, runs: 1 });
  });

  it("is a count alone for a week that plans nothing", () => {
    expect(
      weekSessions({
        lifts: { done: 0, planned: null },
        runs: { done: 2, planned: null },
      })
    ).toEqual({ done: 2, of: null, extra: { lifts: 0, runs: 0 } });
  });
});

describe("the next session beside the week", () => {
  const lifting = day({ type: "lift", lift: lift() });

  it("tomorrow, or the weekday", () => {
    expect(
      nextSessionLine(
        { label: "Long 6K", target: "", dateKey: "2026-09-28", daysAhead: 1 },
        lifting
      )
    ).toBe("Long 6K tomorrow");
    expect(
      nextSessionLine(
        { label: "Lower A", target: "", dateKey: "2026-10-01", daysAhead: 4 },
        lifting
      )
    ).toBe("Lower A on Thursday");
    expect(nextSessionLine(null, lifting)).toBeNull();
  });

  it("nothing on a rest day whose hero already names it", () => {
    const next = {
      label: "Pull A",
      target: "/program?day=0",
      dateKey: "2026-09-28",
      daysAhead: 1,
    };
    expect(
      nextSessionLine(
        next,
        day({
          rest: {
            kind: "rest",
            tomorrow: { label: "Pull A", target: "/program?day=0" },
          },
        })
      )
    ).toBeNull();
  });

  // A new lifter's first day: the hero offers Full Body A now, whatever
  // the weekday, and the plan lays the same workout on tomorrow.
  it("nothing while the hero offers that same first workout", () => {
    const firstWorkout = day({
      rest: {
        kind: "first-workout",
        workout: {
          dayName: "Full Body A",
          dayType: "full",
          exercises: [],
          completed: false,
        },
        index: 0,
        dayTarget: "/program?day=0",
        startTarget: "/program?day=0&start=1",
        name: "Full Body A",
      },
    });
    expect(
      nextSessionLine(
        {
          label: "Full Body A",
          target: "/program?day=0",
          dateKey: "2026-09-28",
          daysAhead: 1,
        },
        firstWorkout
      )
    ).toBeNull();
    // A run ahead is another session, and is still named.
    expect(
      nextSessionLine(
        { label: "Easy 5K", target: "", dateKey: "2026-09-28", daysAhead: 1 },
        firstWorkout
      )
    ).toBe("Easy 5K tomorrow");
  });
});

describe("an interval run's name on the hero", () => {
  const withRepeats = RUN_TEMPLATES.filter((t) => runHeroRepeats(t));

  it("drops the repeats its line states, and never its kind", () => {
    const title = (name: string) => {
      const t = RUN_TEMPLATES.find((r) => r.name === name)!;
      return runHeroTitle(t, name);
    };
    expect(title("6×1K Intervals")).toBe("Intervals");
    expect(title("4×4 min Intervals")).toBe("Intervals");
    expect(title("8×200m Speed")).toBe("Speed");
    expect(title("Hills 6×60s")).toBe("Hills");
    expect(title("4×1K at 10K pace")).toBe("10K pace");
  });

  it.each(withRepeats.map((t) => [t.name, t] as const))(
    "%s says its repeats once, in the line",
    (name, t) => {
      const title = runHeroTitle(t, name);
      expect(title).toMatch(/^[A-Z0-9]/);
      expect(title).not.toContain("×");
      expect(runHeroLine(t, null, "km")!.title).toMatch(
        new RegExp(`^${runHeroRepeats(t)} × `)
      );
    }
  );

  it("leaves every other run its own name and no shape", () => {
    for (const t of RUN_TEMPLATES.filter((r) => !r.config.intervals)) {
      expect(runHeroRepeats(t)).toBeNull();
      expect(runHeroTitle(t, t.name)).toBe(t.name);
    }
    expect(runHeroTitle(null, "Free run")).toBe("Free run");
  });
});
