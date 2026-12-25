import { describe, expect, it } from "vitest";
import { homeProgramSnapshot } from "../homeProgramSnapshot";
import { generateSchedule } from "@/lib/scheduleUtils";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "../programTypes";
import { generateProgram } from "../programEngine";

const profile = {
  runMode: "freeform",
  weekSchedule: generateSchedule(2, 0),
  weekScheduleVersion: 1,
  weeklyWorkoutsTarget: 2,
} as UserProfile;
const date = "2026-09-15";
const clean = homeProgramSnapshot(
  {
    goal: "recomp",
    weekNumber: 3,
    currentPhase: "base",
    splitType: "full_body",
    workouts: [],
    updatedAt: 1,
  } as ProgramState,
  profile,
  date
).programState!;

describe("Home programme maintenance boundary", () => {
  it("keeps a current migrated programme on the read-only path", () => {
    expect(homeProgramSnapshot(clean, profile, date).needsMaintenance).toBe(
      false
    );
  });
  it("loads maintenance for a real lift-week rollover", () => {
    expect(
      homeProgramSnapshot(clean, profile, "2026-09-21").needsMaintenance
    ).toBe(true);
  });
  it("loads the engine, without holding the session, for a race left as not run", () => {
    // Its run may still be saved late, and the engine reads the runs.
    const result = homeProgramSnapshot(
      {
        ...clean,
        raceUnrun: { distance: "marathon", targetDate: "2026-09-13" },
      },
      profile,
      date
    );
    expect(result.needsMaintenance).toBe(true);
    expect(result.sessionPending).toBe(false);
  });
  it("draws a plan that only wants its shape stored, as setup and a rebuild save one", () => {
    const { splitType, workouts } = generateProgram(2);
    expect(workouts[0]).not.toHaveProperty("skipped");
    const { liftWeekKey: _week, runDays: _runs, ...rest } = clean;
    const result = homeProgramSnapshot(
      { ...rest, splitType, workouts } as ProgramState,
      profile,
      date
    );
    expect(result.needsMaintenance).toBe(true);
    expect(result.sessionPending).toBe(false);
  });
  it("holds the session for a new week and for a plan not built yet", () => {
    expect(
      homeProgramSnapshot(clean, profile, "2026-09-21").sessionPending
    ).toBe(true);
    expect(homeProgramSnapshot(null, profile, date).sessionPending).toBe(true);
  });
  it("repairs missing anchors without silently advancing a legacy programme", () => {
    const legacy = { ...clean, liftWeekKey: undefined };
    const result = homeProgramSnapshot(legacy, profile, date);
    expect(result.needsMaintenance).toBe(true);
    expect(result.programState?.weekNumber).toBe(clean.weekNumber);
    expect(result.programState?.liftWeekKey).toBe("2026-09-14");
  });
  it("requires maintenance for missing documents and retired run modes", () => {
    expect(homeProgramSnapshot(null, profile, date).needsMaintenance).toBe(
      true
    );
    // A plan of the retired structured mode (App1 Q25) is shown as free
    // running, and the engine loads to store it so.
    const structured = {
      ...clean,
      runPlan: { mode: "structured" },
      runDays: [
        {
          id: "runday_old",
          date: "2026-09-16",
          weekKey: "2026-09-14",
          dayIndex: 3,
          templateId: "easy_30",
          type: "easy",
          status: "planned",
        },
      ],
    } as unknown as ProgramState;
    const result = homeProgramSnapshot(structured, profile, date);
    expect(result.needsMaintenance).toBe(true);
    expect(result.programState?.runPlan).toBeUndefined();
    expect(result.programState?.runDays).toEqual([]);
  });
  it("checks malformed run-day shapes even at the latest schema version", () => {
    const result = homeProgramSnapshot(
      {
        ...clean,
        runDays: [
          {
            dayIndex: 2,
            templateId: "easy_30",
            type: "easy",
            completed: false,
          },
        ],
      },
      profile,
      date
    );
    expect(result.needsMaintenance).toBe(true);
    expect(result.programState?.runDays?.[0].id).toBeTruthy();
  });
});
