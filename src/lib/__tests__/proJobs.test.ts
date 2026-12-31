/**
 * Which of Pro's jobs the offer opens on (owner, 24 December 2026): a
 * lifter who has never used AI meets the target that adapts and their own
 * long charts, a runner on a long race the race plan.
 */
import { describe, expect, it } from "vitest";
import type { UserProfile } from "@/lib/auth";
import { orderProJobs, proLooker, type ProLooker } from "../proJobs";

const NOW = new Date(2026, 8, 28);

const looker = (over: Partial<ProLooker> = {}): ProLooker => ({
  asked: null,
  proRace: false,
  runs: false,
  readsMeals: false,
  refusedAi: false,
  pinnedTarget: false,
  longHistory: false,
  macrosShift: true,
  ...over,
});

describe("orderProJobs", () => {
  it("a lifter who has never used AI: the target, then their own long charts", () => {
    expect(orderProJobs(looker({ longHistory: true })).slice(0, 2)).toEqual([
      "adaptive_target",
      "long_charts",
    ]);
  });

  it("a runner on a long race: the plan", () => {
    expect(orderProJobs(looker({ proRace: true, readsMeals: true }))[0]).toBe(
      "race_plan"
    );
    // Without one it is the last thing they need.
    expect(orderProJobs(looker()).at(-1)).toBe("race_plan");
  });

  it("a runner meets their race times, then racing their best, before meals and macros; a lifter after", () => {
    const place = (
      runs: boolean,
      job: "ai_meals" | "race_times" | "live_ghost"
    ) => orderProJobs(looker({ runs })).indexOf(job);
    for (const runs of [true, false])
      expect(place(runs, "race_times")).toBe(place(runs, "live_ghost") - 1);
    expect(place(true, "live_ghost")).toBeLessThan(place(true, "ai_meals"));
    expect(place(false, "live_ghost")).toBeGreaterThan(
      place(false, "ai_meals")
    );
    expect(orderProJobs(looker({ asked: "live_ghost" }))[0]).toBe("live_ghost");
    expect(orderProJobs(looker({ asked: "race_times" }))[0]).toBe("race_times");
  });

  it("someone whose meals AI already reads: the meals", () => {
    expect(orderProJobs(looker({ readsMeals: true }))[0]).toBe("ai_meals");
  });

  it("whatever the lock they came through was for, first of all", () => {
    expect(
      orderProJobs(
        looker({ asked: "long_charts", proRace: true, readsMeals: true })
      )[0]
    ).toBe("long_charts");
  });

  it("a target set by hand is one Pro never moves, so it does not lead", () => {
    const jobs = orderProJobs(looker({ pinnedTarget: true }));
    expect(jobs[0]).toBe("ai_meals");
    expect(jobs.at(-1)).toBe("adaptive_target");
  });

  it("leaves out macros that would not move, asked for or not", () => {
    for (const asked of [null, "training_macros"] as const)
      expect(orderProJobs(looker({ macrosShift: false, asked }))).not.toContain(
        "training_macros"
      );
    expect(orderProJobs(looker({ asked: "training_macros" }))[0]).toBe(
      "training_macros"
    );
  });

  it("someone who said no to AI meets it last, whatever else they do", () => {
    const pinned = orderProJobs(
      looker({ refusedAi: true, pinnedTarget: true })
    );
    expect(pinned[0]).toBe("training_macros");
    expect(pinned.at(-1)).toBe("ai_meals");
    const lifter = orderProJobs(looker({ refusedAi: true }));
    expect(lifter[0]).toBe("adaptive_target");
    expect(lifter.at(-1)).toBe("ai_meals");
    // Unless they came through the scanner's own lock.
    expect(
      orderProJobs(looker({ refusedAi: true, asked: "ai_meals" }))[0]
    ).toBe("ai_meals");
  });

  it("names every job once for everybody else", () => {
    const flags = [true, false];
    for (const proRace of flags)
      for (const readsMeals of flags)
        for (const pinnedTarget of flags)
          for (const longHistory of flags) {
            const jobs = orderProJobs(
              looker({ proRace, readsMeals, pinnedTarget, longHistory })
            );
            expect([...jobs].sort()).toEqual([
              "adaptive_target",
              "ai_meals",
              "live_ghost",
              "long_charts",
              "race_plan",
              "race_times",
              "readiness",
              "training_macros",
            ]);
          }
  });
});

describe("proLooker", () => {
  const read = (over: Record<string, unknown>) =>
    proLooker(over as unknown as UserProfile, null, NOW);
  const since = (days: number) => ({
    toMillis: () => NOW.getTime() - days * 86_400_000,
  });

  it("reads the person off their profile", () => {
    expect(
      read({
        raceGoal: { distance: "marathon", targetDate: "2027-04-25" },
        aiAnalysisEnabled: true,
        customCalorieTarget: 2000,
      })
    ).toMatchObject({ proRace: true, readsMeals: true, pinnedTarget: true });
    // Not asked is not a yes, nor a no.
    expect(
      read({ raceGoal: { distance: "10k", targetDate: "2027-04-25" } })
    ).toMatchObject({
      proRace: false,
      readsMeals: false,
      refusedAi: false,
      pinnedTarget: false,
    });
    expect(read({ aiAnalysisEnabled: false })).toMatchObject({
      readsMeals: false,
      refusedAi: true,
    });
  });

  it("sells no macro shift to 80 kg on a 1,800 kcal cut whose days would not move", () => {
    const cut = {
      primaryGoal: "lose_weight",
      sex: "male",
      weightKg: 80,
      targetCalories: 1800,
    };
    expect(read(cut).macrosShift).toBe(false);
    expect(orderProJobs(read(cut))).not.toContain("training_macros");
  });

  it("has a long history once free charts no longer reach the start", () => {
    const lifter = { athleteType: "strength", primaryGoal: "strength" };
    expect(read({ ...lifter, createdAt: since(120) }).longHistory).toBe(true);
    expect(read({ ...lifter, createdAt: since(60) }).longHistory).toBe(false);
    expect(read(lifter).longHistory).toBe(false);
    expect(read(lifter).runs).toBe(false);
    expect(read({ athleteType: "Runner" }).runs).toBe(true);
  });

  it("holds for nobody signed in", () => {
    expect(orderProJobs(proLooker(null))[0]).toBe("adaptive_target");
  });
});
