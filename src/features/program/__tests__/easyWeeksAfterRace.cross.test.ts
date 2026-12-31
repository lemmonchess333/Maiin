/**
 * The weeks a race plan keeps easy after a marathon or longer are never a
 * week the server says someone fell behind in. The first of them has no runs,
 * so the Monday check graded it 0 of 5 and pushed "fell behind" to someone
 * eight days after a marathon. The server's copy of which weeks they are
 * (`functions/lib/fellBehindWeek.js`) agrees with `easingBackFrom` here.
 */
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { easingBackFrom } from "../recoveryRace";

const server = createRequire(import.meta.url)(
  "../../../../functions/lib/fellBehindWeek"
) as {
  easyWeekAfterRace: (plan: unknown, weekKey: string) => boolean;
  decideFellBehindFlag: (
    profile: unknown,
    state: unknown,
    priorWeekRuns: unknown[],
    weekKey: string
  ) => { action: string };
};

const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const MONDAY = "2027-04-05";
const DISTANCES = ["5k", "10k", "half", "marathon", "50k", "50mi", "100k"];

describe("the easy weeks after a race, on the phone and the server", () => {
  it("are the same weeks, for every distance, day and week", () => {
    let easy = 0;
    for (const distance of DISTANCES)
      for (let day = 0; day < 7; day++)
        for (const mode of ["race_prep", "rolling"])
          for (let week = -2; week <= 6; week++) {
            const plan = {
              mode,
              recoveryRace: { distance, targetDate: plus(MONDAY, day) },
            };
            const weekKey = plus(MONDAY, week * 7);
            const mine = easingBackFrom(plan, weekKey) !== null;
            expect(
              server.easyWeekAfterRace(plan, weekKey),
              `${distance} ${mode} day ${day} week ${week}`
            ).toBe(mine);
            if (mine) easy++;
          }
    // Four distances, seven days, the race's week and two whole ones.
    expect(easy).toBe(4 * 7 * 3);
  });

  it("are not weeks to fall behind in, and the one after them is", () => {
    const profile = {
      runMode: "race_prep",
      weeklyRunDaysTarget: 5,
      raceGoal: { distance: "10k", targetDate: "2027-06-20" },
    };
    const state = {
      runDays: [],
      runPlan: {
        mode: "race_prep",
        totalWeeks: 11,
        raceGoal: profile.raceGoal,
        recoveryRace: { distance: "marathon", targetDate: "2027-04-11" },
      },
    };
    const graded = (weekKey: string) =>
      server.decideFellBehindFlag(profile, state, [], weekKey).action;
    expect(["2027-04-12", "2027-04-19", "2027-04-26"].map(graded)).toEqual([
      "noop",
      "noop",
      "set",
    ]);
  });
});
