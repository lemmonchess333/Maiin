import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import {
  BONE_QUESTION,
  PAUSE_CHECK,
  PAUSE_REASONS,
  PAUSE_REFUSED,
  PAUSE_SAFETY,
  PAUSE_SAVED,
  PAUSE_STATUS,
  boneQuestionDue,
  pauseQuestionDue,
  runsOffInWeek,
  type RunPauseKind,
} from "@/lib/runPause";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { SILENT_KNEE_HALF } from "@/test/sim/actionPersonas";
import { BUILD_10K_NO_DATE, HALF_ON_3_DAYS } from "@/test/sim/runPersonas";
import { simulateLiftSeason, type LiftPersona } from "@/test/sim/liftSeason";
import { returnWeekNote } from "@/lib/returnRunWhy";
import { comingBackOn } from "../layoffDetection";
import type { DatedRun, LayoffClass } from "../layoffDetection";
import { layoutRunWeek } from "../layoutRunWeek";
import { raceWeekNeedsBuilding } from "../programMaintenance";
import type { ProgramState, ScheduledRunDay } from "../programTypes";
import { raceWeeksAhead } from "../raceWeeksAhead";
import { returnWeekOf } from "../returnWeek";
import {
  betterPlan,
  pauseSavedAs,
  changedPause,
  pausedPlan,
  stillPaused,
  type RunPauseChange,
} from "../runPauseChange";
import { starterWeekFrom } from "../starterWeek";
import {
  rebuiltFromToday,
  rebuiltOnReturn,
  rollRunWeeks,
} from "../weekRollover";
import { keepPause } from "../pausedRunWeek";

/**
 * "Something hurts" and "I'm ill" (D2), on plans the app really built: a
 * season is run to a Monday, and what the person says is put on the plan it
 * reached.
 */

interface Home {
  date: string;
  state: ProgramState;
  profile: UserProfile;
  recentRuns: readonly DatedRun[] | null;
  recentLayoff: LayoffClass;
}

const START = "2026-03-09";
const plus = (day: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(day), days));

function homeOn(persona: LiftPersona, date: string): Home {
  let home: Home | null = null;
  simulateLiftSeason(persona, {
    weeks:
      Math.ceil(
        (parseLocalDate(date).getTime() - parseLocalDate(START).getTime()) /
          (7 * 86_400_000)
      ) + 1,
    seed: 3,
    observeHome: (h) => {
      if (h.date === date)
        home = { ...h, state: JSON.parse(JSON.stringify(h.state)) };
    },
  });
  if (!home) throw new Error(`no ${date} in the season`);
  return home;
}

/** A marathon on five days, about 5 hours a week. */
const MARATHON: LiftPersona = {
  ...HALF_ON_3_DAYS,
  name: "pause-marathon",
  answers: {
    ...HALF_ON_3_DAYS.answers,
    weeklyRunDays: 5,
    raceDistance: "marathon",
    raceTargetDate: plus(START, 17 * 7 + 6),
  },
  running: {
    ...HALF_ON_3_DAYS.running!,
    runShare: 1,
    runner: { vdot: 46, weeklyMinutes: 320, runningWeeks: 200 },
  },
};
const WEEK_10 = plus(START, 9 * 7);
const race = homeOn(MARATHON, WEEK_10);
const rolling = homeOn(BUILD_10K_NO_DATE, plus(START, 6 * 7));

const template = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;
const sessions = (state: ProgramState | null) =>
  (state?.runDays ?? []).map((run) => run.userOverride || run.templateId);
const types = (state: ProgramState | null) =>
  new Set(sessions(state).map((id) => template(id).type));
const minutes = (runs: readonly ScheduledRunDay[]) =>
  runs.reduce(
    (sum, run) => sum + template(run.templateId).estimatedDuration,
    0
  );
const longKm = (state: ProgramState | null) =>
  Math.max(
    0,
    ...sessions(state)
      .map(template)
      .filter((t) => t.type === "long")
      .map((t) => t.config.targetDistanceKm ?? 0)
  );
/** A week's runs, each done as planned. */
const ranAll = (runs: readonly ScheduledRunDay[]): DatedRun[] =>
  runs
    .map((day) => {
      const { type, config, estimatedDuration } = template(day.templateId);
      return {
        date: day.date!,
        distance: (config.targetDistanceKm ?? estimatedDuration / 5.5) * 1000,
        duration: estimatedDuration * 60,
        templateId: day.templateId,
        activityType: type,
      } as unknown as DatedRun;
    })
    .reverse();
const readingOf = (home: Home, today = home.date) => ({
  today,
  recentLayoff: home.recentLayoff,
  recentRuns: home.recentRuns,
});
const say = (home: Home, kind: RunPauseKind, today = home.date) =>
  pausedPlan(home.state, home.profile, kind, readingOf(home, today))!;
const intoWeek = (home: Home, state: ProgramState, today: string) =>
  rollRunWeeks(state, home.profile, today, home.recentLayoff, home.recentRuns)
    .state;

