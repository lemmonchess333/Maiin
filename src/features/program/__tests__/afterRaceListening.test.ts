/**
 * The lifts of the weeks after a race (H3, `afterRace.ts`) beside what the
 * person tells the plan about their runs (D1, D2, D4), and beside a new race
 * picked while they recover (C2). They were built apart. The race's weeks change the lifts and the rest change the runs, so
 * neither may move the other's: legs stay light after a marathon whatever is
 * said about the runs, and one illness doesn't take them down twice. A race
 * that went by with the runs off was not run, and has no week after it.
 */
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import type { UserProfile } from "@/lib/auth";
import { cutCrowdedRuns } from "@/lib/crowdedWeek";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { RunPauseKind } from "@/lib/runPause";
import { isLongScheduledRun } from "@/lib/runSpacing";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { HALF_ON_3_DAYS } from "@/test/sim/runPersonas";
import { simulateLiftSeason, type LiftPersona } from "@/test/sim/liftSeason";
import { raceHasLegsLighter } from "../afterRace";
import { carriedToMonday } from "../carriedRun";
import { loadsTheLegs } from "../easierToday";
import type { DatedRun, LayoffClass } from "../layoffDetection";
import { weekAsRaceSaid } from "../lateRace";
import { buildPlan } from "../planBuilder";
import { advanceWeek, resetToBaseSets } from "../programEngine";
import type { ProgramState } from "../programTypes";
import { changedPause } from "../runPauseChange";
import { rollLiftWeeks, rollRunWeeks } from "../weekRollover";

/** A Monday, and a marathon on a Sunday twelve weeks on. */
const START = "2026-03-09";
const plus = (day: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(day), days));
const RACE = plus(START, 11 * 7 + 6);
const AFTER = plus(RACE, 1);

interface Home {
  state: ProgramState;
  profile: UserProfile;
  recentRuns: readonly DatedRun[] | null;
  recentLayoff: LayoffClass;
}

/** The app as it opens on the `days` asked for, in a season run to them. */
function homesOn(persona: LiftPersona, days: readonly string[]): Home[] {
  const homes = new Map<string, Home>();
  const last = parseLocalDate(days[days.length - 1]).getTime();
  simulateLiftSeason(persona, {
    weeks:
      Math.ceil((last - parseLocalDate(START).getTime()) / 604_800_000) + 1,
    seed: 3,
    observeHome: (h) => {
      if (days.includes(h.date))
        homes.set(h.date, { ...h, state: structuredClone(h.state) });
    },
  });
  return days.map((day) => homes.get(day)!);
}

const MARATHON: LiftPersona = {
  ...HALF_ON_3_DAYS,
  name: "after-race-listening",
  answers: {
    ...HALF_ON_3_DAYS.answers,
    trainingActivity: "both",
    daysPerWeek: 3,
    weeklyRunDays: 4,
    raceDistance: "marathon",
    raceTargetDate: RACE,
  },
  running: {
    ...HALF_ON_3_DAYS.running!,
    runShare: 1,
    runner: { vdot: 46, weeklyMinutes: 280, runningWeeks: 200 },
  },
};
const [week10, monday, second] = homesOn(MARATHON, [
  plus(START, 9 * 7 - 1),
  AFTER,
  plus(AFTER, 7),
]);

const reading = (home: Home, today: string) => ({
  today,
  recentLayoff: home.recentLayoff,
  recentRuns: home.recentRuns ?? [],
});
const said = (
  home: Home,
  state: ProgramState,
  pause: RunPauseKind,
  day: string
) =>
  changedPause(
    state,
    home.profile,
    { kind: "pause", pause },
    reading(home, day)
  )!;
const better = (home: Home, state: ProgramState, day: string) =>
  changedPause(state, home.profile, { kind: "better" }, reading(home, day))!;

const lifts = ({
  workouts,
  raceWeek,
  raceRun,
  currentPhase,
}: ProgramState) => ({
  workouts,
  raceWeek,
  raceRun,
  currentPhase,
});
const legs = (state: ProgramState) =>
  state.workouts.flatMap((day) =>
    day.exercises.filter((ex) => loadsTheLegs(ex) && ex.weight > 0)
  );
