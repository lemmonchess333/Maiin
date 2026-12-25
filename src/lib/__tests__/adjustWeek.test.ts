import { describe, it, expect } from "vitest";
import {
  easierLongRunId,
  planEasierWeek,
  EASY_TEMPLATE_ID,
} from "../adjustWeek";
import {
  crowdedWeekChoices,
  crowdedWeekLine,
  crowdedWeekMove,
  cutCrowdedRuns,
  planCrowdedWeek,
  restoreCrowdedRuns,
  runsCounted,
  type CrowdedWeekContext,
} from "../crowdedWeek";
import { isNotThisWeek } from "../scheduledRunStatus";
import { RUN_TEMPLATES } from "../workoutTemplates";
import type { ScheduledRunDay } from "@/features/program/programTypes";

/* Run13 (RUN-02) — the "take it easier" planner. Only THIS week's remaining,
 * still-planned QUALITY days ease to easy_30, and the long run to the rung
 * under the highest (Eng1 call 16); race day, easy days, completed/skipped
 * days, and past days never move. */

const TODAY = "2026-07-10";

function day(over: Partial<ScheduledRunDay>): ScheduledRunDay {
  return {
    id:
      over.id ??
      `rd-${Math.abs(JSON.stringify(over).length)}-${over.templateId}`,
    dayIndex: 2,
    templateId: "tempo_20",
    date: "2026-07-11",
    completed: false,
    ...over,
  } as ScheduledRunDay;
}

describe("planEasierWeek", () => {
  it("eases remaining planned quality days to easy_30, and keeps the long run a rung under", () => {
    const swaps = planEasierWeek(
      [
        day({ id: "a", templateId: "tempo_20", date: "2026-07-11" }),
        day({ id: "b", templateId: "long_10k", date: "2026-07-12" }),
      ],
      TODAY
    );
    expect(swaps.map((s) => [s.key, s.toTemplateId])).toEqual([
      ["a", EASY_TEMPLATE_ID],
      ["b", "long_8k"],
    ]);
  });

  it("NEVER touches race day (type-based, not id matching)", () => {
    const swaps = planEasierWeek(
      [day({ id: "race", templateId: "5k_race", date: "2026-07-12" })],
      TODAY
    );
    expect(swaps).toEqual([]);
  });

  it("leaves easy days, completed days, and skipped days alone", () => {
    const swaps = planEasierWeek(
      [
        day({ id: "e", templateId: "easy_30" }),
        day({ id: "c", templateId: "tempo_20", status: "completed_exact" }),
        day({ id: "s", templateId: "long_10k", status: "skipped" }),
      ] as ScheduledRunDay[],
      TODAY
    );
    expect(swaps).toEqual([]);
  });

  it("leaves PAST days alone (history is the server's business)", () => {
    const swaps = planEasierWeek(
      [day({ id: "p", templateId: "tempo_20", date: "2026-07-08" })],
      TODAY
    );
    expect(swaps).toEqual([]);
  });

  it("today itself is still adjustable", () => {
    const swaps = planEasierWeek(
      [day({ id: "t", templateId: "tempo_20", date: TODAY })],
      TODAY
    );
    expect(swaps.map((s) => s.key)).toEqual(["t"]);
  });

  it("respects a userOverride when resolving the current template", () => {
    // Planned as tempo but the user already swapped it to easy → nothing to do.
    const swaps = planEasierWeek(
      [day({ id: "o", templateId: "tempo_20", userOverride: "easy_30" })],
      TODAY
    );
    expect(swaps).toEqual([]);
  });

  it("falls back to dayIndex as the key for legacy days without an id", () => {
    const swaps = planEasierWeek(
      [day({ id: undefined, dayIndex: 4, templateId: "long_10k" })],
      TODAY
    );
    expect(swaps.map((s) => s.key)).toEqual([4]);
  });
});

/* Run20 (5): in the weeks after run-walk a new runner's runs are held to
   the minutes the running has built to. Easing 8 × 400 (25 minutes) in the
   first of them gave an easy 30: 30 minutes non-stop, where the longest so
   far was 20 (review of #2655). */
describe("planEasierWeek — a new runner", () => {
  // The six weeks end on Monday 13 July; this week is the first after.
  const until = "2026-07-13";
  const firstWeekAfter = (templateId: string) =>
    day({
      id: "q",
      templateId,
      date: "2026-07-15",
      weekKey: "2026-07-13",
    });

  it("eases to the longest easy run the week's minutes allow", () => {
    const [swap] = planEasierWeek(
      [firstWeekAfter("8x400")],
      "2026-07-14",
      until
    );
    expect(swap).toMatchObject({ toTemplateId: "easy_20", toName: "Easy 20" });
  });

  it("eases as before once the build has passed it, and for anyone else", () => {
    const later = day({
      id: "q",
      templateId: "tempo_20",
      date: "2026-09-02",
      weekKey: "2026-08-31",
    });
    expect(planEasierWeek([later], "2026-09-01", until)[0].toTemplateId).toBe(
      EASY_TEMPLATE_ID
    );
    expect(
      planEasierWeek([firstWeekAfter("8x400")], "2026-07-14", null)[0]
        .toTemplateId
    ).toBe(EASY_TEMPLATE_ID);
  });
});

