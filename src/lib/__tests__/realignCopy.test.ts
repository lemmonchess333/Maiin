import { describe, it, expect } from "vitest";
import { raceTrainingWeeks } from "@/features/program/runPlanTiming";
import { realignResultMessage } from "../realignCopy";

describe("realignResultMessage", () => {
  it("below-floor → the fixed honest mostly-easy line (names the risk, no PR promise)", () => {
    const msg = realignResultMessage({
      timing: "below-floor",
      distance: "marathon",
      weeksLeft: 3,
    });
    expect(msg).toMatch(/mostly-easy/i);
    expect(msg).toMatch(/all easy/i);
    expect(msg).toMatch(/marathon/);
    expect(msg).toMatch(/not to PR/i); // honest: finish, don't expect a PR
    // "Hard" is the effort word only (Run21 (4)); the family is "quality
    // sessions", as the race cockpit says it every day after.
    expect(msg).toMatch(/no quality sessions/i);
    expect(msg).not.toMatch(/\bhard\b/i);
  });

  it("compressible → tighter-build copy with the week count", () => {
    const msg = realignResultMessage({
      timing: "compressible",
      distance: "half",
      weeksLeft: 5,
    });
    expect(msg).toMatch(/re-planned from today/i);
    expect(msg).toMatch(/5 weeks/);
    expect(msg).toMatch(/half marathon/);
  });

  it("healthy → plain re-planned copy with the week count", () => {
    const msg = realignResultMessage({
      timing: "healthy",
      distance: "10k",
      weeksLeft: 14,
    });
    expect(msg).toMatch(/re-planned from today/i);
    expect(msg).toMatch(/14 weeks/);
    expect(msg).toMatch(/10K/);
  });

  it("uses display labels (5K / 10K / half marathon / marathon)", () => {
    expect(
      realignResultMessage({ timing: "healthy", distance: "5k", weeksLeft: 4 })
    ).toMatch(/5K/);
    expect(
      realignResultMessage({
        timing: "healthy",
        distance: "half",
        weeksLeft: 8,
      })
    ).toMatch(/half marathon/);
    // Run26 (2): the ultras.
    expect(
      realignResultMessage({
        timing: "compressible",
        distance: "50mi",
        weeksLeft: 12,
      })
    ).toBe(
      "Re-planned from today. 12 weeks to your 50-mile race. It’s a tighter build, so expect fewer easy weeks."
    );
    expect(
      realignResultMessage({
        timing: "healthy",
        distance: "100k",
        weeksLeft: 18,
      })
    ).toBe("Re-planned from today. 18 weeks to your 100K.");
  });

  // D1: it said the length of the block, "16 weeks" in week 9 of 16.
  it("week 9 of 16 says 8 weeks, and race week 1", () => {
    const said = (currentDate: string) =>
      realignResultMessage({
        timing: "healthy",
        distance: "half",
        weeksLeft: raceTrainingWeeks({ currentDate, targetDate: "2026-06-21" }),
      });
    // A 16-week block to Sunday 21 June starts on Monday 2 March; its ninth
    // week is the one of Monday 27 April.
    expect(
      raceTrainingWeeks({ currentDate: "2026-03-02", targetDate: "2026-06-21" })
    ).toBe(16);
    expect(said("2026-04-28")).toBe(
      "Re-planned from today. 8 weeks to your half marathon."
    );
    expect(said("2026-06-16")).toBe(
      "Re-planned from today. 1 week to your half marathon."
    );
  });
});