/** The plan rolled on to `today`, a Monday, with `runs` read. */
const rolledTo = (
  home: Home,
  state: ProgramState,
  today: string,
  runs: readonly DatedRun[]
) => rollRunWeeks(state, home.profile, today, "none", runs).state;

describe("the plans the answers are given on", () => {
  it("hold faster runs and a long one", () => {
    for (const home of [race, rolling]) {
      expect([...types(home.state)]).toContain("long");
      expect(
        types(home.state).has("tempo") || types(home.state).has("intervals")
      ).toBe(true);
    }
  });
});

describe.each([
  ["a race plan", race],
  ["a plan with no race date", rolling],
] as const)("on %s", (_name, home) => {
  it("sore: every run is easy, and the long run two rungs shorter", () => {
    const paused = say(home, "sore");
    expect([...types(paused)].sort()).toEqual(["easy", "long"]);
    for (const id of sessions(paused))
      expect(id).not.toMatch(/strides|pickups|_mp|_hmp|trial|hill/);
    expect(paused.runDays).toHaveLength(home.state.runDays!.length);
    expect(longKm(paused)).toBeLessThanOrEqual(longKm(home.state) - 4);
  });

  it("sore: the long run stays there, week after week", () => {
    const paused = say(home, "sore");
    let state = paused;
    for (let week = 1; week <= 3; week++) {
      state = intoWeek(home, state, plus(home.date, 7 * week));
      expect(state.runPlan?.pause?.kind).toBe("sore");
      // At the ladder's foot the long run is an easy one, shorter still.
      for (const type of types(state)) expect(["easy", "long"]).toContain(type);
      expect(longKm(state)).toBeLessThanOrEqual(longKm(paused));
    }
  });

  it.each(["stopped", "ill"] as const)(
    "%s: the runs are off from today, and in the weeks after",
    (kind) => {
      const thursday = plus(home.date, 3);
      const paused = say(home, kind, thursday);
      expect(paused.runDays!.every((run) => run.date! < thursday)).toBe(true);
      expect(paused.runDays).toEqual(
        home.state.runDays!.filter((run) => run.date! < thursday)
      );
      const next = intoWeek(home, paused, plus(home.date, 7));
      expect(next.runDays).toEqual([]);
      const later = intoWeek(home, next, plus(home.date, 21));
      expect(later.runDays).toEqual([]);
      expect(later.runPlan?.pause?.kind).toBe(kind);
      expect(later.runPlan?.currentWeek).toBe(
        (home.state.runPlan!.currentWeek ?? 0) + 3
      );
    }
  );

  it("sore: never more running than before it, nor a longer run", () => {
    // Three easy runs a week of 30 minutes for a month.
    const easy = [1, 3, 5].flatMap((day) =>
      [1, 2, 3, 4].map((week) => ({
        date: plus(home.date, day - 7 * week),
        duration: 1800,
        distance: 5000,
        activityType: "easy",
      }))
    );
    const lately = { ...home, recentRuns: easy as DatedRun[] };
    let state = say(lately, "sore");
    expect(state.runPlan!.pause!.most).toEqual({ week: 90, run: 30 });
    for (let week = 0; week < 3; week++) {
      if (week > 0) state = intoWeek(lately, state, plus(home.date, 7 * week));
      const own = state.runDays!;
      expect(minutes(own)).toBeLessThanOrEqual(90);
      for (const run of own) expect(minutes([run])).toBeLessThanOrEqual(30);
      expect(own.length).toBeGreaterThan(0);
      // Two weeks of it: a day between the runs.
      if (week === 2)
        own.forEach((run, i) => {
          if (i > 0) expect(run.date! > plus(own[i - 1].date!, 1)).toBe(true);
        });
    }
  });

  it("a cold: easy runs of half the length", () => {
    const paused = say(home, "cold");
    expect([...types(paused)]).toEqual(["easy"]);
    paused.runDays!.forEach((run, i) =>
      expect(template(run.templateId).estimatedDuration).toBeLessThanOrEqual(
        // 20 minutes at the least.
        Math.max(
          20,
          template(home.state.runDays![i].templateId).estimatedDuration / 2
        )
      )
    );
  });

  it("better: the same days off give no more running than saying nothing", () => {
    // The plan had no runs on it to miss, which is what tells a break from a
    // week off for anyone else (`isReturnFrom`).
    // An illness starts lower, and is never given more for having been said.
    const noMore = (told: ProgramState, silent: ProgramState, at: string) => {
      expect(minutes(told.runDays!), at).toBeLessThanOrEqual(
        minutes(silent.runDays!) + 5
      );
      expect(longKm(told), at).toBeLessThanOrEqual(longKm(silent));
    };
    for (const weeks of [2, 3, 4, 6]) {
      const at = `${String(weeks)} weeks`;
      const back = plus(home.date, 7 * weeks);
      const reading = {
        ...readingOf(home, back),
        recentLayoff: "none" as const,
      };
      let told = betterPlan(
        intoWeek(home, say(home, "ill"), back),
        home.profile,
        reading
      )!;
      let silent = intoWeek(home, home.state, back);
      expect(told.runPlan!.comingBack, at).toMatchObject(
        silent.runPlan!.comingBack!
      );
      noMore(told, silent, at);
      // And each week after, with every run of it done.
      let runs = home.recentRuns!;
      for (let week = 1; week <= 7; week++) {
        runs = [...ranAll(silent.runDays!), ...runs].slice(0, 20);
        const next = (state: ProgramState) =>
          rollRunWeeks(state, home.profile, plus(back, 7 * week), "none", runs)
            .state;
        told = next(told);
        silent = next(silent);
        noMore(told, silent, `${at}, week ${String(week + 1)}`);
      }
    }
  });

  it("better: a day or two off is given the shortest return", () => {
    // Said on Monday, better on Thursday: no break by itself, and the first
    // run is easy, with two days before anything harder.
    const thursday = plus(home.date, 3);
    const better = betterPlan(
      say(home, "ill"),
      home.profile,
      readingOf(home, thursday)
    )!;
    expect(better.runPlan!.comingBack!.daysOff).toBe(7);
    const ahead = better.runDays!.filter((run) => run.date! >= thursday);
    expect(ahead[0].type).toBe("easy");
    const hard = ahead.filter((run) =>
      ["tempo", "intervals"].includes(run.type)
    );
    expect(hard.length).toBeLessThanOrEqual(1);
    for (const run of hard)
      expect(run.date! >= plus(ahead[0].date!, 2)).toBe(true);
    // Still not run on Saturday: a day more off is a day more, and no more.
    const saturday = plus(thursday, 2);
    const later = comingBackOn(home.recentRuns!, saturday, better)!;
    expect(later.daysOff).toBe(7);
  });

  it("better: easy running through it is no gap, and holds the hard runs a week", () => {
    for (const [days, of] of [
      [7, 1],
      [14, 2],
    ] as const) {
      const back = plus(home.date, days);
      const paused = intoWeek(home, say(home, "sore"), back);
      const runs = [
        ...ranAll(say(home, "sore").runDays!),
        ...(days > 7
          ? ranAll(
              intoWeek(home, say(home, "sore"), plus(home.date, 7)).runDays!
            )
          : []),
        ...home.recentRuns!,
      ]
        .sort((a, b) => b.date!.localeCompare(a.date!))
        .slice(0, 20);
      const reading = { ...readingOf(home, back), recentRuns: runs };
      const better = betterPlan(paused, home.profile, reading)!;
      const comingBack = better.runPlan!.comingBack!;
      expect(comingBack.daysOff, String(days)).toBe(7);
      const first = returnWeekOf(comingBack, back)!;
      expect(first).toMatchObject({ share: 1, of, hard: 0 });
      expect(types(better).has("tempo")).toBe(false);
      expect(types(better).has("intervals")).toBe(false);
      expect(returnWeekNote(comingBack, back, better.runDays!)).toBe(
        "First week back: every run is easy."
      );
      const next = intoWeek(
        { ...home, recentRuns: runs },
        better,
        plus(back, 7)
      );
      const hard = sessions(next).filter((id) =>
        ["tempo", "intervals"].includes(template(id).type)
      );
      expect(hard.length).toBeLessThanOrEqual(1);
    }
  });

  it("off, then a cold: the week is a return's, at half the length", () => {
    const back = plus(home.date, 21);
    const reading = readingOf(home, back);
    const off = intoWeek(home, say(home, "ill"), back);
    const cold = pausedPlan(off, home.profile, "cold", reading)!;
    const better = betterPlan(off, home.profile, reading)!;
    expect(minutes(cold.runDays!)).toBeLessThan(minutes(better.runDays!));
    expect(cold.runPlan!.comingBack!.daysOff).toBe(
      better.runPlan!.comingBack!.daysOff
    );
    // Better a few days on: what was left of the days off still counts.
    const friday = plus(back, 4);
    const ran = [
      ...ranAll(cold.runDays!.filter((run) => run.date! < friday)),
      ...home.recentRuns!,
    ].slice(0, 20);
    const after = betterPlan(cold, home.profile, {
      ...reading,
      today: friday,
      recentRuns: ran,
    })!;
    expect(after.runPlan!.comingBack!.daysOff).toBeGreaterThan(14);
    expect(after.runPlan!.comingBack!.pausedFrom).toBe(home.date);
  });

  it("better: the starting point and the block's inputs are as they were", () => {
    const back = plus(home.date, 14);
    for (const kind of ["sore", "ill"] as const) {
      const paused = intoWeek(home, say(home, kind), back);
      expect(paused.runPlan?.blockInputs).toEqual(
        home.state.runPlan?.blockInputs
      );
      const better = betterPlan(paused, home.profile, readingOf(home, back))!;
      expect(better.runPlan?.blockInputs).toEqual(
        home.state.runPlan?.blockInputs
      );
      expect(better.runPlan?.totalWeeks).toBe(home.state.runPlan?.totalWeeks);
      expect(better.runPlan?.shortBase).toBe(home.state.runPlan?.shortBase);
    }
  });

  it("nothing that builds the week again brings a hard run back", () => {
    const paused = say(home, "sore");
    const wednesday = plus(home.date, 2);
    const again = rebuiltFromToday(
      paused,
      home.profile,
      wednesday,
      home.recentLayoff,
      home.recentRuns
    )!;
    // The week as it stood is only good until it is built again.
    const { undo: _undo, ...pause } = paused.runPlan!.pause!;
    expect(again.runPlan?.pause).toEqual(pause);
    for (const type of types(again)) expect(["easy", "long"]).toContain(type);
    const laid = layoutRunWeek({
      base: paused,
      profile: home.profile,
      weekSchedule: home.profile.weekSchedule!,
      weeklyRunDays: 4,
      today: wednesday,
      weekStart: home.date,
      recentLayoff: home.recentLayoff,
      recentRuns: home.recentRuns,
    });
    expect(laid.runPlan?.pause).toEqual(pause);
    for (const run of laid.runDays)
      expect(["easy", "long"]).toContain(run.type);
    expect(
      rebuiltOnReturn(paused, home.profile, wednesday, "none", home.recentRuns)
    ).toBeNull();
  });
});

