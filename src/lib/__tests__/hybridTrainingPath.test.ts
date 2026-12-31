import { describe, expect, it } from "vitest";
import {
  buildMoveRunPreview,
  buildWeekRhythm,
  weekRoleNote,
} from "@/lib/hybridTrainingPath";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import type { WorkspaceDay } from "@/lib/trainingPlanWorkspace";

function makeDay(
  dateKey: string,
  dayIndex: number,
  overrides: Partial<WorkspaceDay> = {}
): WorkspaceDay {
  return {
    dateKey,
    dayIndex,
    isToday: false,
    beforeStart: false,
    plannedLift: false,
    restsForRace: false,
    activities: [],
    isEmpty: true,
    ...overrides,
  };
}

describe("weekRoleNote", () => {
  it("says what a week of a return is in place of the taper (A2)", () => {
    const week = {
      phase: "taper",
      raceWeek: false,
      lighter: true,
      runStepBack: false,
      returnNote: "First week back: every run is easy.",
      liftSessions: 2,
      runs: 4,
      longKm: 12,
    } as const;
    expect(weekRoleNote({ kind: "race" }, week)).toBe(week.returnNote);
    expect(
      weekRoleNote({ kind: "race" }, { ...week, phase: "race", raceWeek: true })
    ).toMatch(/Race week/);
  });

  it("explains hybrid taper, race week, and combined step-back weeks", () => {
    expect(
      weekRoleNote(
        { kind: "race" },
        {
          phase: "taper",
          raceWeek: false,
          lighter: true,
          runStepBack: false,
          liftSessions: 2,
          runs: 4,
          longKm: 12,
        }
      )
    ).toMatch(/Taper.*running mileage and lifting sets/i);

    expect(
      weekRoleNote(
        { kind: "race" },
        {
          phase: "race",
          raceWeek: true,
          lighter: true,
          runStepBack: false,
          liftSessions: 0,
          runs: 3,
          longKm: null,
        }
      )
    ).toMatch(/Race week.*shakeouts/i);

    expect(
      weekRoleNote(
        { kind: "race" },
        {
          phase: "build",
          raceWeek: false,
          lighter: true,
          runStepBack: true,
          liftSessions: 3,
          runs: 4,
          longKm: 16,
        }
      )
    ).toMatch(/Step-back week.*fewer lifting sets and lighter running/i);
  });

  it("handles lift-only cycles and returns null for empty weeks", () => {
    expect(
      weekRoleNote(
        { kind: "cycle" },
        {
          phase: null,
          raceWeek: false,
          lighter: true,
          runStepBack: false,
          liftSessions: 4,
          runs: 0,
          longKm: null,
        }
      )
    ).toMatch(/Lighter week.*fewer sets/i);

    expect(
      weekRoleNote(
        { kind: "cycle" },
        {
          phase: null,
          raceWeek: false,
          lighter: false,
          runStepBack: false,
          liftSessions: 0,
          runs: 0,
          longKm: null,
        }
      )
    ).toBeNull();
  });

  it("says every week in words a new runner knows", () => {
    const notes = new Set<string>();
    for (const kind of ["race", "rolling", "cycle"] as const)
      for (const phase of ["base", "build", "taper", "race", null] as const)
        for (const lighter of [true, false])
          for (const runStepBack of [true, false])
            for (const liftSessions of [0, 3])
              for (const runs of [0, 4]) {
                const note = weekRoleNote(
                  { kind },
                  {
                    phase,
                    raceWeek: phase === "race",
                    lighter,
                    runStepBack,
                    liftSessions,
                    runs,
                    longKm: runs ? 12 : null,
                  }
                );
                if (note) notes.add(note);
              }
    expect(notes.size).toBeGreaterThan(8);
    for (const note of notes)
      expect(note).not.toMatch(
        /aerobic|endurance|volume|compound|race-specific/i
      );
  });
});

