import { describe, it, expect } from "vitest";
import {
  canRescheduleRun,
  runOriginDate,
  resolveRunMoveOptions,
  computeRunMove,
  runDaysAfterMove,
  swapsPlannedRun,
} from "../runReschedule";
import type { ScheduledRunDay } from "@/features/program/programTypes";

// Week of Mon 2026-05-18 → Sun 2026-05-24 (the Monday anchor).
const WEEK = "2026-05-18";

// A `dayIndex` is a plain `getDay()` day-of-week (0 = Sunday), which is NOT
// the position in the week: under the Monday anchor Sunday is the week's LAST
// day. Spelled out as literals so this table can never re-derive itself from
// the helper the code under test uses.
const WEEK_DATES: Record<number, string> = {
  0: "2026-05-24", // Sun — last day of the Monday-anchored week
  1: "2026-05-18", // Mon
  2: "2026-05-19", // Tue
  3: "2026-05-20", // Wed
  4: "2026-05-21", // Thu
  5: "2026-05-22", // Fri
  6: "2026-05-23", // Sat
};
function dateFor(dayIndex: number): string {
  return WEEK_DATES[dayIndex];
}

function run(overrides: Partial<ScheduledRunDay> = {}): ScheduledRunDay {
  const dayIndex = overrides.dayIndex ?? 2;
  return {
    id: overrides.id ?? `runday_${dayIndex}`,
    dayIndex,
    date: dateFor(dayIndex),
    weekKey: WEEK,
    templateId: "easy_30",
    type: "easy",
    completed: false,
    status: "planned",
    ...overrides,
  } as ScheduledRunDay;
}

const ALL_REST = Array.from({ length: 7 }, (_, day) => ({
  day,
  type: "rest" as const,
}));

describe("canRescheduleRun", () => {
  it("allows a planned non-race run", () => {
    expect(canRescheduleRun(run())).toBe(true);
  });
  it("refuses a race slot", () => {
    expect(canRescheduleRun(run({ type: "race", templateId: "5k_race" }))).toBe(
      false
    );
  });
  it("refuses terminal slots (skipped / completed)", () => {
    expect(canRescheduleRun(run({ status: "skipped" }))).toBe(false);
    expect(
      canRescheduleRun(run({ status: "completed_exact", completed: true }))
    ).toBe(false);
  });
});

describe("runOriginDate", () => {
  it("is the current date before any move", () => {
    expect(runOriginDate(run({ dayIndex: 2 }))).toBe(dateFor(2));
  });
  it("is movedFromDate once moved", () => {
    expect(runOriginDate(run({ dayIndex: 4, movedFromDate: dateFor(2) }))).toBe(
      dateFor(2)
    );
  });
});