/* Eng1 call 16 (owner, 28 November 2026): an easier week keeps a long run.
   Quality becomes easy and the long run drops to the rung under the
   highest the block has held, as a step-back week does (Run24 (6)). It
   used to become an easy 30: a 28 km long run, 30 minutes. */
describe("planEasierWeek — the long run is kept, a rung under the highest", () => {
  it("takes a marathon's 28 km long run to 26 km, not an easy 30", () => {
    const [swap] = planEasierWeek(
      [day({ id: "l", templateId: "long_28k", date: "2026-07-12" })],
      TODAY,
      null,
      { km: 28 }
    );
    expect(swap).toMatchObject({
      fromTemplateId: "long_28k",
      toTemplateId: "long_26k",
    });
  });

  it("steps from the highest the block has held, never above the run planned", () => {
    // The block has held 24 km; this week's 20 km is under the rung under
    // it, so it stays.
    expect(easierLongRunId("long_20k", { km: 24 })).toBeNull();
    // This week's 24 km is the highest: 22 km.
    expect(easierLongRunId("long_24k", { km: 24 })).toBe("long_22k");
    // A step-back week's 22 km, the block at 24 km, is already the rung.
    expect(easierLongRunId("long_22k", { km: 24 })).toBeNull();
    // Without the block's record, the week's own long run is the highest.
    expect(easierLongRunId("long_16k")).toBe("long_14k");
  });

  it("drops the race-pace blocks: the easier week holds no quality", () => {
    expect(easierLongRunId("long_24k_mp", { km: 24 })).toBe("long_22k");
    // A race-pace long run under the rung keeps its distance, plain.
    expect(easierLongRunId("long_16k_mp", { km: 24 })).toBe("long_16k");
  });

  it("steps a long run off the ladder onto it, and keeps the first rung", () => {
    expect(easierLongRunId("long_15k", { km: 15 })).toBe("long_14k");
    expect(easierLongRunId("long_25k", { km: 25 })).toBe("long_24k");
    expect(easierLongRunId("long_6k", { km: 6 })).toBeNull();
  });

  it("steps a long run in time on feet 15 minutes under the highest", () => {
    expect(easierLongRunId("long_time_180", { minutes: 180 })).toBe(
      "long_time_165"
    );
    expect(easierLongRunId("long_time_150", { minutes: 180 })).toBeNull();
    expect(easierLongRunId("long_time_45")).toBeNull();
  });
});