const legLoads = (state: ProgramState) =>
  legs(state).map((ex) => `${ex.exerciseId} ${ex.weight} x ${ex.sets}`);
/** The week after, as the app moves into it. */
const nextWeek = (home: Home, state: ProgramState, day: string) =>
  rollLiftWeeks(
    rollRunWeeks(state, home.profile, day, "none", home.recentRuns).state,
    home.profile,
    localWeekKey(parseLocalDate(day)),
    home.recentRuns
  ).state;

const KINDS = ["sore", "cold", "stopped", "ill", "ladder"] as const;

describe("the week after a marathon, and what is said about the runs", () => {
  it("is a light one for the legs", () => {
    expect(monday.state.raceWeek).toBe("after");
    expect(monday.state.raceRun).toEqual({
      distance: "marathon",
      targetDate: RACE,
    });
    expect(legs(monday.state).length).toBeGreaterThan(3);
    expect(raceHasLegsLighter(monday.state)).toBe(true);
  });

  it.each(KINDS)("keeps every lift as the race left it: %s", (kind) => {
    const paused = said(monday, monday.state, kind, AFTER);
    expect(paused.runPlan?.pause?.kind).toBe(kind);
    expect(lifts(paused)).toEqual(lifts(monday.state));
    // And the week after it: the legs start a step back, no more.
    const next = plus(AFTER, 7);
    const plain = nextWeek(monday, monday.state, next);
    const rolled = nextWeek(monday, paused, next);
    expect(plain.raceWeek).toBe("back");
    expect(rolled.raceWeek).toBe("back");
    expect(legLoads(rolled)).toEqual(legLoads(plain));
  });

  it("takes the legs down once when an illness ends in it", () => {
    const thursday = plus(AFTER, 3);
    const ill = said(monday, monday.state, "ill", AFTER);
    const back = better(monday, ill, thursday);
    // The lifts that waited come back lighter, but not legs a race already
    // has down.
    expect(back.easingBack).toBeDefined();
    expect(back.raceWeek).toBe("after");
    expect(back.raceRun).toEqual(monday.state.raceRun);
    const own = legs(monday.state);
    legs(back).forEach((ex, i) => {
      expect(ex.weight, ex.exerciseId).toBeLessThanOrEqual(own[i].weight);
      expect(ex.sets, ex.exerciseId).toBe(own[i].sets);
    });
    const next = plus(AFTER, 7);
    const plain = legs(nextWeek(monday, monday.state, next));
    legs(nextWeek(monday, back, next)).forEach((ex, i) => {
      expect(ex.weight, ex.exerciseId).toBe(plain[i].weight);
      expect(ex.sets, ex.exerciseId).toBe(plain[i].sets);
    });
  });

  it("climbs back the same way when the second week is crowded", () => {
    const planned = second.state.runDays ?? [];
    expect(second.state.raceWeek).toBe("back");
    expect(planned.length).toBeGreaterThan(1);
    const crowded: ProgramState = {
      ...second.state,
      runDays: cutCrowdedRuns(
        planned,
        new Set(planned.slice(1).map((run) => run.id!))
      ),
    };
    const third = plus(AFTER, 14);
    const plain = nextWeek(second, second.state, third);
    const rolled = nextWeek(second, crowded, third);
    expect(lifts(rolled)).toEqual(lifts(plain));
    // The runs left out are not carried into the new week.
    expect(rolled.runDays?.map((run) => run.templateId)).toEqual(
      plain.runDays?.map((run) => run.templateId)
    );
  });

  it("keeps the light legs and the pause when the next race is saved in it", () => {
    for (const kind of KINDS) {
      const paused = said(monday, monday.state, kind, AFTER);
      const { profile } = monday;
      const saved = buildPlan({
        primaryGoal: profile.primaryGoal ?? "general",
        experience: "intermediate",
        nutritionPhase: "recomp",
        bodyweightKg: 74,
        liftDays: 3,
        equipment: "full_gym",
        sessionMinutes: paused.sessionMinutes,
        runMode: "race_prep",
        weeklyRunDays: 4,
        raceGoal: { distance: "half", targetDate: plus(RACE, 20 * 7) },
        injuries: [],
        currentDate: AFTER,
        weekSchedule: profile.weekSchedule,
        existingState: paused,
        preserveHistory: true,
      } as unknown as Parameters<typeof buildPlan>[0]).programState;
      expect(saved.runPlan?.pause?.kind, kind).toBe(kind);
      expect(saved.runPlan?.raceGoal?.distance).toBe("half");
      expect(saved.raceRun, kind).toEqual(monday.state.raceRun);
      expect(legLoads(saved), kind).toEqual(legLoads(monday.state));
    }
  });
});