describe("resolveRunMoveOptions — blocks", () => {
  // Anchor "today" to the run's own day. Under the Monday anchor only Mon
  // sits behind a Tuesday run — Sunday closes the week, so it reads as future.
  const todayKey = dateFor(2); // Tue

  it("blocks the run's own day (same) and past days", () => {
    const opts = resolveRunMoveOptions({
      source: run({ dayIndex: 2 }),
      runDays: [run({ dayIndex: 2 })],
      weekSchedule: ALL_REST,
      todayKey,
    });
    expect(opts[2]).toMatchObject({ available: false, blockReason: "same" });
    expect(opts[1]).toMatchObject({ available: false, blockReason: "past" });
    // Sunday is the LAST day of this week, so it is ahead of Tuesday.
    expect(opts[0].available).toBe(true);
    // Future days are open.
    expect(opts[4].available).toBe(true);
  });

  /* D4 (a deliberate change): a day with a run still to do was refused. */
  it("offers a swap with a run still to do, and not with one done", () => {
    const source = run({ id: "s", dayIndex: 3 });
    const other = run({ id: "o", dayIndex: 4 });
    const swap = (over: {
      source?: ScheduledRunDay;
      other?: ScheduledRunDay;
      doneIds?: ReadonlySet<string>;
    }) => {
      const from = over.source ?? source;
      return resolveRunMoveOptions({
        source: from,
        runDays: [from, over.other ?? other],
        weekSchedule: ALL_REST,
        todayKey,
        doneIds: over.doneIds,
      })[4];
    };
    expect(swap({})).toMatchObject({ available: true, swapWith: other });
    expect(swapsPlannedRun(swap({}))).toBe(true);
    const refused = { available: false, blockReason: "occupied" };
    expect(swap({ doneIds: new Set(["o"]) })).toMatchObject(refused);
    expect(
      swap({ other: { ...other, status: "completed_exact" } })
    ).toMatchObject(refused);
    expect(
      swap({ other: { ...other, carried: { from: WEEK } } })
    ).toMatchObject(refused);
    // The other run would land on a day already gone.
    expect(swap({ source: run({ id: "s", dayIndex: 1 }) })).toMatchObject(
      refused
    );
  });

  it("frees a day whose run came out of the week, from any day", () => {
    const source = run({ id: "s", dayIndex: 1 });
    const out = run({
      id: "o",
      dayIndex: 4,
      status: "skipped",
      skipReason: "crowded",
    });
    const option = resolveRunMoveOptions({
      source,
      runDays: [source, out],
      weekSchedule: ALL_REST,
      todayKey,
    })[4];
    expect(option).toMatchObject({ available: true, swapWith: out });
    expect(swapsPlannedRun(option)).toBe(false);
  });

  it("warns when either run of a swap lands a hard day beside a hard day", () => {
    const wed = run({ id: "w", dayIndex: 3 });
    const fri = run({
      id: "f",
      dayIndex: 5,
      type: "tempo",
      templateId: "tempo_30",
    });
    const sat = run({
      id: "l",
      dayIndex: 6,
      type: "long",
      templateId: "long_12k",
    });
    const week = [wed, fri, sat];
    const from = (source: ScheduledRunDay, to: number) =>
      resolveRunMoveOptions({
        source,
        runDays: week,
        weekSchedule: ALL_REST,
        todayKey,
      })[to];
    // The easy run takes Saturday: the long run lands on Wednesday, clear.
    expect(from(wed, 6).warning).toBeUndefined();
    // The two hard runs change places, still side by side.
    expect(from(fri, 6).warning).toBe("beside_hard");
    // The tempo takes Wednesday and is clear of Saturday's long run.
    expect(from(fri, 3).warning).toBeUndefined();
    const lifts = ALL_REST.map((d) =>
      d.day === 3 ? { ...d, type: "lift" as const } : d
    );
    // An easy run's move puts the tempo on the lift day.
    expect(
      resolveRunMoveOptions({
        source: wed,
        runDays: week,
        weekSchedule: lifts,
        todayKey,
      })[5].warning
    ).toBe("clashes_lift");
  });

  it("swaps two runs, keeping each one's id, status and first day", () => {
    const wed = run({ id: "w", dayIndex: 3 });
    const fri = run({
      id: "f",
      dayIndex: 5,
      type: "tempo",
      templateId: "tempo_30",
      movedFromDate: dateFor(4),
      movedToDate: dateFor(5),
    });
    const sun = run({ id: "x", dayIndex: 0 });
    const swapped = runDaysAfterMove([wed, fri, sun], wed, 5, ALL_REST, fri)!;
    expect(swapped).toEqual([
      {
        ...wed,
        date: dateFor(5),
        dayIndex: 5,
        movedFromDate: dateFor(3),
        movedToDate: dateFor(5),
        clashesWithLift: false,
      },
      {
        ...fri,
        date: dateFor(3),
        dayIndex: 3,
        movedFromDate: dateFor(4),
        movedToDate: dateFor(3),
        clashesWithLift: false,
      },
      sun,
    ]);
    // Swapped back, the first is where it began and carries no markers.
    const [w, f] = swapped;
    const back = runDaysAfterMove(swapped, w, 3, ALL_REST, f)!;
    expect(back[0]).toEqual({ ...wed, clashesWithLift: false });
    expect(back[1]).toMatchObject({
      date: dateFor(5),
      movedFromDate: dateFor(4),
    });
  });

  it("blocks a day holding a race, and every day after the race (post_race)", () => {
    const source = run({ id: "s", dayIndex: 2 });
    const race = run({
      id: "r",
      dayIndex: 5,
      type: "race",
      templateId: "10k_race",
    });
    const opts = resolveRunMoveOptions({
      source,
      runDays: [source, race],
      weekSchedule: ALL_REST,
      todayKey,
    });
    expect(opts[5]).toMatchObject({ available: false, blockReason: "race" });
    expect(opts[6]).toMatchObject({
      available: false,
      blockReason: "post_race",
    });
    // A day before the race is still open.
    expect(opts[3].available).toBe(true);
  });

  it("marks every day malformed when the run has no weekKey", () => {
    const opts = resolveRunMoveOptions({
      source: run({ weekKey: undefined }),
      runDays: [],
      weekSchedule: ALL_REST,
      todayKey,
    });
    expect(opts.every((o) => o.blockReason === "malformed")).toBe(true);
  });
});