/* D1: "My week is crowded". */
describe("a crowded week", () => {
  // Monday 6 to Sunday 12 July 2026.
  const [MON, TUE, WED, THU, FRI, SAT, SUN] = [6, 7, 8, 9, 10, 11, 12].map(
    (d) => `2026-07-${String(d).padStart(2, "0")}`
  );
  const open: CrowdedWeekContext = { isDone: () => false, returning: false };
  const run = (
    date: string,
    templateId: string,
    over: Partial<ScheduledRunDay> = {}
  ) =>
    day({
      id: date,
      date,
      templateId,
      weekKey: MON,
      dayIndex: new Date(`${date}T12:00:00`).getDay(),
      type: RUN_TEMPLATES.find((t) => t.id === templateId)!.type,
      status: "planned",
      ...over,
    });
  /** Five runs: easy 30, tempo, easy 40, hill repeats beside the long run. */
  const FIVE = [
    run(MON, "easy_30"),
    run(TUE, "tempo_40"),
    run(THU, "easy_40"),
    run(SAT, "8x400"),
    run(SUN, "long_16k"),
  ];
  const kept = (days: ScheduledRunDay[], keep: number, today = MON) =>
    planCrowdedWeek(days, today, keep, open)?.kept.map((r) => r.date);

  it("keeps the long run, then a faster one, then the longest easy run", () => {
    expect(kept(FIVE, 1)).toEqual([SUN]);
    expect(kept(FIVE, 2)).toEqual([TUE, SUN]);
    expect(kept(FIVE, 3)).toEqual([TUE, THU, SUN]);
    // The second faster session is the last to be kept.
    expect(kept(FIVE, 4)).toEqual([MON, TUE, THU, SUN]);
  });

  it("keeps an easy run in the faster one's place after weeks of it", () => {
    const easyFirst = { ...open, easyFirst: true };
    const week = (keep: number) => planCrowdedWeek(FIVE, MON, keep, easyFirst)!;
    expect(week(2).kept.map((r) => r.date)).toEqual([THU, SUN]);
    expect(week(2).easyInPlace).toBe(true);
    // With room for both, both stay and there is nothing to say.
    expect(week(3).kept.map((r) => r.date)).toEqual([TUE, THU, SUN]);
    expect(week(3).easyInPlace).toBe(false);
    expect(planCrowdedWeek(FIVE, MON, 2, open)!.easyInPlace).toBe(false);
  });

  it("keeps the faster session with a day clear of the long run", () => {
    // Tuesday's tempo over Saturday's 400s, whichever comes first.
    expect(kept([FIVE[4], FIVE[3], FIVE[1]], 2)).toEqual([TUE, SUN]);
    // With only the one beside the long run, that one stays.
    expect(kept([FIVE[0], FIVE[3], FIVE[4]], 2)).toEqual([SAT, SUN]);
  });

  it("keeps an ultra's second long run before a second easy one", () => {
    const ultra = [
      run(TUE, "easy_40"),
      run(THU, "easy_30"),
      run(SAT, "long_20k"),
      run(SUN, "long_16k"),
    ];
    expect(kept(ultra, 1)).toEqual([SAT]);
    expect(kept(ultra, 3)).toEqual([TUE, SAT, SUN]);
  });

  it("offers 1 up to one fewer than are left", () => {
    const choices = (days: ScheduledRunDay[], today = MON, context = open) =>
      crowdedWeekChoices(days, today, context);
    expect(choices(FIVE)).toEqual([1, 2, 3, 4]);
    // By Friday two are left.
    expect(choices(FIVE, FRI)).toEqual([1]);
    expect(choices(FIVE, SUN)).toEqual([]);
    // A saved run covers Saturday's: the claim says so, not the status.
    expect(choices(FIVE, FRI, { ...open, isDone: (id) => id === SAT })).toEqual(
      []
    );
    expect(planCrowdedWeek(FIVE, MON, 5, open)).toBeNull();
    expect(planCrowdedWeek(FIVE, MON, 0, open)).toBeNull();
  });

  it("offers nothing in race week, or back from a long break", () => {
    const race = [...FIVE.slice(0, 4), run(SUN, "half_race")];
    expect(crowdedWeekChoices(race, MON, open)).toEqual([]);
    expect(planCrowdedWeek(race, MON, 2, open)).toBeNull();
    expect(crowdedWeekChoices(FIVE, MON, { ...open, returning: true })).toEqual(
      []
    );
  });

  it("takes a run missed earlier in the week out too, and names it apart", () => {
    const week = planCrowdedWeek(FIVE, WED, 1, {
      ...open,
      isDone: (id) => id === MON,
    });
    expect(week?.missed.map((r) => r.date)).toEqual([TUE]);
    expect(week?.kept.map((r) => r.date)).toEqual([SUN]);
    expect(week?.out.map((r) => r.date)).toEqual([THU, SAT]);
  });

  it("puts moved and swapped runs back as they were", () => {
    const days = [
      run(TUE, "easy_40", { userOverride: "easy_40", movedFromDate: MON }),
      run(THU, "easy_30", { status: "skipped" }),
      run(SUN, "long_16k"),
    ];
    const week = planCrowdedWeek(days, MON, 1, open)!;
    const cut = cutCrowdedRuns(days, new Set(week.out.map((r) => r.id)));
    expect(cut.map(isNotThisWeek)).toEqual([true, false, false]);
    expect(restoreCrowdedRuns(cut)).toEqual(days);
  });

  it("says when the two hard runs kept meet, and a day that is clear", () => {
    const days = [FIVE[0], FIVE[3], FIVE[4]];
    const schedule = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
      day: d,
      type: [1, 6, 0].includes(d) ? ("run" as const) : ("rest" as const),
    }));
    const moveFor = (all: ScheduledRunDay[], keep: number, today = MON) =>
      crowdedWeekMove(
        all,
        planCrowdedWeek(all, today, keep, open)!,
        schedule,
        today
      );
    const move = moveFor(days, 2);
    expect(move?.run.date).toBe(SAT);
    expect(move?.beside.date).toBe(SUN);
    // Monday held the run just taken out, so its day is free (D4).
    expect(move?.to).toBe(MON);
    // Apart already, one run alone, and on Saturday with nowhere to go.
    expect(moveFor(FIVE, 2)).toBeNull();
    expect(moveFor(FIVE, 1)).toBeNull();
    expect(
      moveFor(
        [
          run(SAT, "8x400"),
          run(SUN, "long_16k"),
          run(SAT, "easy_30", { id: "x" }),
        ],
        2,
        SAT
      )
    ).toBeNull();
  });

  it("names the week in a line", () => {
    const line = (keep: number, days = FIVE) =>
      crowdedWeekLine(planCrowdedWeek(days, MON, keep, open)!);
    expect(line(2)).toBe(
      "Kept: long run, tempo. Not this week: intervals, two easy runs."
    );
    expect(line(1, [FIVE[0], FIVE[4]])).toBe(
      "Kept: long run. Not this week: easy run."
    );
    expect(runsCounted(1)).toBe("One run");
    expect(runsCounted(2)).toBe("Two runs");
  });
});
