import { describe, expect, it } from "vitest";
import { Timestamp } from "firebase/firestore";
import {
  buildTrainingPlanWorkspace,
  weekCountLabel,
} from "../trainingPlanWorkspace";
import { layOutWeek, planLiftOn } from "../layOutWeek";
import { buildWeekRhythm } from "../hybridTrainingPath";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { UserProfile } from "../auth";
import type { Workout } from "../savedWorkouts";
import type { SavedRun } from "../savedRuns";
import type { ClaimState } from "../scheduledRunCompletion";
import type {
  ProgramState,
  ScheduledRunDay,
  WorkoutDay,
} from "@/features/program/programTypes";

const lift = (dayName: string, completed = false): WorkoutDay => ({
  dayName,
  dayType: "lift",
  completed,
  exercises: [],
});

const runDay = (overrides: Partial<ScheduledRunDay> = {}): ScheduledRunDay => ({
  id: "tempo-thu",
  date: "2026-10-29",
  weekKey: "2026-10-26",
  dayIndex: 4,
  templateId: "tempo_20",
  type: "tempo",
  status: "planned",
  ...overrides,
});

const profile = (overrides: Partial<UserProfile> = {}): UserProfile =>
  ({
    uid: "u1",
    displayName: "Example",
    weeklyWorkoutsTarget: 3,
    weeklyRunDaysTarget: 2,
    weekSchedule: [
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "run" },
      { day: 5, type: "lift" },
      { day: 6, type: "rest" },
      { day: 0, type: "rest" },
    ],
    ...overrides,
  }) as UserProfile;

const programme = (overrides: Partial<ProgramState> = {}): ProgramState =>
  ({
    goal: "recomp",
    currentPhase: "base",
    weekNumber: 1,
    splitType: "upper_lower",
    workouts: [lift("Upper A"), lift("Lower A"), lift("Upper B")],
    updatedAt: 0,
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    runDays: [
      runDay({
        id: "easy-tue",
        date: "2026-10-27",
        dayIndex: 2,
        type: "easy",
        templateId: "easy_30",
      }),
      runDay(),
    ],
    ...overrides,
  }) as ProgramState;

const workout = (id: string, date: string, notes: string): Workout => ({
  id,
  date,
  notes,
  exercises: [],
  durationMinutes: 42,
  totalCalories: 0,
  createdAt: Timestamp.fromDate(new Date(2026, 9, 28)),
});

const savedRun = (overrides: Partial<SavedRun> = {}): SavedRun => ({
  id: "saved-run",
  day: "2026-10-29",
  distance: 5000,
  duration: 1800,
  avgPace: 360,
  elevationGain: 0,
  calories: 0,
  activityType: "tempo",
  completedAt: new Date(2026, 9, 29),
  relativeEffort: null,
  savedAtSeconds: 0,
  ...overrides,
});

const claim = (overrides: Partial<ClaimState> = {}): ClaimState => ({
  manualCompleted: false,
  legacyCompleted: false,
  ...overrides,
});

const build = (
  overrides: Partial<Parameters<typeof buildTrainingPlanWorkspace>[0]> = {}
) =>
  buildTrainingPlanWorkspace({
    todayKey: "2026-10-28",
    profile: profile(),
    programState: programme(),
    workouts: [],
    runs: [],
    claimMap: new Map(),
    ...overrides,
  });