describe("the long run after a pause", () => {
  it("climbs a rung at a time, not to the plan's in one", () => {
    // Five weeks sore, the runs done as eased, then better.
    let state = say(race, "sore");
    const done: DatedRun[] = [...race.recentRuns!];
    const run = (runs: readonly ScheduledRunDay[]) => {
      for (const day of runs)
        done.push({
          date: day.date!,
          distance:
            (template(day.templateId).config.targetDistanceKm ??
              template(day.templateId).estimatedDuration / 5.5) * 1000,
          duration: template(day.templateId).estimatedDuration * 60,
          templateId: day.templateId,
        } as unknown as DatedRun);
    };
    const latest = () =>
      [...done].sort((a, b) => b.date!.localeCompare(a.date!)).slice(0, 20);
    const roll = (today: string) =>
      (state = rollRunWeeks(
        state,
        race.profile,
        today,
        "none",
        latest()
      ).state);
    for (let week = 1; week <= 5; week++) {
      run(state.runDays!);
      roll(plus(WEEK_10, 7 * week));
    }
    const back = plus(WEEK_10, 35);
    state = betterPlan(state, race.profile, {
      today: back,
      recentLayoff: "none",
      recentRuns: latest(),
    })!;
    let highest = 0;
    for (const day of latest())
      highest = Math.max(
        highest,
        day.templateId?.startsWith("long") && day.date! >= WEEK_10
          ? template(day.templateId).config.targetDistanceKm!
          : 0
      );
    expect(longKm(state)).toBeLessThanOrEqual(longKm(race.state));
    expect(highest).toBe(state.runPlan ? longKm(say(race, "sore")) : 0);
    for (let week = 1; week <= 3; week++) {
      run(state.runDays!);
      const before = longKm(state);
      roll(plus(back, 7 * week));
      expect(longKm(state)).toBeLessThanOrEqual(Math.max(before, highest) + 2);
    }
  });

  it("climbs from the one the pause held, when it began inside a way back", () => {
    // Four weeks off early in the plan, then sore from the first day back
    // for three weeks. The longest run before all of it is by then two
    // months old: a week after "Better" the plan gave 12 km after 8.
    const early = homeOn(SILENT_KNEE_HALF, plus(START, 2 * 7));
    const done: DatedRun[] = [...early.recentRuns!];
    const latest = () =>
      [...done].sort((a, b) => b.date!.localeCompare(a.date!)).slice(0, 20);
    const back = plus(early.date, 28);
    let state = rolledTo(early, early.state, back, latest());
    const week = () => {
      done.push(...ranAll(state.runDays!));
      return longKm(state);
    };
    const longest: number[] = [];
    state = pausedPlan(state, early.profile, "sore", {
      today: back,
      recentLayoff: "none",
      recentRuns: latest(),
    })!;
    for (let i = 1; i <= 3; i++) {
      longest.push(week());
      state = rolledTo(early, state, plus(back, 7 * i), latest());
    }
    const better = plus(back, 21);
    state = betterPlan(state, early.profile, {
      today: better,
      recentLayoff: "none",
      recentRuns: latest(),
    })!;
    expect(state.runPlan?.comingBack?.left).toBeGreaterThan(0);
    for (let i = 1; i <= 3; i++) {
      const held = Math.max(...longest);
      // 6 km is the ladder's lowest rung, over the easy run of one held low.
      expect(longKm(state)).toBeLessThanOrEqual(Math.max(6, held + 2));
      longest.push(week());
      state = rolledTo(early, state, plus(better, 7 * i), latest());
    }
    // It does climb.
    expect(longest.at(-1)).toBeGreaterThan(longest[2]);
  });
});

