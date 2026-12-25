import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { carriedToMonday, carryUndone, type CarryState } from "../carriedRun";
import type { ScheduledRunDay } from "../programTypes";

/**
 * D4's two copies: the phone draws Sunday's long run on Monday by
 * `carriedRun.ts`, and `functions/lib/carriedRun.js` decides what is stored.
 * A drift paints one week and saves another.
 */
const server = createRequire(import.meta.url)(
  "../../../../functions/lib/carriedRun"
) as {
  carriedToMonday: typeof carriedToMonday;
  carryUndone: typeof carryUndone;
};

const LAST = "2026-05-18";
const SUNDAY = "2026-05-24";
const MONDAY = "2026-05-25";
const row = (
  id: string,
  date: string,
  over: Partial<ScheduledRunDay> = {}
): ScheduledRunDay => ({
  id,
  date,
  dayIndex: new Date(`${date}T12:00:00Z`).getUTCDay(),
  weekKey: date <= SUNDAY ? LAST : MONDAY,
  templateId: "easy_30",
  type: "easy",
  completed: false,
  status: "planned",
  ...over,
});
const long = (over: Partial<ScheduledRunDay> = {}) =>
  row("long", SUNDAY, { templateId: "long_12k", type: "long", ...over });
const flag = (realRunCount: number, weeklyTarget: number) => ({
  weekKey: LAST,
  realRunCount,
  weeklyTarget,
  completedRatio: realRunCount / weeklyTarget,
});

const SUNDAYS: Record<string, CarryState> = {
  plain: { runDays: [row("tue", "2026-05-19"), long()] },
  "after last Sunday's on this Monday": {
    runDays: [
      row("before", LAST, {
        templateId: "long_10k",
        type: "long",
        carried: { from: "2026-05-17" },
      }),
      long(),
    ],
  },
  "moved to Sunday first": {
    runDays: [long({ movedFromDate: "2026-05-23", movedToDate: SUNDAY })],
  },
  skipped: { runDays: [long({ status: "skipped" })] },
  marked: {
    runDays: [long()],
    manualCompletions: { long: { completedAt: 1 } },
  },
  "a race": { runDays: [long({ type: "race", templateId: "10k_race" })] },
  "race week next": {
    runDays: [long()],
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance: "10k", targetDate: "2026-05-30" },
    } as CarryState["runPlan"],
  },
};
const last = [row("tue", "2026-05-19"), long()];
const history = [{ weekKey: LAST, runDays: last }];
const next = [row("mon", MONDAY), row("wed", "2026-05-27")];
const MONDAYS: Record<string, CarryState> = {
  "over an easy run": { runDays: next, runWeekHistory: history },
  "on a free day": { runDays: [next[1]], runWeekHistory: history },
  "with the flag set": {
    runDays: next,
    runWeekHistory: history,
    pendingFellBehindPrompt: flag(1, 3),
  },
  "with a flag that stands": {
    runDays: next,
    runWeekHistory: history,
    pendingFellBehindPrompt: flag(0, 4),
  },
  "Monday skipped": {
    runDays: [row("mon", MONDAY, { status: "skipped" })],
    runWeekHistory: history,
  },
  "Monday done": {
    runDays: [row("mon", MONDAY, { status: "completed_exact" })],
    runWeekHistory: history,
  },
  "Monday marked": {
    runDays: next,
    runWeekHistory: history,
    manualCompletions: { mon: { completedAt: 1 } },
  },
  "marked last week": {
    runDays: next,
    runWeekHistory: [
      { ...history[0], manualCompletions: { long: { completedAt: 1 } } },
    ],
  },
  "not rolled over": { runDays: last },
  "over a hard week": {
    runDays: [
      row("mon", MONDAY),
      row("wed", "2026-05-27", { templateId: "tempo_20", type: "tempo" }),
      row("fri", "2026-05-29", { status: "skipped" }),
      row("sun", "2026-05-31", {
        templateId: "long_14k",
        type: "long",
        userOverride: "long_16k",
      }),
    ],
    runWeekHistory: history,
  },
  "carried on last Monday": {
    // Two Sundays running: last Sunday's is on that week's Monday.
    runDays: next,
    runWeekHistory: [
      {
        weekKey: LAST,
        runDays: [
          row("before", LAST, {
            templateId: "long_10k",
            type: "long",
            carried: { from: "2026-05-17" },
          }),
          long(),
        ],
      },
    ],
  },
};
/** What the app sends with it (`lighterAfterCarry`), one of them a run the
 *  week doesn't hold and one never a run's (`isSwappableRunTemplateId`). */
const LIGHTER = [
  { runDayId: "wed", templateId: "easy_30" },
  { runDayId: "sun", templateId: "long_12k" },
  { runDayId: "gone", templateId: "easy_30" },
];
const SCHEDULES = [
  [],
  [
    { day: 0, type: "lift" as const },
    { day: 1, type: "both" as const },
  ],
];

describe("Sunday's long run on Monday: client vs functions mirror", () => {
  it.each([...Object.entries(SUNDAYS), ...Object.entries(MONDAYS)])(
    "%s: the same week on every day, and the same way back",
    (_name, state) => {
      for (const schedule of SCHEDULES)
        for (const today of ["2026-05-23", SUNDAY, MONDAY, "2026-05-26"]) {
          const args = [state, "long", today, schedule, LIGHTER] as const;
          const app = carriedToMonday(...args);
          expect(server.carriedToMonday(...args)).toEqual(app);
          if (!app) continue;
          // Firestore refuses an undefined anywhere in what is stored.
          expect(JSON.parse(JSON.stringify(app))).toStrictEqual(
            server.carriedToMonday(...args)
          );
          for (const later of [today, MONDAY, "2026-05-26"])
            expect(server.carryUndone(app, "long", later, schedule)).toEqual(
              carryUndone(app, "long", later, schedule)
            );
        }
    }
  );

  it("takes the plain cases and refuses the rest", () => {
    const takes = (state: CarryState, today: string) =>
      server.carriedToMonday(state, "long", today, []) !== null;
    expect(
      Object.entries(SUNDAYS)
        .filter(([, s]) => takes(s, SUNDAY))
        .map(([n]) => n)
    ).toEqual([
      "plain",
      "after last Sunday's on this Monday",
      "moved to Sunday first",
    ]);
    expect(
      Object.entries(MONDAYS)
        .filter(([, s]) => takes(s, MONDAY))
        .map(([n]) => n)
    ).toEqual([
      "over an easy run",
      "on a free day",
      "with the flag set",
      "with a flag that stands",
      "Monday skipped",
      // Sent on Sunday with no connection, and landing before the rollover.
      "not rolled over",
      "over a hard week",
      "carried on last Monday",
    ]);
  });
});