describe("buildWeekRhythm", () => {
  it("marks double days, completion states, and flags stacked hard day + recovery buffer", () => {
    const days: WorkspaceDay[] = [
      makeDay("2026-07-13", 1, {
        isEmpty: false,
        activities: [
          {
            id: "w1",
            kind: "lift",
            title: "Lower Squat",
            meta: "Completed",
            href: "/workout/w1",
            completed: true,
            canMove: false,
          },
        ],
      }),
      makeDay("2026-07-14", 2, {
        isToday: true,
        isEmpty: false,
        activities: [
          {
            id: "r1",
            kind: "run",
            title: "Tempo 10 km",
            meta: "Planned",
            href: "/program?tab=run",
            completed: false,
            canMove: true,
            runDay: {
              id: "r1",
              dayIndex: 2,
              type: "tempo",
              completed: false,
            } as ScheduledRunDay,
          },
          {
            id: "l2",
            kind: "lift",
            title: "Lower Hinge",
            meta: "Planned",
            href: "/program?tab=lift",
            completed: false,
            canMove: false,
          },
        ],
      }),
      makeDay("2026-07-15", 3), // Rest day after double hard day
    ];

    const model = buildWeekRhythm(days);
    expect(model.hasAnyLift).toBe(true);
    expect(model.hasAnyRun).toBe(true);
    expect(model.days[0].allDone).toBe(true);
    expect(model.days[1].isDouble).toBe(true);
    expect(model.days[2].isRest).toBe(true);
    expect(model.spacingInsight?.tone).toBe("hybrid");
    expect(model.spacingInsight?.text).toMatch(
      /pairs a demanding run and a lift/i
    );
  });

  /* The audit of 23 December 2026: Tuesday held a lift not done and a tempo
     run, and the line under the strip said lifts and runs were on separate
     days. */
  it("never says separate days when a lift not done shares one with a run", () => {
    const lift = (id: string, notDone: boolean) => ({
      id,
      kind: "lift" as const,
      title: "Lift day",
      meta: "",
      href: "/program?tab=lift",
      completed: false,
      canMove: false,
      notDone,
    });
    const easyRun = {
      id: "r1",
      kind: "run" as const,
      title: "Easy 5 km",
      meta: "Completed",
      href: "/run/r1",
      completed: true,
      canMove: false,
      runDay: {
        id: "r1",
        dayIndex: 2,
        type: "easy",
        completed: true,
      } as ScheduledRunDay,
    };
    const week = (monday: WorkspaceDay["activities"]) =>
      buildWeekRhythm([
        makeDay("2026-07-13", 1, { activities: monday }),
        makeDay("2026-07-14", 2, { activities: [lift("l1", true), easyRun] }),
        makeDay("2026-07-15", 3),
        makeDay("2026-07-16", 4, { activities: [lift("l2", false)] }),
      ]).spacingInsight;

    expect(week([])?.text).toBe("2 recovery days built in this week.");
    // A day whose lift was not done was a lift day, not recovery.
    expect(week([lift("l0", true)])?.text).toBe(
      "1 recovery day built in this week."
    );
  });

  it("still says separate days when none held both", () => {
    const only = (kind: "lift" | "run", notDone = false) =>
      [
        {
          id: kind,
          kind,
          title: kind,
          meta: "",
          href: "/program",
          completed: false,
          canMove: false,
          notDone,
        },
      ] as WorkspaceDay["activities"];
    expect(
      buildWeekRhythm([
        makeDay("2026-07-13", 1, { activities: only("lift", true) }),
        makeDay("2026-07-14", 2, { activities: only("run") }),
        makeDay("2026-07-15", 3),
        makeDay("2026-07-16", 4, { activities: only("lift") }),
      ]).spacingInsight?.text
    ).toBe("Lifts and runs sit on separate days with 1 recovery day built in.");
  });

  it("warns when demanding runs land on back-to-back days", () => {
    const days: WorkspaceDay[] = [
      makeDay("2026-07-18", 6, {
        isEmpty: false,
        activities: [
          {
            id: "r-sat",
            kind: "run",
            title: "Tempo",
            meta: "Planned",
            href: "/program?tab=run",
            completed: false,
            canMove: true,
            runDay: {
              id: "r-sat",
              dayIndex: 6,
              type: "tempo",
              completed: false,
            } as ScheduledRunDay,
          },
        ],
      }),
      makeDay("2026-07-19", 0, {
        isEmpty: false,
        activities: [
          {
            id: "r-sun",
            kind: "run",
            title: "Long Run",
            meta: "Planned",
            href: "/program?tab=run",
            completed: false,
            canMove: true,
            runDay: {
              id: "r-sun",
              dayIndex: 0,
              type: "long",
              completed: false,
            } as ScheduledRunDay,
          },
        ],
      }),
    ];

    const model = buildWeekRhythm(days);
    expect(model.spacingInsight?.tone).toBe("warn");
    expect(model.spacingInsight?.text).toMatch(/on days in a row/i);
  });

  it("judges the run on the day, not the one it was swapped for (D4)", () => {
    const run = (dayIndex: number, day: Partial<ScheduledRunDay>) =>
      [
        {
          id: `r${dayIndex}`,
          kind: "run",
          title: "Run",
          meta: "Planned",
          href: "/program?tab=run",
          completed: false,
          canMove: true,
          runDay: { id: `r${dayIndex}`, dayIndex, completed: false, ...day },
        },
      ] as WorkspaceDay["activities"];
    const week = (tuesday: Partial<ScheduledRunDay>) =>
      buildWeekRhythm([
        makeDay("2026-12-14", 1, {
          activities: run(1, { templateId: "long_16k", type: "long" }),
        }),
        makeDay("2026-12-15", 2, { activities: run(2, tuesday) }),
      ]);

    // Sunday's long run done on Monday makes Tuesday's time trial easy. The
    // stored type stays the time trial's.
    const eased = week({
      templateId: "easy_40",
      userOverride: "easy_40",
      type: "intervals",
    });
    expect(eased.spacingInsight?.tone).not.toBe("warn");
    expect(eased.days[1].hasHardRun).toBe(false);

    // And the other way: an easy run swapped for a tempo is a hard one.
    const harder = week({
      templateId: "tempo_30",
      userOverride: "tempo_30",
      type: "easy",
    });
    expect(harder.spacingInsight?.tone).toBe("warn");
  });

  it("collapses cleanly to lift-only spacing when no runs are scheduled", () => {
    const days: WorkspaceDay[] = [
      makeDay("2026-07-13", 1, {
        isEmpty: false,
        activities: [
          {
            id: "l1",
            kind: "lift",
            title: "Upper A",
            meta: "Planned",
            href: "/program?tab=lift",
            completed: false,
            canMove: false,
          },
        ],
      }),
      makeDay("2026-07-14", 2),
    ];

    const model = buildWeekRhythm(days);
    expect(model.hasAnyLift).toBe(true);
    expect(model.hasAnyRun).toBe(false);
    expect(model.spacingInsight?.tone).toBe("lift");
  });
});

describe("buildMoveRunPreview", () => {
  it("projects the moved run from its original day onto the selected target day", () => {
    const tempo = {
      id: "tempo",
      dayIndex: 4,
      type: "tempo",
      completed: false,
    } as ScheduledRunDay;
    const longRun = {
      id: "long",
      dayIndex: 0,
      type: "long",
      completed: false,
    } as ScheduledRunDay;
    const schedule: ScheduleDay[] = [1, 2, 3, 4, 5, 6, 0].map((day) => ({
      day,
      type: day === 1 || day === 5 ? "lift" : "rest",
    }));

    const preview = buildMoveRunPreview([tempo, longRun], schedule, tempo, 5);
    expect(preview.map((s) => s.shortLabel)).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ]);
    const thu = preview.find((s) => s.dayIndex === 4)!;
    const fri = preview.find((s) => s.dayIndex === 5)!;
    const sun = preview.find((s) => s.dayIndex === 0)!;
    expect(thu.hasRun).toBe(false);
    expect(thu.isSource).toBe(true);
    expect(fri.hasRun).toBe(true);
    expect(fri.hasLift).toBe(true);
    expect(fri.isTarget).toBe(true);
    expect(sun.hasRun).toBe(true);
  });
});
