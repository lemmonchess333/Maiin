/**
 * The lifts of the weeks after a race (H3, `afterRace.ts`) beside what the
 * person tells the plan about their runs (D1, D2, D4), and beside a new race
 * picked while they recover (C2). They were built
 * apart. The race's weeks change the lifts and the rest change the runs, so
 * neither may move the other's: legs stay light after a marathon whatever is
 * said about the runs, and one illness doesn't take them down twice.
 */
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
import { buildPlan } from "../planBuilder";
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
    localWeekKey(parseLocalDate(day))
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
      expect(runs.length, day).toBeGreaterThan(0);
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

describe("Sunday's long run on Monday, on a plan that lifts that day", () => {
  it("leaves the week's lifts as they were (H3's Sunday, D4's Monday)", () => {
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
