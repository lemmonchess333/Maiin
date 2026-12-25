/**
 * D3: who is asked about their race instead of being offered a rebuild that
 * changes nothing: back from two weeks or more, no week left before the
 * taper.
 */
import { describe, expect, it } from "vitest";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { RunPauseKind } from "@/lib/runPause";
import type { DatedRun } from "../layoffDetection";
import { nearRaceAfterBreak, raceIsInLine } from "../nearRace";
import type { ProgramState } from "../programTypes";

/** A Monday. */
const TODAY = "2026-09-14";
const day = (n: number) =>
  localDateString(addLocalDays(parseLocalDate(TODAY), n));
const ran = (...ago: number[]): DatedRun[] =>
  ago.map((n) => ({ date: day(-n), distance: 8000, duration: 2880 }));

function ask({
  distance = "half",
  inDays = 12,
  runs = ran(16, 18, 20, 23),
  pause,
  easyRaceOn,
  runMode = "race_prep",
}: {
  distance?: string;
  inDays?: number;
  runs?: DatedRun[] | null;
  pause?: RunPauseKind;
  easyRaceOn?: string;
  runMode?: string;
} = {}) {
  const raceGoal = { distance, targetDate: day(inDays) };
  return nearRaceAfterBreak({
    profile: { runMode, raceGoal } as unknown as UserProfile,
    programState: {
      runPlan: {
        mode: "race_prep",
        raceGoal,
        ...(pause && {
          pause: { kind: pause, since: day(-16), askedWeek: day(-7) },
        }),
      },
      ...(easyRaceOn && { easyRaceOn }),
    } as unknown as ProgramState,
    recentRuns: runs,
    today: TODAY,
  });
}

describe("nearRaceAfterBreak", () => {
  it("asks at 5, 12 and 20 days out, by the race's own taper", () => {
    expect(ask({ distance: "10k", inDays: 5 })).toMatchObject({
      daysToRace: 5,
      daysOff: 16,
      stillAway: true,
    });
    expect(ask({ inDays: 12 })?.daysToRace).toBe(12);
    expect(ask({ distance: "marathon", inDays: 20 })?.daysToRace).toBe(20);
  });

  it("not while a week is left to build in", () => {
    // A 10K tapers for a week, a half for two, a marathon for three.
    expect(ask({ distance: "10k", inDays: 20 })).toBeNull();
    expect(ask({ inDays: 34 })).toBeNull();
    expect(ask({ distance: "marathon", inDays: 34 })).toBeNull();
  });

  it("not for a break under two weeks, and never without the runs", () => {
    expect(ask({ runs: ran(13, 15, 17) })).toBeNull();
    expect(ask({ runs: ran(14, 16) })).not.toBeNull();
    expect(ask({ runs: null })).toBeNull();
    expect(ask({ runs: [] })).toBeNull();
  });

  it("still asks someone whose first run back was days ago, and not a week later", () => {
    expect(ask({ runs: ran(1, 17, 19) })).toMatchObject({
      daysOff: 16,
      stillAway: false,
    });
    expect(ask({ runs: ran(0, 2, 5, 21) })?.daysOff).toBe(16);
    expect(ask({ runs: ran(1, 3, 8, 24) })).toBeNull();
  });

  it("not for a race already set to be run easy, passed, or not on the plan", () => {
    expect(ask({ easyRaceOn: day(12) })).toBeNull();
    // The answer was about the race on its old date.
    expect(ask({ easyRaceOn: day(5) })).not.toBeNull();
    expect(ask({ inDays: -1 })).toBeNull();
    expect(ask({ runMode: "freeform" })).toBeNull();
  });

  it("carries what they have already said on Adjust this week", () => {
    expect(ask()?.said).toBeNull();
    expect(ask({ pause: "ill" })?.said).toBe("ill");
    expect(ask({ pause: "stopped" })?.said).toBe("hurts");
    expect(ask({ pause: "ladder" })?.said).toBe("hurts");
  });

  it("asks someone running easily through it, as soon as no build week is left", () => {
    // Sore for sixteen days with runs all along: no break ever asked.
    const running = ran(0, 2, 4, 7);
    expect(ask({ pause: "sore", runs: running })).toMatchObject({
      said: "sore",
      daysToRace: 12,
    });
    expect(ask({ pause: "sore", runs: running, inDays: 34 })).toBeNull();
    expect(
      ask({ pause: "sore", runs: running, easyRaceOn: day(12) })
    ).toBeNull();
    // A cold is gone in days: it is asked about in race week.
    expect(ask({ pause: "cold", runs: running })).toBeNull();
    for (const pause of ["sore", "cold"] as const)
      expect(ask({ pause, runs: null, distance: "10k", inDays: 5 })?.said).toBe(
        pause
      );
  });

  it("asks someone back from it whose longest run is well short of the block's", () => {
    const back = (km: number, more: object = {}) =>
      nearRaceAfterBreak({
        profile: {
          runMode: "race_prep",
          raceGoal: { distance: "half", targetDate: day(12) },
        } as unknown as UserProfile,
        programState: {
          runPlan: {
            mode: "race_prep",
            blockInputs: { heldLongKm: 18 },
            comingBack: { pausedFrom: day(-40) },
            ...more,
          },
        } as unknown as ProgramState,
        recentRuns: [
          { date: day(-2), distance: km * 1000, duration: 3000 },
          ...[4, 14, 24, 34].map((n) => ({
            date: day(-n),
            distance: 5000,
            duration: 1800,
          })),
          // Before it hurt.
          { date: day(-41), distance: 18_000, duration: 6500 },
        ],
        today: TODAY,
      });
    expect(back(10)).toMatchObject({ said: null, isShort: true });
    expect(back(11)).toBeNull();
    expect(back(10, { comingBack: undefined })).toBeNull();
  });

  it("says when the race is", () => {
    expect(raceIsInLine(12)).toBe("Your race is in 12 days.");
    expect(raceIsInLine(1)).toBe("Your race is tomorrow.");
    expect(raceIsInLine(0)).toBe("Your race is today.");
  });
});