describe("a new race picked in the recovery, from the running just done (C2)", () => {
  it("keeps the runs easy for the recovery and the legs light for theirs", () => {
    const { profile, state, recentRuns } = second;
    const today = plus(AFTER, 7);
    // They picked it the day after the marathon, and again a week on: each
    // save starts from the running done, and neither moves a lift.
    for (const [home, day] of [
      [monday, AFTER],
      [second, today],
    ] as const) {
      const saved = buildPlan({
        primaryGoal: profile.primaryGoal ?? "general",
        experience: "intermediate",
        nutritionPhase: "recomp",
        bodyweightKg: 74,
        liftDays: 3,
        equipment: "full_gym",
        sessionMinutes: home.state.sessionMinutes,
        runMode: "race_prep",
        weeklyRunDays: 4,
        raceGoal: { distance: "half", targetDate: plus(RACE, 16 * 7) },
        injuries: [],
        currentDate: day,
        weekSchedule: profile.weekSchedule,
        runningBaseline: {
          version: 1,
          experience: "regular",
          weeklyMinutes: 280,
          longestRunMinutes: 110,
          confirmedAt: day,
          source: "self_reported",
        },
        recentRuns: home.recentRuns,
        existingState: home.state,
        preserveHistory: true,
      } as unknown as Parameters<typeof buildPlan>[0]).programState;
      expect(saved.runPlan?.raceGoal?.distance).toBe("half");
      const runs = saved.runDays ?? [];
      // The day after it, the week has none; a week on, the short easy ones.
      expect(runs.length > 0, day).toBe(day === today);
      for (const run of runs)
        expect(
          ["tempo", "intervals"],
          `${day} ${run.templateId}`
        ).not.toContain(
          RUN_TEMPLATES.find((t) => t.id === run.templateId)?.type
        );
      expect(saved.raceRun ?? null, day).toEqual(home.state.raceRun ?? null);
      expect(saved.raceWeek, day).toBe(home.state.raceWeek);
      expect(legLoads(saved), day).toEqual(legLoads(home.state));
    }
    // The leg lifts of the second week are the race's, not the new plan's.
    expect(state.raceWeek).toBe("back");
    expect(recentRuns?.some((run) => run.date === RACE)).toBe(true);
  });
});

