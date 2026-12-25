/**
 * A lift swapped for the day at every session, across a race. The stand-in
 * took its last session's weight as its full weight and a lighter slot's
 * share of that, so each lighter session took a share of the share before:
 * a leg press at 127.5 kg came down to 62.5 in race week, 30 the week after
 * and 2.5 two months on (25 December 2026). It is as light as the slot while
 * the race has it so, and comes back to the weight it had.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { simulateLiftSeason, type LiftPersona } from "@/test/sim/liftSeason";
import { raceTimeS } from "@/test/sim/runSeason";

const START = "2027-01-04";
const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));

interface Swapper {
  liftDays: number;
  distance: string;
  raceWeek: number;
  swap: [string, string];
}

/** A man of 38 who lifts and runs three times a week, all sets done. */
function season({ liftDays, distance, raceWeek, swap }: Swapper) {
  const race = plus(START, raceWeek * 7 - 1);
  const [exerciseId, replacementId] = swap;
  const persona = {
    name: `swaps-${exerciseId}-${distance}`,
    start: START,
    nutrition: "recomp",
    answers: {
      trainingActivity: "both",
      primaryGoal: "general",
      sessionMinutes: 45,
      experience: "intermediate",
      runFrequency: "regular",
      runMode: "race_prep",
      weightKg: 78,
      birthYearText: "1988",
      daysPerWeek: liftDays,
      weeklyRunDays: 3,
      raceDistance: distance,
      raceTargetDate: race,
    },
    lifter: {
      trainingAge: "intermediate",
      start1RM: {
        "bench-press": 80,
        squat: 105,
        deadlift: 135,
        "overhead-press": 52,
      },
      seedRir: 2,
    },
    sessionShare: 1,
    calibrates: false,
    tracked: [],
    running: {
      runner: { vdot: 44, weeklyMinutes: 220, runningWeeks: 100 },
      benchmark: { distanceM: 5000, timeS: Math.round(raceTimeS(44, 5000, 0)) },
      runShare: 1,
    },
    actions: { swap: { fromWeek: 1, exerciseId, replacementId, keep: false } },
  } as unknown as LiftPersona;
  const { sessions, failures } = simulateLiftSeason(persona, {
    weeks: raceWeek + 9,
    seed: 1,
  });
  const done = sessions.flatMap(({ date, lifts }) =>
    lifts
      .filter((lift) => lift.exerciseId === replacementId)
      .map((lift) => ({ date, weight: lift.weight, planned: lift.planned }))
  );
  return { race, done, failures };
}

describe("a lift swapped for the day at every session", () => {
  it.each<Swapper & { who: string }>([
    {
      who: "two lifts and a marathon",
      liftDays: 2,
      distance: "marathon",
      raceWeek: 16,
      swap: ["squat", "leg-press"],
    },
    {
      who: "two lifts and a 10K",
      liftDays: 2,
      distance: "10k",
      raceWeek: 14,
      swap: ["squat", "leg-press"],
    },
    {
      who: "four lifts and a marathon",
      liftDays: 4,
      distance: "marathon",
      raceWeek: 16,
      swap: ["squat", "leg-press"],
    },
    {
      who: "four lifts and a marathon, the Romanian deadlift",
      liftDays: 4,
      distance: "marathon",
      raceWeek: 16,
      swap: ["romanian-deadlift", "hip-thrust"],
    },
  ])("comes back to its own weight after the race: $who", (swapper) => {
    const { race, done, failures } = season(swapper);
    expect(failures).toEqual([]);
    const raceWeek = plus(race, -6);
    const before = done.filter((d) => d.date < raceWeek);
    const own = before.at(-1)!.weight;
    // The build, its ordinary lighter weeks and the taper keep the weight.
    for (const { date, weight } of before) expect(weight, date).toBe(own);
    // Race week and the days after a marathon are at half, never less.
    const later = done.filter((d) => d.date >= raceWeek);
    for (const { date, weight } of later)
      expect(weight, date).toBeGreaterThan(own * 0.45);
    // From there it only climbs, and is back within two months.
    const after = later.filter((d) => d.date > race).map((d) => d.weight);
    expect(after.length).toBeGreaterThan(6);
    expect(after).toEqual([...after].sort((a, b) => a - b));
    expect(after.at(-1)).toBe(own);
    if (swapper.distance === "marathon") {
      expect(after[0]).toBeLessThan(own * 0.55);
      expect(after[1]).toBeLessThan(own);
    } else expect(after[0]).toBe(own);
  });
});