describe("a starter goal", () => {
  const schedule = race.profile.weekSchedule!;
  const profile = {
    ...race.profile,
    runMode: "starter" as const,
    raceGoal: undefined,
  };
  const starter = {
    ...race.state,
    ...starterWeekFrom({ weekSchedule: schedule, stage: 5, today: WEEK_10 }),
  } as ProgramState;
  const reading = {
    today: WEEK_10,
    recentLayoff: "none" as const,
    recentRuns: [],
  };

  it("runs the stage before while something is sore, and holds its own", () => {
    const paused = pausedPlan(starter, profile, "sore", reading)!;
    expect(new Set(sessions(paused))).toEqual(new Set(["run_walk_4"]));
    const next = rollRunWeeks(
      paused,
      profile,
      plus(WEEK_10, 7),
      "none",
      []
    ).state;
    expect(next.runPlan?.stage).toBe(5);
    expect(next.runPlan?.pause?.kind).toBe("sore");
  });

  it("runs the ladder's first session with a cold, and none when ill", () => {
    const cold = pausedPlan(starter, profile, "cold", reading)!;
    expect(new Set(sessions(cold))).toEqual(new Set(["run_walk_1"]));
    const ill = pausedPlan(starter, profile, "ill", reading)!;
    expect(ill.runDays).toEqual([]);
    const better = betterPlan(ill, profile, reading)!;
    expect(sessions(better)).toEqual(sessions(starter));
    expect(better.runPlan).toMatchObject({ mode: "starter", stage: 5 });
    expect(better.runPlan?.pause).toBeUndefined();
  });
});

