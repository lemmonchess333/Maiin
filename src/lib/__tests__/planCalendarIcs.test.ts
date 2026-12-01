import { describe, it, expect } from "vitest";
import { buildWeekPlanIcs, icsFile } from "../planCalendarIcs";
import type { ScheduleDay } from "../scheduleUtils";
import type { WorkoutDay } from "@/features/program/programTypes";

function makeWorkout(dayName: string, names: string[]): WorkoutDay {
  return {
    dayName,
    dayType: "strength",
    completed: false,
    exercises: names.map((name, i) => ({
      exerciseId: `ex-${i}`,
      name,
      movementCategory: "horizontal_push",
      sets: 3,
      reps: 8,
      weight: 60,
      progressionType: "double",
      lastSuccessfulWeight: 60,
      lastAttemptedWeight: 60,
      consecutiveFailures: 0,
      plateauCount: 0,
      performanceHistory: [],
      lastPerformance: null,
    })),
  };
}

describe("buildWeekPlanIcs", () => {
  const schedule: ScheduleDay[] = [
    { day: 0, type: "run" }, // Sun
    { day: 1, type: "lift" }, // Mon
    { day: 2, type: "rest" }, // Tue
    { day: 3, type: "both" }, // Wed
    { day: 4, type: "rest" }, // Thu
    { day: 5, type: "lift" }, // Fri
    { day: 6, type: "rest" }, // Sat
  ];

  it("generates RFC 5545 all-day VEVENTs with CRLF endings and skips rest days", () => {
    const ics = buildWeekPlanIcs({
      schedule,
      workouts: [
        makeWorkout("Upper A", ["Bench Press", "Barbell Row"]),
        makeWorkout("Lower A", ["Back Squat"]),
        makeWorkout("Upper B", ["Overhead Press"]),
      ],
      referenceDate: new Date(2026, 10, 25, 12, 0, 0), // Wed Nov 25, 2026 (Mon is Nov 23)
    });

    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.split("\r\n").filter((l) => l === "BEGIN:VEVENT")).toHaveLength(
      4
    );
    expect(ics).toContain(
      "DTSTART;VALUE=DATE:20261123\r\nDTEND;VALUE=DATE:20261124"
    );
    expect(ics).toContain("SUMMARY:Upper A\r\n");
    expect(ics).toContain("SUMMARY:Lower A + Run\r\n");
    expect(ics).toContain("SUMMARY:Upper B\r\n");
    expect(ics).toContain("SUMMARY:Run session\r\n");
    // Rest day Tue Nov 24 must not appear as DTSTART
    expect(ics).not.toContain("DTSTART;VALUE=DATE:20261124");
  });

  it("escapes RFC 5545 special characters (;, ,, \\, newlines)", () => {
    const ics = buildWeekPlanIcs({
      schedule: [{ day: 1, type: "lift" }],
      workouts: [makeWorkout("Push; Pull, Legs\\Core", ["DB Press, Flat"])],
      referenceDate: new Date(2026, 10, 25, 12, 0, 0),
    });

    expect(ics).toContain("SUMMARY:Push\\; Pull\\, Legs\\\\Core\r\n");
    expect(ics).toContain("DB Press\\, Flat (3×8)");
  });

  it("wraps ICS content in a text/calendar File via icsFile", async () => {
    const file = icsFile("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n", "week.ics");
    expect(file.name).toBe("week.ics");
    expect(file.type).toBe("text/calendar;charset=utf-8");
    expect(await file.text()).toContain("BEGIN:VCALENDAR");
  });

  it("uses actual dated runDays, omits skipped runs and race rest lifts, and slides pending lifts from today", () => {
    const upperA = makeWorkout("Upper A", ["Bench Press"]);
    const lowerA = makeWorkout("Lower A", ["Back Squat"]);
    const ics = buildWeekPlanIcs({
      schedule: [
        { day: 1, type: "lift" }, // Mon Nov 23 (missed -> slides!)
        { day: 3, type: "lift" }, // Wed Nov 25 (today)
        { day: 5, type: "lift" }, // Fri Nov 27 (day before Sat race -> race rest!)
      ],
      workouts: [upperA, lowerA],
      runDays: [
        // Moved run onto Tue Nov 24 (normally a rest day in static schedule)
        {
          id: "r1",
          date: "2026-11-24",
          weekKey: "2026-11-23",
          dayIndex: 2,
          templateId: "tempo_20",
          type: "tempo",
          completed: false,
          status: "planned",
        },
        // Skipped run on Thu Nov 26 -> omitted
        {
          id: "r2",
          date: "2026-11-26",
          weekKey: "2026-11-23",
          dayIndex: 4,
          templateId: "easy_30",
          type: "easy",
          completed: false,
          status: "skipped",
        },
      ],
      raceGoal: { targetDate: "2026-11-28" }, // Sat race -> Thu/Fri are race rest
      todayKey: "2026-11-25",
      referenceDate: new Date(2026, 10, 25, 12, 0, 0),
    });

    // Mon Nov 23 had no completed lift -> slid to Wed Nov 25
    expect(ics).not.toContain("DTSTART;VALUE=DATE:20261123");
    // Tue Nov 24 has the moved 20 Min Tempo
    expect(ics).toContain("DTSTART;VALUE=DATE:20261124");
    expect(ics).toContain("SUMMARY:20 Min Tempo\r\n");
    // Wed Nov 25 gets Upper A
    expect(ics).toContain("DTSTART;VALUE=DATE:20261125");
    expect(ics).toContain("SUMMARY:Upper A\r\n");
    // Thu Nov 26 skipped run omitted; Fri Nov 27 race-rest lift omitted
    expect(ics).not.toContain("DTSTART;VALUE=DATE:20261126");
    expect(ics).not.toContain("DTSTART;VALUE=DATE:20261127");
  });
});
