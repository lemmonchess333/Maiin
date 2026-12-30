import { describe, expect, it } from "vitest";
import {
  claimableRuns,
  claimMapFor,
  doneRunIds,
  earlierRunToPair,
  type SavedRunDoc,
} from "../runClaims";
import type { SavedRun } from "../savedRuns";
import { isRunDayComplete } from "../scheduledRunCompletion";
import { datedRuns } from "@/features/program/fetchRecentLayoff";
import type { ScheduledRunDay } from "@/features/program/programTypes";

/* The claim map as a pure call, the way the simulator reads it. The rules
   themselves are pinned through the hook (useClaimMapForProgram.test.ts). */

function run(id: string, day: string, overrides: Partial<SavedRun> = {}) {
  return {
    id,
    distance: 5000,
    duration: 1800,
    avgPace: 360,
    elevationGain: 0,
    calories: 0,
    activityType: "outdoor",
    completedAt: new Date(`${day}T07:30:00`),
    day,
    relativeEffort: null,
    savedAtSeconds: 1,
    ...overrides,
  } satisfies SavedRun;
}

function runDay(
  id: string,
  date: string,
  templateId: string,
  type: ScheduledRunDay["type"]
): ScheduledRunDay {
  return { id, weekKey: date, date, dayIndex: 2, templateId, type };
}

describe("claimMapFor", () => {
  it("fills a planned day with a run that counts on its date", () => {
    const days = [runDay("d1", "2026-09-08", "easy_30", "easy")];
    const claims = claimMapFor(
      days,
      claimableRuns([run("r1", "2026-09-08")]),
      {},
      "2026-09-08"
    );
    expect(claims.get("d1")?.claimedSavedRunId).toBe("r1");
  });

  it("fills a planned tempo with the tempo done on the treadmill, by its type (Pgm8)", () => {
    const days = [runDay("d1", "2026-09-08", "tempo_30", "tempo")];
    // 5:30 /km on the belt: no pace that counts a run of no quality type.
    const since = claimMapFor(
      days,
      claimableRuns([
        run("r1", "2026-09-08", {
          activityType: "tempo",
          place: "treadmill",
          avgPace: 330,
        }),
      ]),
      {},
      "2026-09-08"
    );
    expect(since.get("d1")?.claimedSavedRunId).toBe("r1");
    // Saved before Pgm8, the treadmill was its type, and the same tempo
    // left the day to a mark by hand.
    const before = claimMapFor(
      days,
      claimableRuns([
        run("r1", "2026-09-08", { activityType: "treadmill", avgPace: 330 }),
      ]),
      {},
      "2026-09-08"
    );
    expect(before.get("d1")?.claimedSavedRunId).toBeUndefined();
  });

  it("leaves a day to a run saved anyway, and marks by hand still count", () => {
    const days = [runDay("d1", "2026-09-08", "easy_30", "easy")];
    const runs = claimableRuns([
      run("r1", "2026-09-08", { savedAnyway: true }),
    ]);
    expect(runs).toEqual([]);
    expect(runs).toBe(claimableRuns([]));
    const claims = claimMapFor(
      days,
      runs,
      { d1: { completedAt: new Date("2026-09-08T08:00:00") } },
      "2026-09-08"
    );
    expect(claims.get("d1")).toEqual({
      claimedSavedRunId: undefined,
      manualCompleted: true,
      legacyCompleted: false,
    });
  });

  /* A treadmill run on race day is not the race (rankings spec, 22 November
     2026). The server refuses it (`isStrictRaceRun`), and no client write
     marks a race done (a race day takes no mark by hand), so the race day
     stays planned and the no-show sweep records it as missed. The claim map
     ticked it from a treadmill run that went 70% of the distance, so Train
     showed a race done that the server called missed. */
  it("leaves the race day to a treadmill run started from its slot, as a missed race", () => {
    const days = [runDay("race", "2027-03-28", "10k_race", "race")];
    const fromTheSlot = {
      distance: 10_050,
      avgPace: 300,
      templateId: "10k_race",
      activityType: "race",
    };
    for (const treadmill of [
      { place: "treadmill" as const },
      // Saved before the treadmill became a place (Pgm8).
      { activityType: "treadmill", place: "treadmill" as const },
    ]) {
      const claims = claimMapFor(
        days,
        claimableRuns([
          run("r1", "2027-03-28", { ...fromTheSlot, ...treadmill }),
        ]),
        {},
        "2027-03-28"
      );
      expect(claims.get("race")).toEqual({
        claimedSavedRunId: undefined,
        manualCompleted: false,
        legacyCompleted: false,
      });
    }
    // The same run outdoors, or typed in by someone who raced without
    // their phone, is the race.
    for (const outdoors of [{}, { activityType: "manual" }]) {
      const claims = claimMapFor(
        days,
        claimableRuns([
          run("r1", "2027-03-28", { ...fromTheSlot, ...outdoors }),
        ]),
        {},
        "2027-03-28"
      );
      expect(claims.get("race")?.claimedSavedRunId).toBe("r1");
    }
  });

  it("still fills an ordinary day with a treadmill run", () => {
    const days = [runDay("d1", "2027-03-25", "easy_30", "easy")];
    const claims = claimMapFor(
      days,
      claimableRuns([
        run("r1", "2027-03-25", { activityType: "easy", place: "treadmill" }),
      ]),
      {},
      "2027-03-25"
    );
    expect(claims.get("d1")?.claimedSavedRunId).toBe("r1");
  });
});