describe("back after a bone injury", () => {
  it("keeps the run weekdays its weeks held no run on, for the streak", () => {
    // Five run days, and three runs a week on the ladder.
    const ladder = keepPause(
      race.state,
      { kind: "ladder", since: WEEK_10, askedWeek: WEEK_10, stage: 2 },
      { from: WEEK_10, weekSchedule: race.profile.weekSchedule! }
    );
    const held = new Set(ladder.runDays!.map((run) => run.date));
    const rested = race.state
      .runDays!.map((run) => run.date!)
      .filter((day) => !held.has(day));
    expect(rested).toHaveLength(2);
    let state = intoWeek(race, ladder, plus(WEEK_10, 7));
    expect(state.restedRunDays).toEqual(rested);
    // Ten weeks on they are still there, and after ninety days they are not.
    for (let week = 2; week <= 10; week++)
      state = intoWeek(race, state, plus(WEEK_10, 7 * week));
    expect(state.restedRunDays).toEqual(expect.arrayContaining(rested));
    for (let week = 11; week <= 15; week++)
      state = intoWeek(race, state, plus(WEEK_10, 7 * week));
    expect(state.restedRunDays).not.toContain(rested[0]);
  });

  it("goes on past the race: the ladder's weeks, then a plan with no date", () => {
    const target = race.profile.raceGoal!.targetDate;
    const raceWeek = localWeekKey(parseLocalDate(target));
    const onLadder = (stage: number) =>
      keepPause(
        {
          ...race.state,
          runPlan: { ...race.state.runPlan!, emptyRunWeekKey: raceWeek },
          runDays: [],
        },
        {
          kind: "ladder",
          since: raceWeek,
          askedWeek: raceWeek,
          stage,
          stageStartedWeek: raceWeek,
        },
        { from: raceWeek, weekSchedule: race.profile.weekSchedule! }
      );
    const paused = onLadder(4);
    const rolled = rollRunWeeks(
      paused,
      race.profile,
      plus(raceWeek, 14),
      "none",
      ranAll(paused.runDays!)
    );
    expect(rolled.weeks).toBe(2);
    expect(rolled.isRaceLetGo).toBe(true);
    expect(rolled.state.runPlan).toMatchObject({
      mode: "rolling",
      rollingGoal: "keep_fit",
      pause: { kind: "ladder" },
    });
    expect(rolled.state.runPlan?.raceGoal).toBeUndefined();
    expect(sessions(rolled.state).length).toBeGreaterThan(0);
    for (const id of sessions(rolled.state)) expect(id).toMatch(/^run_walk_/);
    // The write takes the race off the profile, and the week moves on from it.
    const free = { ...race.profile, runMode: "freeform", raceGoal: null };
    expect(
      rollRunWeeks(
        rolled.state,
        free as typeof race.profile,
        plus(raceWeek, 21),
        "none",
        []
      ).state.runPlan?.pause?.kind
    ).toBe("ladder");
    // A cold on race day is over with the race's own ending.
    const cold = {
      ...paused,
      runPlan: {
        ...paused.runPlan!,
        pause: { ...paused.runPlan!.pause!, kind: "cold" as const },
      },
    };
    expect(
      rollRunWeeks(cold, race.profile, plus(raceWeek, 14), "none", []).weeks
    ).toBe(0);
  });

  it("is asked about once, three weeks into a stop", () => {
    const stopped = say(race, "stopped");
    const pause = stopped.runPlan!.pause!;
    expect(boneQuestionDue(pause, plus(WEEK_10, 20))).toBe(false);
    expect(boneQuestionDue(pause, plus(WEEK_10, 21))).toBe(true);
    const answered = stillPaused(stopped, plus(WEEK_10, 21), { bone: true })!;
    expect(boneQuestionDue(answered.runPlan!.pause!, plus(WEEK_10, 28))).toBe(
      false
    );
    expect(
      boneQuestionDue(say(race, "ill").runPlan!.pause!, plus(WEEK_10, 40))
    ).toBe(false);
  });

  it("is asked about while the runs are only eased too, and a yes takes them off", () => {
    const sore = say(race, "sore");
    const day = plus(WEEK_10, 21);
    expect(boneQuestionDue(sore.runPlan!.pause!, plus(day, -1))).toBe(false);
    expect(boneQuestionDue(sore.runPlan!.pause!, day)).toBe(true);
    const later = intoWeek(race, sore, day);
    const answer = (bone: boolean) =>
      changedPause(
        later,
        race.profile,
        { kind: "same", bone },
        readingOf(race, day)
      )!;
    expect(answer(true).runPlan!.pause).toMatchObject({
      kind: "stopped",
      bone: true,
    });
    expect(answer(true).runDays).toEqual([]);
    expect(answer(false).runPlan!.pause!.kind).toBe("sore");
  });

  it("is run and walk on alternate days, a stage at a time, then the plan", () => {
    const stopped = say(rolling, "stopped");
    const monday = plus(rolling.date, 28);
    let state = pausedPlan(
      intoWeek(rolling, stopped, monday),
      rolling.profile,
      "ladder",
      { today: monday, recentLayoff: "detrained", recentRuns: [] }
    )!;
    const runs: DatedRun[] = [];
    for (let stage = 1; stage <= 9; stage++) {
      expect(state.runPlan?.pause?.stage).toBe(stage);
      const days = state.runDays!;
      expect(days.length).toBeGreaterThanOrEqual(2);
      days.forEach((day, i) => {
        expect(day.templateId).toMatch(/^run_(walk|nonstop)_/);
        if (i > 0)
          expect(day.date! > plus(days[i - 1].date!, 1), day.date).toBe(true);
        runs.unshift({
          date: day.date!,
          templateId: day.templateId,
          duration: template(day.templateId).estimatedDuration * 60,
          distance: 4000,
          ranAll: "all",
        } as unknown as DatedRun);
      });
      state = rollRunWeeks(
        state,
        rolling.profile,
        plus(monday, 7 * stage),
        "none",
        runs.slice(0, 20)
      ).state;
    }
    // The ladder is done: the plan's own runs, easy, by the weeks a break of
    // that length gives, and the long run a rung past the ladder's 30
    // minutes.
    expect(state.runPlan?.pause).toBeUndefined();
    expect(types(state).has("tempo")).toBe(false);
    expect(types(state).has("intervals")).toBe(false);
    const first = minutes(state.runDays!);
    const next = rollRunWeeks(
      state,
      rolling.profile,
      plus(monday, 7 * 10),
      "none",
      runs.slice(0, 20)
    ).state;
    expect(minutes(next.runDays!)).toBeLessThanOrEqual(first * 1.2);
    // A day between the runs for two weeks, then one more a week, an easier
    // fourth week, and no hills for eight.
    let week = state;
    let read = runs;
    const weeks: ProgramState[] = [];
    for (let i = 0; i < 8; i++) {
      if (i > 0)
        week = rollRunWeeks(
          week,
          rolling.profile,
          plus(monday, 7 * (9 + i)),
          "none",
          read.slice(0, 20)
        ).state;
      weeks.push(week);
      read = [...ranAll(week.runDays!), ...read];
      expect(sessions(week).join(), `week ${String(i + 1)}`).not.toMatch(
        /hills|trial/
      );
      const hard = sessions(week).filter((id) =>
        ["tempo", "intervals"].includes(template(id).type)
      );
      expect(hard.length).toBeLessThanOrEqual(1);
    }
    for (const spaced of weeks.slice(0, 2))
      spaced.runDays!.forEach((run, i, all) => {
        if (i > 0) expect(run.date! > plus(all[i - 1].date!, 1)).toBe(true);
      });
    const counts = weeks.map((w) => w.runDays!.length);
    counts.forEach((count, i) => {
      if (i > 0) expect(count).toBeLessThanOrEqual(counts[i - 1] + 1);
    });
    expect(minutes(weeks[3].runDays!)).toBeLessThanOrEqual(
      minutes(weeks[2].runDays!)
    );
  });
});