describe("a marathon that went by with the runs off", () => {
  const LAST_WEEK = plus(AFTER, -7);
  const [saidOn, raceWeek] = homesOn(MARATHON, [plus(AFTER, -21), LAST_WEEK]);
  /** The app opened on the Mondays from the one something was said on to
   *  `day`, with no run since. */
  const openedTo = (state: ProgramState, day: string, runs = saidOn) => {
    let now = state;
    for (let monday = plus(AFTER, -14); monday <= day; monday = plus(monday, 7))
      now = nextWeek(runs, now, monday);
    return now;
  };
  const ownLegs = legs({
    ...saidOn.state,
    workouts: resetToBaseSets(saidOn.state.workouts),
  }).map((ex) => `${ex.exerciseId} ${ex.weight} x ${ex.sets}`);

  it.each(["stopped", "ill", "ladder"] as const)(
    "goes on with the plan's own lifts: %s",
    (kind) => {
      const paused = said(saidOn, saidOn.state, kind, plus(AFTER, -21));
      const inRaceWeek = openedTo(paused, LAST_WEEK);
      expect(inRaceWeek.raceWeek).toBe("race");
      const after = openedTo(paused, AFTER);
      expect(after.raceWeek).toBeUndefined();
      expect(after.raceRun).toBeUndefined();
      expect(after.currentPhase).toBe("progression");
      expect(raceHasLegsLighter(after)).toBe(false);
      expect(legLoads(after).sort()).toEqual([...ownLegs].sort());
      expect(after.workouts.every((day) => !day.skipped)).toBe(true);
      expect(nextWeek(saidOn, after, plus(AFTER, 7)).raceWeek).toBeUndefined();
    }
  );

  it("still counts as run with any run saved that day", () => {
    const paused = said(saidOn, saidOn.state, "stopped", plus(AFTER, -21));
    const ran = {
      ...saidOn,
      recentRuns: [
        ...(saidOn.recentRuns ?? []),
        { date: RACE, distance: 5000, duration: 2400 },
      ],
    };
    const after = openedTo(paused, AFTER, ran);
    expect(after.raceWeek).toBe("after");
    expect(after.raceRun).toEqual({
      distance: "marathon",
      targetDate: RACE,
      saved: true,
    });
  });

  const toRaceWeek = (kind: RunPauseKind) =>
    openedTo(said(saidOn, saidOn.state, kind, plus(AFTER, -21)), LAST_WEEK);
  const theRace = { date: RACE, distance: 42_300, duration: 14_400 };
  const saidSince = (state: ProgramState, runs: DatedRun[], day: string) =>
    weekAsRaceSaid(state, runs, day, saidOn.profile.weekSchedule!);

  it.each(["stopped", "ill", "ladder"] as const)(
    "lays the light week once the race's run arrives late: %s",
    (kind) => {
      const inRaceWeek = toRaceWeek(kind);
      const monday = nextWeek({ ...saidOn, recentRuns: [] }, inRaceWeek, AFTER);
      expect(monday.raceUnrun).toEqual({
        distance: "marathon",
        targetDate: RACE,
      });
      // Nothing new, nothing written.
      expect(saidSince(monday, [], AFTER)).toBeNull();
      const known = nextWeek(
        { ...saidOn, recentRuns: [theRace] },
        inRaceWeek,
        AFTER
      );
      const late = saidSince(monday, [theRace], AFTER)!;
      expect(lifts(late)).toEqual(lifts(known));
      expect(late.raceUnrun).toBeUndefined();
      expect(late.weekNumber).toBe(monday.weekNumber);
      expect(raceHasLegsLighter(late)).toBe(true);
      // Told once, and not taken back by a phone that hasn't read the run.
      expect(saidSince(late, [theRace], AFTER)).toBeNull();
      expect(saidSince(late, [], AFTER)).toBeNull();
      // The week after it steps the legs back in, as after any marathon.
      const next = plus(AFTER, 7);
      const trainedOn = (state: ProgramState) =>
        nextWeek(
          { ...saidOn, recentRuns: [] },
          {
            ...state,
            workouts: state.workouts.map((day) => ({
              ...day,
              completed: true,
            })),
          },
          next
        );
      const rolled = trainedOn(late);
      expect(rolled.raceWeek).toBe("back");
      expect(rolled.weekNumber).toBe(trainedOn(known).weekNumber);
      // Read only once that week was over, it does the same.
      expect(
        nextWeek({ ...saidOn, recentRuns: [theRace] }, monday, next).raceWeek
      ).toBe("back");
      // And with no run read by then, the race is behind the plan.
      const done = nextWeek({ ...saidOn, recentRuns: [] }, monday, next);
      expect(done.raceWeek).toBeUndefined();
      expect(done.raceUnrun).toBeUndefined();
    }
  );

  it("lays only the sessions still to do, from the day the run arrives", () => {
    const monday = nextWeek(
      { ...saidOn, recentRuns: [] },
      toRaceWeek("stopped"),
      AFTER
    );
    const lifted: ProgramState = {
      ...monday,
      workouts: monday.workouts.map((day, i) =>
        i === 0 ? { ...day, completed: true } : day
      ),
    };
    const late = saidSince(lifted, [theRace], plus(AFTER, 1))!;
    expect(late.raceWeek).toBe("after");
    expect(late.workouts[0]).toEqual(lifted.workouts[0]);
    const before = lifted.workouts
      .slice(1)
      .flatMap((day) => day.exercises.filter(loadsTheLegs));
    const now = late.workouts
      .slice(1)
      .flatMap((day) => day.exercises.filter(loadsTheLegs));
    expect(now.length).toBe(before.length);
    for (const ex of now) {
      const own = before.find((b) => b.instanceId === ex.instanceId)!;
      if (own.weight > 0) expect(ex.weight).toBeLessThan(own.weight);
    }
  });

  it("takes the server's word that it was run", () => {
    const monday = nextWeek(
      { ...saidOn, recentRuns: [] },
      toRaceWeek("stopped"),
      AFTER
    );
    const recovering: ProgramState = {
      ...monday,
      runPlan: { ...monday.runPlan!, phase: "recovery" },
    };
    expect(saidSince(recovering, [], AFTER)?.raceWeek).toBe("after");
  });

  it("counts as run when the race is ticked by hand, or its row says so", () => {
    for (const kind of ["stopped", "ill", "ladder"] as const) {
      const inRaceWeek = toRaceWeek(kind);
      const row = inRaceWeek.runDays!.find((run) => run.type === "race")!;
      const noRun = { ...saidOn, recentRuns: [] };
      const ticked: ProgramState = {
        ...inRaceWeek,
        manualCompletions: {
          [row.id!]: { completedAt: 0 },
        } as unknown as ProgramState["manualCompletions"],
      };
      expect(nextWeek(noRun, ticked, AFTER).raceWeek, kind).toBe("after");
      const done: ProgramState = {
        ...inRaceWeek,
        runDays: inRaceWeek.runDays!.map((run) =>
          run === row
            ? { ...run, status: "completed_exact", completed: true }
            : run
        ),
      };
      expect(nextWeek(noRun, done, AFTER).raceWeek, kind).toBe("after");
      expect(nextWeek(noRun, inRaceWeek, AFTER).raceWeek).toBeUndefined();
    }
  });

  it("counts a race week they lifted in as the cycle's lighter week", () => {
    const lifted = (state: ProgramState, weekNumber: number): ProgramState => ({
      ...state,
      weekNumber,
      workouts: state.workouts.map((day) => ({ ...day, completed: true })),
    });
    // Week 10 of the lifts: a lighter week ends its cycle, and 13 starts the
    // next one, as after a lighter week taken in Train.
    const noRun = { ...saidOn, recentRuns: [] };
    const next = nextWeek(noRun, lifted(toRaceWeek("stopped"), 10), AFTER);
    expect(next.raceWeek).toBeUndefined();
    expect(next.weekNumber).toBe(13);
    // And so does the light week that the race's late run made of the next.
    const monday = nextWeek(noRun, toRaceWeek("stopped"), AFTER);
    const late = saidSince(monday, [theRace], AFTER)!;
    expect(late.raceWeek).toBe("after");
    expect(nextWeek(noRun, lifted(late, 10), plus(AFTER, 7)).weekNumber).toBe(
      13
    );
  });

  it("follows what is said once next week was started before the race", () => {
    // Friday, race week's one session done and next week tapped.
    const friday = plus(RACE, -2);
    const early = (state: ProgramState) =>
      advanceWeek(state, "intermediate", AFTER, null, {
        weekSchedule: saidOn.profile.weekSchedule,
        recentRuns: [],
      });
    const stopped = early(toRaceWeek("stopped"));
    expect(stopped.raceWeek).toBeUndefined();
    expect(saidSince(stopped, [], friday)).toBeNull();
    // The runs not read says nothing.
    expect(
      weekAsRaceSaid(stopped, null, friday, saidOn.profile.weekSchedule!)
    ).toBeNull();
    // Run after all, it brings the light week.
    expect(saidSince(stopped, [theRace], AFTER)?.raceWeek).toBe("after");
    // Better before race day: they may run it.
    const isBack = better(saidOn, stopped, friday);
    const ready = saidSince(isBack, [], friday)!;
    expect(ready.raceWeek).toBe("after");
    expect(saidSince(ready, [], AFTER)).toBeNull();
    // Started early with nothing said, then stopped before race day.
    const quiet = early(raceWeek.state);
    expect(quiet.raceWeek).toBe("after");
    const hurt = said(raceWeek, quiet, "stopped", friday);
    const unrun = saidSince(hurt, [], AFTER)!;
    expect(unrun.raceWeek).toBeUndefined();
    expect(unrun.currentPhase).toBe("progression");
    expect(unrun.raceUnrun?.targetDate).toBe(RACE);
    expect(legLoads(unrun).sort()).toEqual([...ownLegs].sort());
  });

  it("keeps the light week when it is first said on race day", () => {
    // Sore at the finish, or ill that evening: the race may be behind them.
    const noRun = { ...raceWeek, recentRuns: [] };
    for (const kind of ["stopped", "ill", "ladder"] as const) {
      const sunday = said(raceWeek, raceWeek.state, kind, RACE);
      expect(nextWeek(noRun, sunday, AFTER).raceWeek, kind).toBe("after");
      const before = said(raceWeek, raceWeek.state, kind, plus(RACE, -1));
      expect(nextWeek(noRun, before, AFTER).raceWeek, kind).toBeUndefined();
    }
  });

  it("and for someone who said nothing, or was running easily", () => {
    const noRun = { ...raceWeek, recentRuns: [] };
    expect(nextWeek(noRun, raceWeek.state, AFTER).raceWeek).toBe("after");
    for (const kind of ["sore", "cold"] as const) {
      const eased = said(raceWeek, raceWeek.state, kind, LAST_WEEK);
      expect(nextWeek(noRun, eased, AFTER).raceWeek, kind).toBe("after");
    }
    // Better on the morning of the race: they may have run it.
    const back = {
      ...raceWeek.state,
      runsOff: [{ from: LAST_WEEK, until: RACE }],
    };
    expect(nextWeek(noRun, back, AFTER).raceWeek).toBe("after");
  });

  it("never takes runs that couldn't be read for none", () => {
    const paused = said(saidOn, saidOn.state, "stopped", plus(AFTER, -21));
    const inRaceWeek = openedTo(paused, LAST_WEEK);
    const unread = { ...saidOn, recentRuns: null };
    expect(nextWeek(unread, inRaceWeek, AFTER).raceWeek).toBe("after");
  });

  it("says the same once the server has let the race go", () => {
    const { decideReconciliationActions } = createRequire(import.meta.url)(
      "../../../../functions/lib/raceReconciliation"
    ) as {
      decideReconciliationActions: (
        profile: unknown,
        state: unknown,
        runs: unknown[],
        nowMs: number
      ) => {
        payload: Partial<ProgramState> | null;
        profilePayload: Partial<UserProfile> | null;
      };
    };
    const paused = said(saidOn, saidOn.state, "stopped", plus(AFTER, -21));
    const inRaceWeek = openedTo(paused, LAST_WEEK);
    const day = plus(RACE, 16);
    const { payload, profilePayload } = decideReconciliationActions(
      saidOn.profile,
      inRaceWeek,
      [],
      Date.parse(`${day}T04:00:00Z`)
    );
    expect(payload?.runPlan?.raceGoal).toBeNull();
    expect(payload?.runPlan?.pause).toBeNull();
    // The app, not opened since race week, in free running: it reads no runs.
    const later = rollLiftWeeks(
      { ...inRaceWeek, ...payload },
      { ...saidOn.profile, ...profilePayload },
      AFTER
    ).state;
    expect(later.raceWeek).toBeUndefined();
    expect(legLoads(later).sort()).toEqual([...ownLegs].sort());
  });

  it("gives the lifts back when the next race is saved on race day", () => {
    const paused = said(saidOn, saidOn.state, "stopped", plus(AFTER, -21));
    const inRaceWeek = openedTo(paused, LAST_WEEK);
    const save = (runs: readonly DatedRun[]) => {
      const { profile } = saidOn;
      return buildPlan({
        primaryGoal: profile.primaryGoal ?? "general",
        experience: "intermediate",
        nutritionPhase: "recomp",
        bodyweightKg: 74,
        liftDays: 3,
        equipment: "full_gym",
        sessionMinutes: inRaceWeek.sessionMinutes,
        runMode: "race_prep",
        weeklyRunDays: 4,
        raceGoal: { distance: "half", targetDate: plus(RACE, 20 * 7) },
        injuries: [],
        currentDate: RACE,
        weekSchedule: profile.weekSchedule,
        existingState: inRaceWeek,
        preserveHistory: true,
        recentRuns: runs,
      } as unknown as Parameters<typeof buildPlan>[0]).programState;
    };
    const saved = save([]);
    expect(saved.raceRun).toBeUndefined();
    expect(saved.raceWeek).toBeUndefined();
    expect(saved.currentPhase).toBe("progression");
    expect(saved.workouts.some((day) => day.skipped)).toBe(false);
    for (const ex of saved.workouts.flatMap((day) => day.exercises)) {
      expect(ex.sets, ex.exerciseId).toBe(ex.baseSets ?? ex.sets);
      expect(ex.preDeloadWeight, ex.exerciseId).toBeUndefined();
    }
    // Run that afternoon, it still brings the light week.
    expect(saved.raceUnrun?.targetDate).toBe(RACE);
    const ran = nextWeek({ ...saidOn, recentRuns: [theRace] }, saved, AFTER);
    expect(ran.raceWeek).toBe("after");
    expect(ran.raceRun?.targetDate).toBe(RACE);
    expect(
      nextWeek({ ...saidOn, recentRuns: [] }, saved, AFTER).raceWeek
    ).toBeUndefined();
    // A plan saved after its week's last run day holds next week's runs
    // already. Only the lifts move on that Monday, and they are told of the
    // race's run too.
    const ahead: ProgramState = {
      ...saved,
      runDays: [],
      runPlan: { ...saved.runPlan!, emptyRunWeekKey: AFTER },
    };
    expect(ahead.liftWeekKey).toBe(LAST_WEEK);
    const goal = { distance: "half" as const, targetDate: plus(RACE, 140) };
    const moved = (runs: readonly DatedRun[]) =>
      rollRunWeeks(
        ahead,
        { ...saidOn.profile, raceGoal: goal },
        AFTER,
        "none",
        runs
      );
    expect(moved([theRace])).toMatchObject({
      weeks: 1,
      state: { liftWeekKey: AFTER, raceWeek: "after" },
    });
    expect(moved([]).weeks).toBe(1);
    expect(moved([]).state.raceWeek).toBeUndefined();
    expect(save([theRace]).raceRun).toMatchObject({
      distance: "marathon",
      targetDate: RACE,
    });
  });
});

describe("Sunday's long run on Monday, on a plan that lifts that day", () => {
  it("leaves the lifts as they were where every session works the legs (H3's Sunday, D4's Monday)", () => {
    const sunday = plus(START, 9 * 7 - 1);
    const { state, profile } = week10;
    const long = state.runDays!.find(
      (run) => run.date === sunday && isLongScheduledRun(run)
    );
    expect(long).toBeDefined();
    const schedule = profile.weekSchedule!;
    const waiting = carriedToMonday(state, long!.id!, sunday, schedule)!;
    expect(lifts(waiting)).toEqual(lifts(state));
    const next = plus(sunday, 1);
    const plain = nextWeek(week10, state, next);
    const carried = nextWeek(week10, waiting, next);
    expect(carried.runDays?.filter((run) => run.date === next)).toEqual([
      expect.objectContaining({ id: long!.id }),
    ]);
    expect(lifts(carried)).toEqual(lifts(plain));
  });
});