describe("resolveRunMoveOptions — warnings", () => {
  // The week's FIRST day, so nothing in it is past: Monday, not Sunday.
  const todayKey = dateFor(1);

  it("warns clashes_lift when a HARD run targets a lift day", () => {
    const source = run({ id: "s", dayIndex: 2, type: "tempo" });
    const schedule = ALL_REST.map((d) =>
      d.day === 4 ? { day: 4, type: "lift" as const } : d
    );
    const opts = resolveRunMoveOptions({
      source,
      runDays: [source],
      weekSchedule: schedule,
      todayKey,
    });
    expect(opts[4]).toMatchObject({ available: true, warning: "clashes_lift" });
  });

  it("warns beside_hard next to last Sunday's long run", () => {
    const source = run({ id: "s", dayIndex: 4, type: "tempo" });
    const onMonday = (over: Partial<ScheduledRunDay>) =>
      resolveRunMoveOptions({
        source,
        runDays: [source],
        lastWeeks: [
          { runDays: [run({ type: "long", date: "2026-05-17", ...over })] },
        ],
        weekSchedule: ALL_REST,
        todayKey: "2026-05-18",
      })[1].warning;
    expect(onMonday({})).toBe("beside_hard");
    expect(onMonday({ status: "skipped" })).toBeUndefined();
    expect(onMonday({ type: "easy" })).toBeUndefined();
  });

  it("warns beside_hard when a HARD run lands next to another hard run", () => {
    const source = run({ id: "s", dayIndex: 1, type: "long" });
    const otherHard = run({ id: "o", dayIndex: 5, type: "tempo" });
    const opts = resolveRunMoveOptions({
      source,
      runDays: [source, otherHard],
      weekSchedule: ALL_REST,
      todayKey,
    });
    // Day 4 is adjacent to the hard run on day 5.
    expect(opts[4]).toMatchObject({ available: true, warning: "beside_hard" });
    // Day 3 is not adjacent to any hard run.
    expect(opts[3]).toMatchObject({ available: true });
    expect(opts[3].warning).toBeUndefined();
  });

  it("an EASY run carries no warnings", () => {
    const source = run({ id: "s", dayIndex: 1, type: "easy" });
    const schedule = ALL_REST.map((d) =>
      d.day === 4 ? { day: 4, type: "lift" as const } : d
    );
    const opts = resolveRunMoveOptions({
      source,
      runDays: [source],
      weekSchedule: schedule,
      todayKey,
    });
    expect(opts[4].warning).toBeUndefined();
  });
});

describe("computeRunMove", () => {
  it("moves date + dayIndex and records the origin as movedFromDate", () => {
    const patch = computeRunMove(run({ dayIndex: 2 }), 4, ALL_REST);
    expect(patch).toMatchObject({
      date: dateFor(4),
      dayIndex: 4,
      movedFromDate: dateFor(2),
      movedToDate: dateFor(4),
      clashesWithLift: false,
    });
  });

  it("preserves the ORIGINAL origin across a second move", () => {
    const moved = run({ dayIndex: 4, movedFromDate: dateFor(2) });
    const patch = computeRunMove(moved, 5, ALL_REST);
    expect(patch?.movedFromDate).toBe(dateFor(2)); // not dateFor(4)
    expect(patch?.movedToDate).toBe(dateFor(5));
  });

  it("clears the move markers when snapping back to origin", () => {
    const moved = run({
      dayIndex: 4,
      date: dateFor(4),
      movedFromDate: dateFor(2),
    });
    const patch = computeRunMove(moved, 2, ALL_REST);
    expect(patch?.date).toBe(dateFor(2));
    expect(patch?.dayIndex).toBe(2);
    expect(patch?.movedFromDate).toBeUndefined();
    expect(patch?.movedToDate).toBeUndefined();
  });

  it("recomputes clashesWithLift for a HARD run onto a lift/both day", () => {
    const schedule = ALL_REST.map((d) =>
      d.day === 4 ? { day: 4, type: "both" as const } : d
    );
    expect(
      computeRunMove(run({ type: "tempo" }), 4, schedule)?.clashesWithLift
    ).toBe(true);
    // Easy run never clashes.
    expect(
      computeRunMove(run({ type: "easy" }), 4, schedule)?.clashesWithLift
    ).toBe(false);
  });

  it("returns null when the run has no weekKey", () => {
    expect(computeRunMove(run({ weekKey: undefined }), 4, ALL_REST)).toBeNull();
  });
});