describe("the plan around a pause", () => {
  /* B7: someone sore was told the 5 km was theirs to run: the easy run that
     offers a trial is a run a pause leaves as it is. */
  it.each(["sore", "cold"] as const)(
    "offers no time trial while the plan is paused (%s)",
    (kind) => {
      const [first, ...rest] = rolling.state.runDays!;
      const offered = {
        ...first,
        type: "easy",
        templateId: "easy_30",
        date: rolling.date,
        trainingBasis: {
          reason: "trialOffer" as const,
          originalTemplateId: "time_trial_5k",
          confirmedAt: rolling.date,
        },
      };
      const state = { ...rolling.state, runDays: [offered, ...rest] };
      const paused = pausedPlan(
        state,
        rolling.profile,
        kind,
        readingOf(rolling)
      )!;
      expect(paused.runDays!.length).toBeGreaterThan(0);
      expect(
        paused.runDays!.map((run) => run.trainingBasis?.reason)
      ).not.toContain("trialOffer");
    }
  );

  it("is not built again by the load, though its week is empty", () => {
    const paused = say(race, "ill");
    expect(paused.runDays).toEqual([]);
    expect(raceWeekNeedsBuilding(paused, race.profile, race.date)).toBe(false);
    expect(runsOffInWeek(paused, race.date)).toBe(true);
    expect(runsOffInWeek(paused, plus(race.date, -7))).toBe(false);
  });

  it("keeps race day", () => {
    const raceDay = {
      ...race.state.runDays![0],
      type: "race",
      templateId: "marathon_race",
      date: plus(WEEK_10, 6),
      id: "r",
    };
    const state = {
      ...race.state,
      runDays: [...race.state.runDays!.slice(0, 2), raceDay],
    };
    for (const kind of ["sore", "stopped", "ill", "cold"] as const)
      expect(
        pausedPlan(state, race.profile, kind, readingOf(race))!.runDays
      ).toContainEqual(raceDay);
  });

  it("leaves a run done or skipped as it was", () => {
    const [first, second, ...rest] = race.state.runDays!;
    const done = {
      ...first,
      status: "completed_exact" as const,
      completed: true,
    };
    const skipped = { ...second, status: "skipped" as const };
    const state = { ...race.state, runDays: [done, skipped, ...rest] };
    const paused = pausedPlan(state, race.profile, "ill", readingOf(race))!;
    expect(paused.runDays).toEqual([done, skipped]);
  });

  it("takes the easier week's undo with it, whose runs are the hard ones", () => {
    const state = {
      ...race.state,
      easeSnapshot: {
        weekNumber: 1,
        runDays: race.state.runDays!,
        appliedAt: 1,
      },
      deloadSnapshot: {
        weekNumber: 1,
        workouts: [],
        runDays: race.state.runDays!,
        appliedAt: 1,
      },
    } as unknown as ProgramState;
    const paused = pausedPlan(state, race.profile, "sore", readingOf(race))!;
    expect(paused.easeSnapshot).toBeUndefined();
    expect(paused.deloadSnapshot?.runDays).toEqual([]);
  });

  it("draws the weeks ahead as if it were better on Monday", () => {
    const ahead = raceWeeksAhead({
      profile: race.profile,
      programState: say(race, "ill"),
      recentLayoff: race.recentLayoff,
      recentRuns: race.recentRuns,
      today: race.date,
    });
    const asPlanned = raceWeeksAhead({
      profile: race.profile,
      programState: race.state,
      recentLayoff: race.recentLayoff,
      recentRuns: race.recentRuns,
      today: race.date,
    });
    expect(ahead).toHaveLength(asPlanned.length);
    expect(ahead[0].holds.long).not.toBeNull();
    expect(ahead.at(-1)?.holds.race).not.toBeNull();
  });

  it("asks again each Monday, not before", () => {
    const pause = say(race, "sore", plus(WEEK_10, 2)).runPlan!.pause!;
    expect(pauseQuestionDue(pause, plus(WEEK_10, 6))).toBe(false);
    expect(pauseQuestionDue(pause, plus(WEEK_10, 7))).toBe(true);
    const same = stillPaused(say(race, "sore"), plus(WEEK_10, 7))!;
    expect(pauseQuestionDue(same.runPlan!.pause!, plus(WEEK_10, 13))).toBe(
      false
    );
    expect(pauseQuestionDue(same.runPlan!.pause!, plus(WEEK_10, 14))).toBe(
      true
    );
  });

  it("goes from off to easy and back", () => {
    const off = say(race, "stopped");
    const easy = pausedPlan(off, race.profile, "sore", readingOf(race))!;
    expect(easy.runDays!.length).toBe(race.state.runDays!.length);
    expect([...types(easy)].sort()).toEqual(["easy", "long"]);
    const again = pausedPlan(easy, race.profile, "stopped", readingOf(race))!;
    expect(again.runDays).toEqual([]);
  });
});