describe("training plan workspace", () => {
  it("explains an unavoidable leg session beside a hard run using the workout and saved effort", () => {
    const lower = {
      ...lift("Session B"),
      exercises: [
        { exerciseId: "squat", movementCategory: "knee_dominant", sets: 3 },
      ] as WorkoutDay["exercises"],
    };
    const legs = programme({
      workouts: [lift("Upper", true), lower, lift("Pull")],
    });
    const line = (state: ProgramState, runs: SavedRun[] = []) =>
      buildWeekRhythm(build({ programState: state, runs }).days).spacingInsight;
    expect(line(legs)?.text).toMatch(/Wed.*legs.*Thu/);
    const yesterday = savedRun({ day: "2026-10-27", activityType: "tempo" });
    expect(line(legs, [yesterday])?.text).toMatch(/ran hard yesterday/);
    expect(line(legs, [{ ...yesterday, savedAnyway: true }])?.text).not.toMatch(
      /ran hard yesterday/
    );
    expect(line({ ...legs, raceWeek: "taper" }, [yesterday])?.text).not.toMatch(
      /ran hard yesterday/
    );
    expect(
      line({ ...legs, runDays: [runDay({ userOverride: "easy_30" })] })?.tone
    ).not.toBe("warn");
    expect(line(programme())?.tone).not.toBe("warn");
  });

  it("names a lift to do on the day the week lays it, and leaves a passed day unnamed", () => {
    const result = build({
      programState: programme({
        workouts: [
          // As a finish writes it: the plan's day holds its saved session.
          { ...lift("Upper A", true), completedWorkoutId: "w1" },
          lift("Lower A"),
          lift("Upper B"),
        ],
      }),
      workouts: [workout("w1", "2026-10-28", "Upper A — Programme Week 1")],
    });
    expect(result.weekKey).toBe("2026-10-26");
    expect(result.days.map((d) => d.dayIndex)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(result.nextLift?.dayName).toBe("Lower A");
    expect(result.nextLiftIndex).toBe(1);
    expect(result.days[0].activities).toMatchObject([
      { title: "Lift day", completed: false },
    ]);
    expect(result.days[2].activities).toMatchObject([
      { title: "Upper A", completed: true, href: "/workout/w1" },
    ]);
    expect(result.days[4].activities).toMatchObject([
      { title: "Lower A", completed: false, href: "/program/lift/1" },
    ]);
  });

  /* TrainWk1: one function lays the week out. This page said "Lift day" on
     every one of them while Home and Train named the lift (21 December
     2026). */
  it("gives each day the lift Home and Train give it", () => {
    const state = programme();
    const result = build({ todayKey: "2026-10-26", programState: state });
    const layout = layOutWeek({
      weekKey: "2026-10-26",
      today: "2026-10-26",
      profile: profile(),
      programState: state,
      workouts: [],
      runs: [],
      claimMap: new Map(),
    });
    const laid = layout.days.map((day) => {
      const planned = planLiftOn(day);
      return planned ? planned.workout?.dayName : undefined;
    });
    expect(laid.filter(Boolean)).toEqual(["Upper A", "Lower A", "Upper B"]);
    expect(
      result.days.map(
        (day) => day.activities.find((a) => a.kind === "lift")?.title
      )
    ).toEqual(laid);
  });

  describe("race week", () => {
    /** Four lift days, the race on Sunday 1 November. The app keeps the
     *  first lift and rests the others (`raceWeekSession`). */
    const fourDays = profile({
      weekSchedule: [
        { day: 1, type: "lift" },
        { day: 2, type: "both" },
        { day: 3, type: "rest" },
        { day: 4, type: "lift" },
        { day: 5, type: "lift" },
        { day: 6, type: "rest" },
        { day: 0, type: "run" },
      ],
    });
    const raceWeek = (first: WorkoutDay = lift("Upper A")) =>
      programme({
        raceWeek: "race",
        liftWeekKey: "2026-10-26",
        workouts: [
          first,
          { ...lift("Lower A"), skipped: true },
          { ...lift("Upper B"), skipped: true },
          { ...lift("Lower B"), skipped: true },
        ],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: "2026-11-01" },
        } as ProgramState["runPlan"],
        runDays: [
          runDay({
            id: "easy-tue",
            date: "2026-10-27",
            dayIndex: 2,
            type: "easy",
            templateId: "easy_30",
          }),
          runDay({
            id: "race",
            date: "2026-11-01",
            dayIndex: 0,
            type: "race",
            templateId: "10k_race",
          }),
        ],
      });
    const lifts = (result: ReturnType<typeof build>) =>
      result.days.map((day) =>
        day.activities
          .filter((a) => a.kind === "lift")
          .map((a) => (a.meta ? `${a.title}, ${a.meta}` : a.title))
      );

    it("lists the lift it asks for, and rests the lift days the app rests before the race", () => {
      const result = build({
        todayKey: "2026-10-26",
        profile: fourDays,
        programState: raceWeek(),
      });
      expect(lifts(result)).toEqual([
        ["Upper A, Planned"],
        [],
        [],
        [],
        [],
        [],
        [],
      ]);
      expect(result.days.map((day) => day.restsForRace)).toEqual([
        false,
        true,
        false,
        true,
        true,
        false,
        false,
      ]);
      // Tuesday keeps its run; Thursday and Friday are days of rest, as the
      // count over the list says.
      expect(result.days.map((day) => day.isEmpty)).toEqual([
        false,
        false,
        true,
        true,
        true,
        true,
        false,
      ]);
      expect(result.summary.lifts).toEqual({ done: 0, planned: 1 });
      expect(result.summary.restDays).toBe(4);
    });

    it("never calls a lift day the app rests skipped, on the day or after it", () => {
      const done: WorkoutDay = {
        ...lift("Upper A", true),
        completedWorkoutId: "w1",
      };
      for (const todayKey of ["2026-10-29", "2026-10-30", "2026-10-31"])
        expect(
          lifts(
            build({
              todayKey,
              profile: fourDays,
              programState: raceWeek(done),
              workouts: [
                workout("w1", "2026-10-26", "Upper A — Programme Week 1"),
              ],
            })
          )
        ).toEqual([["Upper A, Completed · 42 min"], [], [], [], [], [], []]);
    });

    /** Three lift days, the last after the race. */
    const raceOn = (
      raceDate: string,
      types: Record<number, "lift" | "run">
    ) => ({
      profile: profile({
        weekSchedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
          day,
          type: types[day] ?? "rest",
        })),
      }),
      programState: programme({
        raceWeek: "race",
        liftWeekKey: "2026-10-26",
        workouts: [
          { ...lift("Full Body A", true), completedWorkoutId: "w1" },
          { ...lift("Full Body B"), skipped: true },
          { ...lift("Full Body C"), skipped: true },
        ],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: raceDate },
        } as ProgramState["runPlan"],
        runDays: [
          runDay({
            id: "race",
            date: raceDate,
            dayIndex: new Date(`${raceDate}T12:00:00`).getDay(),
            type: "race",
            templateId: "10k_race",
          }),
        ],
      }),
      workouts: [workout("w1", "2026-10-26", "Full Body A")],
    });
    const DATES = [26, 27, 28, 29, 30, 31].map((d) => `2026-10-${d}`);

    it("rests a lift day after the race on every day it is read, a Saturday race", () => {
      const input = raceOn("2026-10-31", { 1: "lift", 3: "lift", 0: "lift" });
      for (const todayKey of [...DATES, "2026-11-01"]) {
        const result = build({ todayKey, ...input });
        // Read on the Sunday itself, it said "Lift day, Skipped".
        expect(lifts(result)[6]).toEqual([]);
        expect(result.days[6]).toMatchObject({
          isEmpty: true,
          restsForRace: false,
        });
        expect(result.days[2].restsForRace).toBe(true);
      }
    });

    it("rests the lift days after a Wednesday race, behind today and on it", () => {
      const input = raceOn("2026-10-28", { 1: "lift", 4: "lift", 6: "lift" });
      for (const todayKey of [...DATES, "2026-11-01"]) {
        const result = build({ todayKey, ...input });
        expect([lifts(result)[3], lifts(result)[5]]).toEqual([[], []]);
        expect(result.days.map((day) => day.restsForRace)).not.toContain(true);
      }
    });

    it("still gives the lift not done to a lift day after the race", () => {
      const input = raceOn("2026-10-31", { 1: "lift", 3: "lift", 0: "lift" });
      const [first, ...rest] = input.programState.workouts;
      const result = build({
        ...input,
        todayKey: "2026-11-01",
        programState: {
          ...input.programState,
          workouts: [
            { ...first, completed: false, completedWorkoutId: undefined },
            ...rest,
          ],
        },
        workouts: [],
      });
      expect(lifts(result)[6]).toEqual(["Full Body A, Planned"]);
    });

    it("says of today's lift what it is, not what the slot it stands on was", () => {
      // Monday passed with no lift, so the one lift of the week is today's,
      // on the day whose own lift the app rests.
      const result = build({
        todayKey: "2026-10-29",
        profile: fourDays,
        programState: raceWeek(),
      });
      expect(lifts(result)[3]).toEqual(["Upper A, Planned"]);
      expect(result.days[3].restsForRace).toBe(false);
    });

    it("keeps a lift done on another day of race week as done", () => {
      const result = build({
        todayKey: "2026-10-29",
        profile: fourDays,
        programState: raceWeek({
          ...lift("Upper A", true),
          completedWorkoutId: "w1",
        }),
        workouts: [workout("w1", "2026-10-28", "Upper A — Programme Week 1")],
      });
      expect(lifts(result)[0]).toEqual(["Lift day, Done on another day"]);
      expect(lifts(result)[2]).toEqual(["Upper A, Completed · 42 min"]);
    });
  });

  it("asks for no lift on a day whose lift was done early", () => {
    const done = (name: string, id: string): WorkoutDay => ({
      ...lift(name, true),
      completedWorkoutId: id,
    });
    const result = build({
      programState: programme({
        workouts: [
          done("Upper A", "w1"),
          done("Lower A", "w2"),
          lift("Upper B"),
        ],
      }),
      workouts: [
        workout("w1", "2026-10-26", "Upper A — Programme Week 1"),
        workout("w2", "2026-10-27", "Lower A — Programme Week 1"),
      ],
    });
    // Wednesday holds Friday's lift, so Friday is a day of rest: it asked
    // for a third "Lift day" beside a count of 2 of 3.
    expect(result.days[2].activities).toMatchObject([
      { title: "Upper B", meta: "Planned" },
    ]);
    expect(result.days[4]).toMatchObject({ activities: [], isEmpty: true });
    expect(result.days[4].restsForRace).toBe(false);
    expect(result.summary.lifts).toEqual({ done: 2, planned: 3 });
  });

  it("pictures a lift by its main exercise and says what it trains", () => {
    const upper = {
      ...lift("Upper A"),
      exercises: [{ exerciseId: "bench-press", name: "Bench Press" }],
    } as unknown as WorkoutDay;
    const [activity] = build({
      todayKey: "2026-10-26",
      programState: programme({ workouts: [upper] }),
    }).days[0].activities;
    expect(activity.leadExercise).toBe("bench-press");
    expect(activity.meta).toBe("Chest");
  });

  it("names the lifts that follow the next one, in rotation order, with no dates", () => {
    const result = build({
      programState: programme({
        workouts: [
          lift("Upper A", true),
          lift("Lower A"),
          lift("Upper B"),
          lift("Lower B"),
        ],
      }),
    });
    expect(result.nextLift?.dayName).toBe("Lower A");
    expect(result.thenLifts).toEqual(["Upper B", "Lower B"]);
    const last = build({
      programState: programme({
        workouts: [
          lift("Upper A", true),
          lift("Lower A", true),
          lift("Upper B"),
        ],
      }),
    });
    expect(last.thenLifts).toEqual([]);
  });

  it("lays the lift chosen with Make this next on today", () => {
    const result = build({
      programState: programme({ nextWorkoutOverride: 2 }),
    });
    expect(result.nextLiftIndex).toBe(2);
    expect(result.nextLift?.dayName).toBe("Upper B");
    expect(result.days[2].activities[0].title).toBe("Upper B");
  });

  it("does not fabricate a dated completion from a completed rotation flag", () => {
    const result = build({
      programState: programme({ workouts: [lift("Upper A", true)] }),
    });
    expect(
      result.days.flatMap((d) => d.activities).filter((a) => a.completed)
    ).toEqual([]);
  });

  it("keeps Both-day totals independent and extra sessions on their actual date", () => {
    const configured = profile();
    configured.weekSchedule = configured.weekSchedule!.map((d) =>
      d.day === 4 ? { ...d, type: "both" } : d
    );
    const result = build({
      profile: configured,
      workouts: [workout("extra", "2026-10-31", "Extra lift")],
    });
    expect(result.days[3].activities.map((a) => a.kind)).toEqual([
      "lift",
      "run",
    ]);
    expect(result.summary).toEqual({
      lifts: { done: 1, planned: 4 },
      runs: { done: 0, planned: 2 },
      restDays: 1,
    });
    expect(result.days[5].activities[0].title).toBe("Extra lift");
  });

  it("says which run to keep: the long run, while others are still to do (D4)", () => {
    const long = runDay({
      id: "long",
      date: "2026-11-01",
      dayIndex: 0,
      templateId: "long_12k",
      type: "long",
    });
    const metas = (
      over: Partial<Parameters<typeof buildTrainingPlanWorkspace>[0]>
    ) =>
      build(over).days.flatMap((day) =>
        day.activities.filter((a) => a.runDay).map((a) => a.meta)
      );
    const kept = metas({
      programState: programme({ runDays: [runDay(), long] }),
    });
    expect(kept.filter((meta) => meta.endsWith("· Keep this one"))).toEqual([
      kept.at(-1),
    ]);
    // The one run left has no other to be kept over.
    const alone = metas({
      todayKey: "2026-10-31",
      programState: programme({ runDays: [runDay(), long] }),
    });
    expect(alone.join()).not.toContain("Keep");
    // Race week keeps the race.
    const race = runDay({
      id: "race",
      date: "2026-11-01",
      dayIndex: 0,
      templateId: "10k_race",
      type: "race",
    });
    expect(
      metas({
        programState: programme({
          runDays: [
            runDay(),
            { ...long, date: "2026-10-30", dayIndex: 5 },
            race,
          ],
        }),
      }).join()
    ).not.toContain("Keep");
  });

  it("shows a moved run only on its instance date, leaving its old date empty", () => {
    const moved = runDay({
      date: "2026-10-31",
      dayIndex: 6,
      movedFromDate: "2026-10-29",
      movedToDate: "2026-10-31",
    });
    const result = build({ programState: programme({ runDays: [moved] }) });
    expect(result.days[3].isEmpty).toBe(true);
    expect(result.days[5].activities[0].runDay?.id).toBe(moved.id);
    expect(result.summary.runs.planned).toBe(1);
  });

  it("renders a claimed saved run once and suppresses its move action", () => {
    const result = build({
      runs: [savedRun()],
      claimMap: new Map([
        ["tempo-thu", claim({ claimedSavedRunId: "saved-run" })],
      ]),
    });
    expect(result.days[3].activities).toHaveLength(1);
    expect(result.days[3].activities[0]).toMatchObject({
      completed: true,
      canMove: false,
      href: "/run/saved-run",
    });
  });

  it("shows a run done a day late once, on its planned date, as Home does", () => {
    const result = build({
      todayKey: "2026-10-31",
      runs: [savedRun({ day: "2026-10-30" })],
      claimMap: new Map([
        ["tempo-thu", claim({ claimedSavedRunId: "saved-run" })],
      ]),
    });
    expect(result.days[3].activities).toMatchObject([
      { kind: "run", completed: true, href: "/run/saved-run" },
    ]);
    expect(result.days[3].activities[0].meta).toMatch(/^Done Fri\b/);
    expect(result.days[4].activities.filter((a) => a.kind === "run")).toEqual(
      []
    );
    expect(
      result.days
        .flatMap((d) => d.activities)
        .filter((a) => a.href === "/run/saved-run")
    ).toHaveLength(1);
    // Thursday held a run: it is not also a rest day.
    expect(result.days[3].isEmpty).toBe(false);
    expect(result.summary.runs).toEqual({ done: 1, planned: 2 });
  });

  it("reads past days as done, settled or quietly undone, never as planned", () => {
    const result = build({
      todayKey: "2026-10-30",
      programState: programme({
        // Monday's slot was done on Tuesday; Wednesday's never was.
        workouts: [lift("Upper A", true), lift("Lower A"), lift("Upper B")],
      }),
      workouts: [workout("w1", "2026-10-27", "Upper A — Programme Week 1")],
    });
    const meta = (i: number) => result.days[i].activities.map((a) => a.meta);
    expect(meta(0)).toEqual(["Done on another day"]);
    // Wednesday's lift and Tuesday's easy run were never done: drawn
    // quietly, with no word (owner, 28 November 2026).
    expect(result.days[2].activities).toMatchObject([
      { kind: "lift", meta: "", notDone: true },
    ]);
    const easy = result.days[1].activities.find((a) => a.kind === "run")!;
    expect(easy).toMatchObject({ notDone: true });
    expect(easy.latestNotDone).toBeFalsy();
    expect(easy.meta).not.toMatch(/Missed|Not done|Planned/);
    // Thursday's tempo is the most recent run, and the one that says so.
    const tempo = result.days[3].activities.find((a) => a.kind === "run")!;
    expect(tempo).toMatchObject({ notDone: true, latestNotDone: true });
    expect(tempo.meta).toMatch(/^Not done\b/);
    // Today and ahead are still planned.
    expect(meta(4)).toEqual(["Planned"]);
    const all = result.days.flatMap((d) => d.activities);
    expect(all.filter((a) => a.latestNotDone)).toHaveLength(1);
    expect(all.some((a) => /Missed/.test(a.meta))).toBe(false);
    for (const day of result.days)
      for (const activity of day.activities)
        if (day.dateKey < "2026-10-30")
          expect(activity.meta).not.toMatch(/Planned/);
  });

  it("never says Not done of a lift: it is still the next lift", () => {
    const result = build({
      todayKey: "2026-10-31",
      programState: programme({ runDays: [] }),
    });
    const undone = result.days
      .flatMap((d) => d.activities)
      .filter((a) => a.notDone);
    // Monday, Wednesday and Friday's lifts, all quiet.
    expect(undone.map((a) => a.id)).toEqual([
      "lift-day:2026-10-26",
      "lift-day:2026-10-28",
      "lift-day:2026-10-30",
    ]);
    expect(undone.map((a) => a.meta)).toEqual(["", "", ""]);
    expect(undone.some((a) => a.latestNotDone)).toBe(false);
  });

  it("gives the word to the most recent run even when a lift came after it", () => {
    const result = build({ todayKey: "2026-10-31" });
    const undone = result.days
      .flatMap((d) => d.activities)
      .filter((a) => a.notDone);
    expect(undone.at(-1)).toMatchObject({ kind: "lift", meta: "" });
    const latest = undone.filter((a) => a.latestNotDone);
    expect(latest).toHaveLength(1);
    expect(latest[0]).toMatchObject({
      kind: "run",
      id: "planned-run:tempo-thu",
    });
    expect(latest[0].meta).toMatch(/^Not done\b/);
  });

  it("holds no plan on the days before setup finished, when setup came after the account", () => {
    const result = build({
      todayKey: "2026-10-31",
      profile: profile({
        createdAt: Timestamp.fromDate(new Date(2026, 9, 20)),
        onboardingCompletedAt: Timestamp.fromDate(new Date(2026, 9, 31, 9)),
      }),
    });
    for (const day of result.days.slice(0, 5)) {
      expect(day.beforeStart).toBe(true);
      expect(day.activities).toEqual([]);
    }
    expect(
      result.days.flatMap((d) => d.activities).some((a) => a.notDone)
    ).toBe(false);
  });

  it("gives only the most recent undone session its offer, and draws a day before the plan as its date alone", () => {
    const page = readFileSync(
      join(__dirname, "../../pages/TrainingPlan.tsx"),
      "utf8"
    );
    expect(page).toMatch(/activity\.latestNotDone &&\s+canEdit/);
    expect(page).toContain("setMove({ id: activity.runDay?.id })");
    expect(page).not.toContain("Before your programme");
    expect(page).not.toContain("Your programme had not started");
    // The day's words are drawn on this alone. They used to be drawn
    // for every day while the sessions were read, so a day before the
    // plan said "Loading activities" and then nothing.
    expect(page).toMatch(/\{day\.isEmpty && !day\.beforeStart && \(/);
  });

  it("offers today's rest day an empty workout or a free run, and names what follows the next lift", () => {
    const page = readFileSync(
      join(__dirname, "../../pages/TrainingPlan.tsx"),
      "utf8"
    );
    expect(page).toContain('["/empty-workout", "Empty workout"]');
    expect(page).toContain('["/run", "Free run"]');
    expect(page).toContain("Then ${model.thenLifts.join");
  });

  it("writes the week's counts done against planned", () => {
    expect(weekCountLabel("Lifts", { done: 1, planned: 3 })).toBe(
      "Lifts 1 of 3"
    );
    expect(weekCountLabel("Runs", { done: 2, planned: null })).toBe("Runs 2");
    expect(weekCountLabel("Runs", { done: 0, planned: null })).toBeNull();
  });

  it("counts the week as Home and the review do", () => {
    const result = build({
      todayKey: "2026-10-30",
      workouts: [workout("w1", "2026-10-26", "Upper A — Programme Week 1")],
      runs: [savedRun({ id: "easy", day: "2026-10-27" })],
      claimMap: new Map([["easy-tue", claim({ claimedSavedRunId: "easy" })]]),
    });
    expect(result.summary.lifts).toEqual({ done: 1, planned: 3 });
    expect(result.summary.runs).toEqual({ done: 1, planned: 2 });
  });

  it("distinguishes manual completion without a saved run", () => {
    const result = build({
      claimMap: new Map([["tempo-thu", claim({ manualCompleted: true })]]),
    });
    expect(result.days[3].activities[0]).toMatchObject({
      completed: true,
      canMove: false,
    });
    expect(result.days[3].activities[0].meta).toContain("Marked complete");
  });

  it("keeps invalid extra records visible without claiming counted completion", () => {
    const result = build({
      runs: [savedRun({ id: "invalid", day: "2026-10-31", savedAnyway: true })],
    });
    expect(result.days[5].activities[0]).toMatchObject({
      completed: false,
      canMove: false,
      href: "/run/invalid",
    });
    expect(result.days[5].activities[0].meta).toContain("Not counted");
  });

  it("does not invent run sessions for freeform or empty accounts", () => {
    const result = build({ programState: programme({ runDays: [] }) });
    expect(result.summary.runs.planned).toBeNull();
    expect(
      result.days.flatMap((d) => d.activities).filter((a) => a.kind === "run")
    ).toEqual([]);
    const empty = build({
      profile: profile({
        weeklyWorkoutsTarget: 0,
        weeklyRunDaysTarget: 0,
        weekSchedule: undefined,
      }),
      programState: programme({ workouts: [], runDays: [] }),
    });
    expect(empty.nextLift).toBeNull();
    expect(empty.summary).toEqual({
      lifts: { done: 0, planned: null },
      runs: { done: 0, planned: null },
      restDays: 7,
    });
  });

  it("does not project pre-account dates as missed sessions or rest days", () => {
    const result = build({
      profile: profile({
        createdAt: Timestamp.fromDate(new Date(2026, 9, 30)),
      }),
    });
    expect(
      result.days
        .slice(0, 4)
        .every(
          (d) => d.beforeStart && !d.plannedLift && d.activities.length === 0
        )
    ).toBe(true);
    expect(result.summary.lifts.planned).toBe(1);
    expect(result.summary.runs.planned).toBeNull();
    expect(result.summary.restDays).toBe(2);
  });

  it("counts a joining week's first workout with the lifts its days still hold", () => {
    // Joined and lifted on Tuesday the 27th; Wednesday and Friday hold the
    // other two.
    const result = build({
      todayKey: "2026-10-27",
      profile: profile({
        createdAt: Timestamp.fromDate(new Date(2026, 9, 27)),
        weekSchedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
          day,
          type: [1, 3, 5].includes(day) ? "lift" : "rest",
        })),
      }),
      programState: programme({
        liftWeekKey: "2026-10-26",
        runDays: [],
        workouts: [
          { ...lift("Upper A"), completed: true, completedWorkoutId: "a" },
          lift("Lower A"),
          lift("Upper B"),
        ],
      }),
      workouts: [workout("a", "2026-10-27", "Upper A")],
    });
    expect(weekCountLabel("Lifts", result.summary.lifts)).toBe("Lifts 1 of 3");
  });

  it("keeps a joining week's total through a missed lift, to Sunday", () => {
    const input = {
      profile: profile({
        createdAt: Timestamp.fromDate(new Date(2026, 9, 27)),
        weekSchedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
          day,
          type: [1, 3, 5].includes(day) ? "lift" : "rest",
        })),
      }),
      workouts: [workout("a", "2026-10-27", "Upper A")],
      programState: programme({
        liftWeekKey: "2026-10-26",
        runDays: [],
        workouts: [
          { ...lift("Upper A"), completed: true, completedWorkoutId: "a" },
          lift("Lower A"),
          lift("Upper B"),
        ],
      }),
    };
    const read = [
      "2026-10-27",
      "2026-10-28",
      "2026-10-29",
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
    ].map((todayKey) =>
      weekCountLabel("Lifts", build({ ...input, todayKey }).summary.lifts)
    );
    // From Thursday, Wednesday's lift missed, it read "Lifts 1 of 2".
    expect(read).toEqual(Array(6).fill("Lifts 1 of 3"));
  });

  it("uses the local Monday window across month boundaries and doesn't borrow old runs", () => {
    const result = build({ todayKey: "2026-11-02" });
    expect(result.days.map((d) => d.dateKey)).toEqual([
      "2026-11-02",
      "2026-11-03",
      "2026-11-04",
      "2026-11-05",
      "2026-11-06",
      "2026-11-07",
      "2026-11-08",
    ]);
    expect(result.summary.runs.planned).toBeNull();
  });

  it("uses preferred distance units for actual saved runs", () => {
    const result = build({
      profile: profile({ preferredDistanceUnit: "mi" }),
      runs: [savedRun({ day: "2026-10-31" })],
    });
    expect(result.days[5].activities[0].meta).toContain("3.1 mi");
  });

  it("names the time trial an easy run offers, as Home and Train do", () => {
    const offers = runDay({
      templateId: "easy_40",
      trainingBasis: {
        originalTemplateId: "time_trial_5k",
        confirmedAt: "2026-10-26",
        reason: "trialOffer",
      },
    });
    const titles = (run: ScheduledRunDay) =>
      build({ programState: programme({ runDays: [run] }) })
        .days.flatMap((d) => d.activities)
        .filter((a) => a.kind === "run")
        .map((a) => a.title);
    expect(titles(offers)).toEqual(["Easy 40 or 5K time trial"]);
    expect(
      titles({ ...offers, completed: true, status: "completed_exact" })
    ).toEqual(["Easy 40"]);
  });

  it("converts the distance and title of a planned long run to the preferred unit", () => {
    const result = build({
      profile: profile({ preferredDistanceUnit: "mi" }),
      programState: programme({
        runDays: [runDay({ templateId: "long_6k", type: "long" })],
      }),
    });
    expect(result.days[3].activities[0].title).toContain("3.7 mi");
    expect(result.days[3].activities[0].meta).toContain("3.7 mi");
    expect(result.days[3].activities[0].meta).not.toContain("km");
  });

  it("only exposes a move source for stable, uncompleted non-race instances", () => {
    expect(build().days[3].activities[0].canMove).toBe(true);
    for (const overrides of [
      { id: undefined },
      { status: "skipped" as const },
      { type: "race", templateId: "5k_race" },
    ]) {
      const result = build({
        programState: programme({ runDays: [runDay(overrides)] }),
      });
      expect(result.days[3].activities[0].canMove).toBe(false);
    }
  });
});
