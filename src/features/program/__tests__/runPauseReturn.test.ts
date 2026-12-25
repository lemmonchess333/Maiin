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
import type { RunPauseKind } from "@/lib/runPause";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { HALF_ON_3_DAYS } from "@/test/sim/runPersonas";
import { simulateLiftSeason, type LiftPersona } from "@/test/sim/liftSeason";
import type { DatedRun, LayoffClass } from "../layoffDetection";
import type { ProgramState, ScheduledRunDay } from "../programTypes";
import { betterPlan, pausedPlan } from "../runPauseChange";
import { rollRunWeeks } from "../weekRollover";

/**
 * The weeks after "Better" (D2), whatever day of the week it is said on and
 * however many days a week the person runs: a five-day plan had 26 km two
 * days after a fever, and a two-day one could open on its long run.
 */

const START = "2026-03-09";
const plus = (day: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(day), days));
const SAID = plus(START, 9 * 7);

interface Home {
  state: ProgramState;
  profile: UserProfile;
  recentRuns: readonly DatedRun[] | null;
  recentLayoff: LayoffClass;
}

const runnerOn = (days: number, raceDistance: "half" | "marathon") => {
  const persona: LiftPersona = {
    ...HALF_ON_3_DAYS,
    name: `better-on-${days}`,
    answers: {
      ...HALF_ON_3_DAYS.answers,
      weeklyRunDays: days,
      raceDistance,
      raceTargetDate: plus(START, 19 * 7 + 6),
    },
    running: {
      ...HALF_ON_3_DAYS.running!,
      runShare: 1,
      runner: { vdot: 46, weeklyMinutes: 60 * days, runningWeeks: 200 },
    },
  };
  let home: Home | null = null;
  simulateLiftSeason(persona, {
    weeks: 10,
    seed: 3,
    observeHome: (h) => {
      if (h.date === SAID)
        home = { ...h, state: JSON.parse(JSON.stringify(h.state)) };
    },
  });
  return home!;
};
const HOMES: Record<number, Home> = {
  2: runnerOn(2, "half"),
  3: runnerOn(3, "half"),
  5: runnerOn(5, "marathon"),
};

const template = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;
const sessionOf = (run: ScheduledRunDay) => run.userOverride || run.templateId;
const isPlainEasy = (run: ScheduledRunDay) => /^easy_\d+$/.test(sessionOf(run));
const minutesOf = (run: ScheduledRunDay) =>
  template(sessionOf(run)).estimatedDuration;
const asRun = (run: ScheduledRunDay): DatedRun => {
  const { config, estimatedDuration, type } = template(sessionOf(run));
  return {
    date: run.date!,
    distance: (config.targetDistanceKm ?? estimatedDuration / 5.5) * 1000,
    duration: estimatedDuration * 60,
    templateId: sessionOf(run),
    activityType: type,
  };
};

/** The runs of the four weeks from the day someone says Better, run as
 *  planned, a pause of `kind` having begun on `SAID`. */
function runsAfter(home: Home, kind: RunPauseKind, days: number) {
  let runs = [...(home.recentRuns ?? [])];
  const reading = (today: string) => ({
    today,
    recentLayoff: home.recentLayoff,
    recentRuns: runs,
  });
  const roll = (state: ProgramState, today: string) =>
    rollRunWeeks(state, home.profile, today, "none", runs).state;
  let state = pausedPlan(home.state, home.profile, kind, reading(SAID))!;
  const better = plus(SAID, days);
  const week = localWeekKey(parseLocalDate(better));
  const run = (from: string, until: string) => {
    const due = (state.runDays ?? []).filter(
      (day) => day.date! >= from && day.date! < until
    );
    runs = [...due.map(asRun).reverse(), ...runs];
    return due;
  };
  let from = SAID;
  for (let next = plus(SAID, 7); next <= week; next = plus(next, 7)) {
    run(from, next);
    from = next;
    state = roll(state, next);
  }
  run(from, better);
  state = betterPlan(state, home.profile, reading(better))!;
  const after: ScheduledRunDay[] = [];
  for (let i = 0; i < 4; i++) {
    const monday = plus(week, 7 * i);
    if (i > 0) state = roll(state, monday);
    after.push(...run(i === 0 ? better : monday, plus(monday, 7)));
  }
  return { better, after };
}

const CASES = [2, 3, 5].flatMap((perWeek) =>
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(
    (days) => [perWeek, days] as const
  )
);

describe("the first runs after Better", () => {
  it.each(CASES)(
    "on %i runs a week, %i days later: easy, whatever was wrong",
    (perWeek, days) => {
      for (const kind of ["ill", "stopped", "sore", "cold"] as const) {
        const { better, after } = runsAfter(HOMES[perWeek], kind, days);
        const [first] = after;
        const said = `${kind}, better on ${better}`;
        expect([said, isPlainEasy(first)]).toEqual([said, true]);
        // Runs that never came off have no low start.
        if (kind !== "ill" && kind !== "stopped") continue;
        expect([said, minutesOf(first) <= 30]).toEqual([said, true]);
        const within = (n: number) =>
          after.filter((run) => run.date! < plus(better, n));
        for (const run of within(7))
          expect(sessionOf(run)).toMatch(/^(easy|long)_\d+k?$/);
        for (const run of within(5)) expect(run.type).not.toBe("long");
        const long = after.find((run) => run.type === "long");
        if (long) expect(minutesOf(long)).toBeLessThanOrEqual(65);
      }
    }
  );

  it.each(CASES)(
    "on %i runs a week, %i days later: no hills or strides soon after pain",
    (perWeek, days) => {
      for (const kind of ["stopped", "sore"] as const) {
        const { better, after } = runsAfter(HOMES[perWeek], kind, days);
        const names = after.map(sessionOf);
        expect(names.join()).not.toMatch(/hills|climbs|downhill/);
        const hard = names.findIndex((id) =>
          ["tempo", "intervals"].includes(template(id).type)
        );
        if (hard >= 0) expect(names[hard]).toBe("tempo_20");
        const week = localWeekKey(parseLocalDate(better));
        const early = after.filter(
          (run) =>
            run.date! < plus(better, 7) &&
            (hard < 0 || run.date! < plus(week, 7))
        );
        expect(early.map(sessionOf).join()).not.toMatch(/strides|pickups/);
      }
    }
  );
});