describe("taken back the same day", () => {
  const better = (state: ProgramState, over: object = {}) =>
    betterPlan(state, race.profile, { ...readingOf(race), ...over })!;

  it("goes back to the week as it was, whatever else was said that day", () => {
    const cold = pausedPlan(
      say(race, "ill"),
      race.profile,
      "cold",
      readingOf(race)
    )!;
    expect(sessions(cold)).not.toEqual([]);
    const back = better(cold);
    expect(back.runDays).toEqual(race.state.runDays);
    expect(back.runPlan).toEqual(race.state.runPlan);
    expect(pauseSavedAs({ kind: "better" }, cold, back, race.date)).toBe(
      "takenBack"
    );
  });

  it("keeps a run done as it was eased, and its mark", () => {
    const sore = say(race, "sore");
    const eased = sore.runDays!.find(
      (run) =>
        run.templateId !==
        race.state.runDays!.find((own) => own.date === run.date)!.templateId
    )!;
    const today = eased.date!;
    // Said that morning, and the easy run marked done.
    const said = {
      ...sore,
      runPlan: {
        ...sore.runPlan!,
        pause: { ...sore.runPlan!.pause!, since: today },
      },
      manualCompletions: {
        [eased.id!]: { completedAt: 1 },
      } as unknown as ProgramState["manualCompletions"],
    };
    const back = better(said, { today });
    const run = back.runDays!.find((day) => day.date === today)!;
    expect(run.templateId).toBe(eased.templateId);
    expect(back.manualCompletions?.[run.id!]).toBeDefined();
  });
});