/* A week laid again reads what is done from the runs as the plan has them
   (`DatedRun`), and Home from the saved runs. The two must agree, or the
   plan asks again for a run Home shows done. */
describe("doneRunIds", () => {
  const MONDAY = "2026-09-07";
  const TUESDAY = "2026-09-08";
  const WEDNESDAY = "2026-09-09";
  const days = [
    { ...runDay("tempo", TUESDAY, "tempo_30", "tempo"), weekKey: MONDAY },
    { ...runDay("long", WEDNESDAY, "long_12k", "long"), weekKey: MONDAY },
  ];
  it.each<[string, SavedRun[], string[]]>([
    [
      "a fast run on its day",
      [run("r1", TUESDAY, { avgPace: 255 })],
      ["tempo"],
    ],
    ["one too slow for the day's tempo", [run("r1", TUESDAY)], []],
    [
      "a tempo on the treadmill, by its type",
      [run("r1", TUESDAY, { activityType: "tempo", place: "treadmill" })],
      ["tempo"],
    ],
    [
      "one started from a later day's run",
      [
        run("r1", TUESDAY, {
          distance: 12_000,
          scheduledRunId: "long",
          templateId: "long_12k",
        }),
      ],
      ["long"],
    ],
    ["one saved anyway", [run("r1", TUESDAY, { savedAnyway: true })], []],
    ["none", [], []],
  ])("answers as Home's claim map does: %s", (_what, saved, done) => {
    const claims = claimMapFor(days, claimableRuns(saved), {}, WEDNESDAY);
    const home = days
      .map((day) => day.id!)
      .filter((id) => isRunDayComplete(id, claims));
    expect(home).toEqual(done);
    expect([...doneRunIds(days, datedRuns(saved), {}, WEDNESDAY)]).toEqual(
      home
    );
  });

  it("keeps the marks by hand when the runs could not be read", () => {
    const marks = { tempo: { completedAt: new Date(`${TUESDAY}T08:00:00`) } };
    for (const runs of [null, undefined])
      expect([...doneRunIds(days, runs, marks, WEDNESDAY)]).toEqual(["tempo"]);
  });
});

describe("earlierRunToPair (Eng2 call 2)", () => {
  // Monday 7 September 2026 to Sunday 13 September.
  const doc = (id: string, date: string, seconds = 1): SavedRunDoc => ({
    id,
    date,
    createdAt: { seconds },
  });
  const byDate = (...runs: SavedRunDoc[]) => {
    const map = new Map<string, SavedRunDoc[]>();
    for (const r of runs) map.set(r.date!, [...(map.get(r.date!) ?? []), r]);
    return map;
  };

  it("offers the latest unplanned run on an earlier day of the week", () => {
    const runs = byDate(
      doc("mon", "2026-09-07"),
      doc("tue-1", "2026-09-08", 1),
      doc("tue-2", "2026-09-08", 2)
    );
    expect(earlierRunToPair("2026-09-10", runs)?.id).toBe("tue-2");
  });

  it("offers none from the day itself, a later day or the week before", () => {
    expect(
      earlierRunToPair(
        "2026-09-10",
        byDate(
          doc("same", "2026-09-10"),
          doc("later", "2026-09-11"),
          doc("last-week", "2026-09-06")
        )
      )
    ).toBeNull();
  });
});