describe("what the plan remembers of the runs it took off", () => {
  it("keeps the day they came off, through a change and after Better", () => {
    const off = say(race, "ill");
    const easy = pausedPlan(off, race.profile, "cold", {
      ...readingOf(race),
      today: plus(WEEK_10, 3),
    })!;
    expect(easy.runPlan!.pause!.offFrom).toBe(WEEK_10);
    const back = betterPlan(easy, race.profile, {
      ...readingOf(race),
      today: plus(WEEK_10, 5),
    })!;
    // Off two days before: the way back starts low, eased since or not.
    expect(back.runPlan!.comingBack!.startsLow).toBe(true);
    // The stretch itself goes on the programme's record, where a week reads
    // it (`runsOffInWeek`).
    const said = (state: ProgramState, c: RunPauseChange, today: string) =>
      changedPause(state, race.profile, c, { ...readingOf(race), today })!;
    const eased = said(off, { kind: "pause", pause: "cold" }, plus(WEEK_10, 3));
    expect(eased.runsOff).toEqual([
      { from: WEEK_10, until: plus(WEEK_10, 3), lifts: true },
    ]);
    // Runs that were only eased were never off.
    const better = said(eased, { kind: "better" }, plus(WEEK_10, 5));
    expect(better.runsOff).toEqual(eased.runsOff);
  });

  it("doesn't ask about a bone injury again when the ladder hurts", () => {
    const ladder = pausedPlan(
      say(race, "stopped"),
      race.profile,
      "ladder",
      readingOf(race)
    )!;
    const again = pausedPlan(ladder, race.profile, "stopped", readingOf(race))!;
    expect(again.runPlan!.pause!.bone).toBe(true);
  });

  it("answers every change through one door, which takes the fell-behind prompt", () => {
    const behind: ProgramState = {
      ...race.state,
      pendingFellBehindPrompt: {
        weekKey: WEEK_10,
        completedRatio: 0,
        realRunCount: 0,
        weeklyTarget: 5,
      },
    };
    const change = (state: ProgramState, c: RunPauseChange) =>
      changedPause(state, race.profile, c, readingOf(race));
    const stopped = change(behind, { kind: "pause", pause: "stopped" })!;
    expect(stopped.pendingFellBehindPrompt).toBeUndefined();
    expect(stopped.runDays).toEqual([]);
    const same = change(stopped, { kind: "same", bone: false })!;
    expect(same.runPlan!.pause!.bone).toBe(false);
    expect(change(same, { kind: "better" })!.runPlan!.pause).toBeUndefined();
    // Nothing to end, or no runs read to size the easy week from.
    expect(change(race.state, { kind: "better" })).toBeNull();
    expect(
      changedPause(
        stopped,
        race.profile,
        { kind: "better" },
        {
          ...readingOf(race, plus(WEEK_10, 1)),
          recentRuns: null,
        }
      )
    ).toBeNull();
  });
});

/**
 * The words. Tropos says what the plan does and who to see. It names no
 * injury or illness of its own, and never treats, heals or diagnoses.
 */
describe("the words", () => {
  const said = JSON.stringify([
    PAUSE_SAFETY,
    PAUSE_REASONS,
    PAUSE_STATUS,
    BONE_QUESTION,
    PAUSE_CHECK,
    PAUSE_SAVED,
    PAUSE_REFUSED,
  ]);
  const sheet = ["AdjustWeekSheet", "RunPauseStep", "ProgrammeRunSection"].map(
    (name) =>
      [
        name,
        readFileSync(
          resolve(process.cwd(), `src/components/program/${name}.tsx`),
          "utf8"
        )
          // What is written about the screen is not on it.
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/^\s*\/\/.*$/gm, ""),
      ] as const
  );

  it.each([["runPause", said] as const, ...sheet])(
    "%s says nothing of an injury plan, treating, healing or a diagnosis",
    (_name, text) => {
      expect(text).not.toMatch(/injury plan|\btreat|\bheal(?!th)|diagnos/i);
      // Nor how long it takes, or that it will be fine.
      expect(text).not.toMatch(/recover in|back in \d|\bcure|\brehab/i);
    }
  );

  it("points at who can help, word for word", () => {
    const now =
      "Chest pain, fainting or trouble breathing: stop, and get medical help now.";
    expect(PAUSE_SAFETY).toEqual({
      hurts: [
        "See a physio or a doctor if it hurts to walk, wakes you at night, or lasts more than two weeks.",
        now,
      ],
      ill: [
        "See a doctor if you’re getting worse, or it lasts more than two weeks.",
        now,
      ],
    });
  });

  it("has no exclamation mark or em dash", () => {
    expect(said).not.toMatch(/[!\u2014]/);
  });
});
