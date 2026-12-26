/**
 * PR-J chunk B3a — useClaimMap hook tests.
 *
 * The heavy lifting (date window, quality bucket, single-claim walk) lives in
 * `computeClaims`. This header used to say that logic was "exhaustively
 * covered by" `functions/__tests__/scheduledRunCompletion.test.js` (29 tests)
 * and `src/lib/__tests__/scheduledRunCompletion.cross.test.ts` — but BOTH were
 * deleted in #1733 along with the JS port they pinned (see the rationale in
 * `src/lib/scheduledRunCompletion.ts`). Nothing replaced them, so this file is
 * now the ONLY coverage of the completion predicate.
 *
 * That stale pointer had teeth: it told anyone extending these tests that the
 * distance and bucket branches were already covered elsewhere, which is a good
 * part of why the 70% gate went 1000x wrong (kilometres over metres) with a
 * green suite until #1834. If you add a branch to `computeClaims`, it gets its
 * test HERE.
 *
 * Beyond that predicate, this file pins hook-level behaviour:
 *   - subscription lifecycle (no user → empty, user → onSnapshot)
 *   - downstream wiring: snapshot rows reach computeClaims
 *   - Q3 P90: unclaimedByDate shares the same memo / excludes
 *     claimed savedRunIds
 *   - dateAnchor override (test hook for midnight-rollover effects)
 *
 * MIGRATED off the inline SDK factory 2026-07-26 (ADR-0009: one fake).
 * The old version stubbed `onSnapshot` to capture its callback and then
 * `pumpSnapshot()`d fabricated docs straight into it, so the suite fed
 * the hook rather than the hook reading a store. Runs are now real
 * documents under `users/u1/runs`, delivered by the fake's own
 * subscription — which means the query's `orderBy("completedAt", "desc")`
 * is exercised rather than bypassed, and "no user ⇒ no subscription" can
 * be asserted against the read log instead of against the stub's own
 * array. The fake leaves out a document that lacks the ordered field, as
 * Firestore does, so these fixtures carry `completedAt` and no `createdAt`:
 * the fields RunSummary writes. This header once named `createdAt`, which
 * no saved run has ever carried, and the suite passed because the fake
 * returned documents the real query left out.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { Timestamp } from "firebase/firestore";
import {
  seedFirestore,
  resetFirestore,
  readLog,
  flushSnapshots,
  failNextFirestore,
  setSnapshotMetadata,
} from "@/test/firestoreHarness";

const mockUser: { uid: string } | null = { uid: "u1" };
let currentUser: { uid: string } | null = mockUser;

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: currentUser }),
  useUid: () => ({ user: currentUser }).user?.uid ?? null,
}));

vi.mock("@/lib/firebase", () => ({ db: {} }));

vi.mock("firebase/firestore");

interface ProgramStateLike {
  runDays?: Array<Record<string, unknown>>;
  manualCompletions?: Record<string, unknown>;
}
let mockProgramState: ProgramStateLike | null = null;

import type { ProgramState } from "@/features/program/programTypes";
import {
  claimWindowStart,
  useClaimMapForProgram,
} from "../useClaimMapForProgram";
function useClaimMap(dateAnchor?: string) {
  return useClaimMapForProgram(
    mockProgramState as ProgramState | null,
    dateAnchor
  );
}

const RUNS = "users/u1/runs";

/** Seed saved-run documents the hook's own subscription will deliver.
 *  Every saved run carries its duration, so each fixture has one unless
 *  it sets its own. */
function seedRuns(docs: Array<{ id: string; data: Record<string, unknown> }>) {
  const tree: Record<string, Record<string, unknown>> = {};
  for (const d of docs) tree[`${RUNS}/${d.id}`] = { duration: 1800, ...d.data };
  seedFirestore(tree);
}

/** Modern event-day and legacy completion-time subscriptions. */
const runSubscriptions = () =>
  readLog().filter((r) => r.op === "onSnapshot" && r.path === RUNS).length;

describe("completion evidence for plan editing", () => {
  beforeEach(() => {
    resetFirestore();
    currentUser = mockUser;
    mockProgramState = null;
  });

  it("does not treat an empty cached claim map as complete evidence", async () => {
    setSnapshotMetadata(RUNS, { fromCache: true });
    const { result } = renderHook(() => useClaimMap("2026-10-28"));
    expect(result.current.evidenceReady).toBe(false);
    await flushSnapshots();
    expect(result.current.loading).toBe(false);
    expect(result.current.claimMap.size).toBe(0);
    expect(result.current.evidenceReady).toBe(false);
    setSnapshotMetadata(RUNS, { fromCache: false });
    await flushSnapshots();
    expect(result.current.evidenceReady).toBe(true);
  });

  it("exposes a failed completion read and recovers through refresh", async () => {
    failNextFirestore("onSnapshot", { path: RUNS, code: "unavailable" });
    const { result } = renderHook(() => useClaimMap("2026-10-28"));
    await flushSnapshots();
    expect(result.current.failed).toBe(true);
    expect(result.current.evidenceReady).toBe(false);
    act(() => result.current.refresh());
    await flushSnapshots();
    expect(result.current.failed).toBe(false);
    expect(result.current.evidenceReady).toBe(true);
  });

  it("rechecks completion when a saved distance is corrected without changing its id or time", async () => {
    mockProgramState = {
      runDays: [
        {
          id: "rd-corrected",
          templateId: "long_15k",
          type: "long",
          date: "2026-10-28",
          dayIndex: 3,
        },
      ],
      manualCompletions: {},
    };
    const record = {
      date: "2026-10-28",
      distance: 5000,
      avgPace: 360,
      completedAt: Timestamp.fromDate(new Date("2026-10-28T12:00:00Z")),
    };
    seedRuns([{ id: "corrected", data: record }]);
    const { result } = renderHook(() => useClaimMap("2026-10-28"));
    await flushSnapshots();
    expect(
      result.current.claimMap.get("rd-corrected")?.claimedSavedRunId
    ).toBeUndefined();
    act(() =>
      seedRuns([{ id: "corrected", data: { ...record, distance: 12000 } }])
    );
    await flushSnapshots();
    expect(result.current.claimMap.get("rd-corrected")?.claimedSavedRunId).toBe(
      "corrected"
    );
  });
});

describe("useClaimMap", () => {
  beforeEach(() => {
    resetFirestore();
    currentUser = mockUser;
    mockProgramState = null;
  });

  /**
   * Race day must complete on a race-templated run REGARDLESS of pace.
   * You can pace a friend, have a bad day, or run it as a fun run — it is
   * still the race, and gating on pace is how a genuine race day gets
   * left incomplete.
   *
   * This went unreachable in two independent ways at once, and the
   * fixtures below are deliberately production-shaped so neither can come
   * back:
   *   - `runDay.templateId` is `5k_race`, never the literal "race";
   *   - the saved doc carries `actualTemplateId`, NOT a plain `templateId`
   *     (RunSummary writes no such field), so the adapter's value was
   *     undefined for every real run.
   * An easy `avgPace` is used so the short-circuit is the ONLY thing that
   * can complete the slot — with it broken, the pace-bucket check rejects.
   */
  it("completes race day on a race-templated run at an EASY pace", async () => {
    mockProgramState = {
      runDays: [
        {
          id: "rd-race",
          date: "2026-05-26",
          dayIndex: 2,
          templateId: "5k_race", // real id — never the literal "race"
          type: "race",
          status: "planned",
        },
      ],
    };
    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      seedRuns([
        {
          id: "run-race",
          data: {
            date: "2026-05-26",
            distance: 5000,
            duration: 1800,
            avgPace: 360, // 6:00/km — "easy" bucket, not quality
            actualTemplateId: "5k_race", // the field docs actually carry
            completedAt: { seconds: 1780000000 },
          },
        },
      ]);
      await flushSnapshots();
    });

    expect(result.current.claimMap.get("rd-race")?.claimedSavedRunId).toBe(
      "run-race"
    );
  });

  /**
   * The same race, run WITHOUT launching it from the scheduled slot.
   *
   * The test above proves the short-circuit fires when the saved doc
   * carries a race `actualTemplateId` — but that field is only set when
   * the run went through the plan. `freeformPlanMetadata` writes
   * `actualTemplateId: null`, so a user who taps Start Run on the start
   * line saves a run with no template at all. That is the obvious
   * race-morning behaviour, and it used to fall straight through to the
   * pace bar.
   *
   * The bar is 270 s/km. A 42.2 km finish at 5:30/km — a good club
   * marathon — read as "easy" and left race day blank; only a
   * sub-4:30/km amateur was unaffected, which inverts who the leniency
   * was written for. The date and the full distance were both already
   * matched.
   *
   * Deliberately driven through the hook's REAL deps (`RUN_TEMPLATES`,
   * the 270 s/km bucket, the metres distance map) rather than injected
   * ones, because the bug was in what production wires up, not in the
   * predicate's own arithmetic.
   */
  it("completes race day on an UNTEMPLATED run — a real marathon finish", async () => {
    mockProgramState = {
      runDays: [
        {
          id: "rd-marathon",
          date: "2026-05-26",
          dayIndex: 2,
          templateId: "marathon_race",
          type: "race",
          status: "planned",
        },
      ],
    };
    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      seedRuns([
        {
          id: "run-marathon",
          data: {
            date: "2026-05-26",
            distance: 42200,
            duration: 13926,
            avgPace: 330, // 5:30/km — "easy" bucket
            // No actualTemplateId / plannedTemplateId: freeform start.
            completedAt: { seconds: 1780000000 },
          },
        },
      ]);
      await flushSnapshots();
    });

    expect(result.current.claimMap.get("rd-marathon")?.claimedSavedRunId).toBe(
      "run-marathon"
    );
  });

  /**
   * …and the leniency stops at the race slot's own distance gate, so
   * "race day completes on anything" is not what shipped. A 10 km
   * shakeout on marathon morning is 24% of the planned distance and
   * claims nothing — without this, the fix above would read as
   * "untemplated run + race day ⇒ complete".
   */
  it("does NOT complete race day on a short shakeout", async () => {
    mockProgramState = {
      runDays: [
        {
          id: "rd-marathon",
          date: "2026-05-26",
          dayIndex: 2,
          templateId: "marathon_race",
          type: "race",
          status: "planned",
        },
      ],
    };
    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      seedRuns([
        {
          id: "run-shakeout",
          data: {
            date: "2026-05-26",
            distance: 10000,
            duration: 3300,
            avgPace: 330,
            completedAt: { seconds: 1780000000 },
          },
        },
      ]);
      await flushSnapshots();
    });

    expect(
      result.current.claimMap.get("rd-marathon")?.claimedSavedRunId
    ).toBeUndefined();
  });

  it("returns empty result and skips subscription when there is no user", () => {
    currentUser = null;
    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    expect(runSubscriptions()).toBe(0);
    expect(result.current.claimMap.size).toBe(0);
    expect(result.current.unclaimedByDate.size).toBe(0);
    expect(result.current.loading).toBe(false);
  });

  it("subscribes to both run windows and derives the claim map from snapshot + programState", async () => {
    mockProgramState = {
      runDays: [
        {
          id: "rd-1",
          date: "2026-05-26",
          dayIndex: 2,
          templateId: "easy-5k",
          type: "easy",
          status: "planned",
        },
      ],
      manualCompletions: {},
    };

    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    expect(runSubscriptions()).toBe(2);

    await act(async () => {
      seedRuns([
        {
          id: "saved-1",
          data: {
            date: "2026-05-26",
            distance: 5000,
            avgPace: 330,
            templateId: "easy-5k",
            completedAt: Timestamp.fromMillis(1779786000_000),
          },
        },
      ]);
      await flushSnapshots();
    });

    const claim = result.current.claimMap.get("rd-1");
    expect(claim?.claimedSavedRunId).toBe("saved-1");
    expect(result.current.unclaimedByDate.size).toBe(0);
  });

  it("returns unclaimed saved runs keyed by date when no slot matches (Q3 P90)", async () => {
    // Plan has nothing on this date — the saved run can't claim a slot.
    mockProgramState = { runDays: [], manualCompletions: {} };

    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      seedRuns([
        {
          id: "extra-1",
          data: {
            date: "2026-05-26",
            distance: 8000,
            avgPace: 300,
            templateId: "freerun",
            completedAt: Timestamp.fromMillis(1779786000_000),
          },
        },
      ]);
      await flushSnapshots();
    });

    const extras = result.current.unclaimedByDate.get("2026-05-26");
    expect(extras).toHaveLength(1);
    expect(extras?.[0].id).toBe("extra-1");
    expect(result.current.claimMap.size).toBe(0);
  });

  it("reads a run saved the way RunSummary saves it: completedAt, no createdAt", async () => {
    // The listener ordered by `createdAt`, which no saved run carries, so in
    // production it read nothing: no planned run was ever claimed and no run
    // reached Home's week. These are the fields a saved run has.
    mockProgramState = { runDays: [], manualCompletions: {} };

    const { result } = renderHook(() => useClaimMap("2026-10-03"));
    await act(async () => {
      seedRuns([
        {
          id: "saved-from-summary",
          data: {
            date: "2026-10-03",
            distance: 5000,
            duration: 1860,
            avgPace: 372,
            activityType: "easy",
            startedAt: Timestamp.fromMillis(1790932500_000),
            completedAt: Timestamp.fromMillis(1790934400_000),
            _offlineCreatedAt: 1790934400_000,
            planMode: "freeform",
          },
        },
      ]);
      await flushSnapshots();
    });

    expect(
      result.current.unclaimedByDate.get("2026-10-03")?.map((r) => r.id)
    ).toEqual(["saved-from-summary"]);
  });

  it("propagates manualCompletions into the claim map without a saved-run match", async () => {
    mockProgramState = {
      runDays: [
        {
          id: "rd-2",
          date: "2026-05-20",
          dayIndex: 3,
          templateId: "easy-5k",
          type: "easy",
          status: "planned",
        },
      ],
      manualCompletions: {
        "rd-2": { runDayId: "rd-2", completedAt: 1716000000_000 },
      },
    };

    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      seedRuns([]);
    });

    const claim = result.current.claimMap.get("rd-2");
    expect(claim?.manualCompleted).toBe(true);
    expect(claim?.claimedSavedRunId).toBeUndefined();
  });

  it("uses dateAnchor override so callers can drive midnight-rollover behaviour", () => {
    mockProgramState = { runDays: [], manualCompletions: {} };
    const { result: r1 } = renderHook(() => useClaimMap("2026-05-26"));
    expect(r1.current.today).toBe("2026-05-26");

    const { result: r2 } = renderHook(() => useClaimMap("2026-06-01"));
    expect(r2.current.today).toBe("2026-06-01");
  });
});

/**
 * Saved runs are one account's evidence. On a mount that stays up across a
 * sign-out or a switch, another account's runs must not claim this plan's
 * slots — not even in the render before the new account's listener lands.
 * The fake answers a listener synchronously on subscribe, so the switch
 * case records every render: `result.current` alone only shows the last.
 */
/* Red before: the offer was made from the phone's copy, and nothing on the
   server refuses a long run already run on another device. */
describe("Sunday's long run, offered on Monday (D4)", () => {
  const LAST = "2026-05-18";
  const SUNDAY = "2026-05-24";
  const MONDAY = "2026-05-25";
  const planned = (id: string, date: string, templateId: string) => ({
    id,
    date,
    dayIndex: new Date(`${date}T12:00:00Z`).getUTCDay(),
    weekKey: date <= SUNDAY ? LAST : MONDAY,
    templateId,
    type: templateId.split("_")[0],
    completed: false,
    status: "planned",
  });
  const run = (id: string, day: string, data: Record<string, unknown>) => ({
    id,
    data: {
      date: day,
      avgPace: 360,
      completedAt: Timestamp.fromDate(new Date(`${day}T08:00:00Z`)),
      ...data,
    },
  });
  beforeEach(() => {
    resetFirestore();
    currentUser = mockUser;
    mockProgramState = {
      runPlan: {
        mode: "race_prep",
        currentWeek: 5,
        totalWeeks: 12,
        raceGoal: { distance: "half", targetDate: "2026-07-12" },
      },
      runDays: [
        planned("mon", MONDAY, "easy_30"),
        planned("wed", "2026-05-27", "tempo_20"),
        planned("sun", "2026-05-31", "long_14k"),
      ],
      runWeekHistory: [
        {
          weekKey: LAST,
          runDays: [
            planned("tue", "2026-05-19", "easy_30"),
            planned("long", SUNDAY, "long_12k"),
          ],
        },
      ],
    } as ProgramStateLike;
    seedRuns([run("tuesday", "2026-05-19", { distance: 5000 })]);
  });

  it("waits for the server, and is not made for a run saved on another device", async () => {
    setSnapshotMetadata(RUNS, { fromCache: true });
    const { result } = renderHook(() => useClaimMap(MONDAY));
    await flushSnapshots();
    expect(result.current.loading).toBe(false);
    expect(result.current.longRunOffer).toBeNull();
    await act(async () => {
      seedRuns([
        run("sunday", SUNDAY, {
          distance: 12000,
          duration: 4400,
          scheduledRunId: "long",
        }),
      ]);
      setSnapshotMetadata(RUNS, { fromCache: false });
    });
    await flushSnapshots();
    expect(result.current.evidenceReady).toBe(true);
    expect(result.current.longRunOffer).toBeNull();
  });

  it("is made once the server says Sunday had no run", async () => {
    setSnapshotMetadata(RUNS, { fromCache: true });
    const { result } = renderHook(() => useClaimMap(MONDAY));
    await flushSnapshots();
    await act(async () => {
      setSnapshotMetadata(RUNS, { fromCache: false });
    });
    await flushSnapshots();
    expect(result.current.longRunOffer).toMatchObject({
      when: "today",
      run: { id: "long" },
    });
  });
});

describe("useClaimMap - account ownership", () => {
  beforeEach(() => {
    resetFirestore();
    currentUser = mockUser;
    mockProgramState = {
      runDays: [
        {
          id: "rd-1",
          date: "2026-05-26",
          dayIndex: 2,
          templateId: "easy-5k",
          type: "easy",
          status: "planned",
        },
      ],
      manualCompletions: {},
    };
    seedFirestore({
      "users/u1/runs/saved-1": {
        date: "2026-05-26",
        distance: 5000,
        duration: 1650,
        avgPace: 330,
        templateId: "easy-5k",
        completedAt: Timestamp.fromMillis(1779786000_000),
      },
    });
  });

  it("drops the previous account's runs on sign-out", () => {
    const { result, rerender } = renderHook(() => useClaimMap("2026-05-26"));
    expect(result.current.claimMap.get("rd-1")?.claimedSavedRunId).toBe(
      "saved-1"
    );

    currentUser = null;
    rerender();
    expect(
      result.current.claimMap.get("rd-1")?.claimedSavedRunId
    ).toBeUndefined();
    expect(result.current.unclaimedByDate.size).toBe(0);
    expect(result.current.loading).toBe(false);
  });

  it("never lets account A's runs claim a slot for account B", () => {
    seedFirestore({
      // B's own run, on a date no slot can claim (two days after the
      // planned day, inside the window the hook reads), so B's arrival is
      // visible as an extra.
      "users/u2/runs/b-run": {
        date: "2026-05-28",
        distance: 8000,
        duration: 2400,
        avgPace: 300,
        completedAt: Timestamp.fromMillis(1779958800_000),
      },
    });
    const renders: { uid: string | undefined; claimed?: string }[] = [];
    const { result, rerender } = renderHook(() => {
      const hook = useClaimMap("2026-05-26");
      renders.push({
        uid: currentUser?.uid,
        claimed: hook.claimMap.get("rd-1")?.claimedSavedRunId,
      });
      return hook;
    });
    expect(result.current.claimMap.get("rd-1")?.claimedSavedRunId).toBe(
      "saved-1"
    );

    currentUser = { uid: "u2" };
    rerender();
    expect(result.current.unclaimedByDate.get("2026-05-28")?.[0].id).toBe(
      "b-run"
    );
    const underB = renders.filter((r) => r.uid === "u2");
    expect(underB.length).toBeGreaterThan(0);
    expect(underB.map((r) => r.claimed)).not.toContain("saved-1");
  });
});
/**
 * The 70% distance gate (PR-J-Q1 pin P2).
 *
 * These are the tests the file was missing. Until 2026-08-02 the planned
 * distance was fed to `computeClaims` in KILOMETRES while `saved.distance` is
 * METRES, so the ratio ran 1000x high and the gate never rejected anything.
 * Nothing caught it because every fixture above either uses a templateId that
 * is not in RUN_TEMPLATES at all (`easy-5k`, `freerun` -> planned 0 -> the
 * distance branch is skipped) or sits far above the bar, and not one asserted
 * a REJECTION.
 *
 * `long_15k` is deliberate: type "long" buckets as "easy", so no pace
 * requirement can mask what the distance branch decides.
 */
describe("claimWindowStart", () => {
  it("starts a day before the earlier of this week and the earliest planned day", () => {
    // Monday 19 October 2026: the week begins on the Monday.
    expect(claimWindowStart("2026-10-21", [])).toBe("2026-10-18");
    expect(
      claimWindowStart("2026-10-21", [
        { date: "2026-10-23" },
        { date: "2026-10-14" },
      ])
    ).toBe("2026-10-13");
    // A malformed date is not a bound.
    expect(claimWindowStart("2026-10-21", [{ date: "soon" }, {}])).toBe(
      "2026-10-18"
    );
  });

  it("reads runs from that day on, not every run the account has", async () => {
    resetFirestore();
    currentUser = mockUser;
    mockProgramState = {
      runDays: [
        {
          id: "rd-1",
          date: "2026-05-26",
          templateId: "easy-5k",
          status: "planned",
        },
      ],
      manualCompletions: {},
    };
    seedRuns([
      {
        id: "years-ago",
        data: {
          date: "2024-05-26",
          distance: 5000,
          completedAt: Timestamp.fromMillis(1716700000_000),
        },
      },
      {
        id: "this-plan",
        data: {
          date: "2026-05-28",
          distance: 5000,
          completedAt: Timestamp.fromMillis(1779958800_000),
        },
      },
    ]);
    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      await flushSnapshots();
    });
    expect(result.current.runs.map((r) => r.id)).toEqual(["this-plan"]);
  });

  // A starter stage is weighed by run days since it began, up to two weeks
  // back: Home read only this week and missed a goal reached over two.
  it("reads a starter stage's runs from its first week", async () => {
    expect(
      claimWindowStart("2026-10-21", [], {
        mode: "starter",
        stageWeekKey: "2026-10-19",
        stageStartedWeek: "2026-10-12",
      })
    ).toBe("2026-10-11");
    // At most two weeks back, however long the stage has run.
    expect(
      claimWindowStart("2026-10-21", [], {
        mode: "starter",
        stageWeekKey: "2026-10-19",
        stageStartedWeek: "2026-09-07",
      })
    ).toBe("2026-10-04");
    // Another plan reads this week, as before.
    expect(
      claimWindowStart("2026-10-21", [], {
        mode: "race_prep",
        stageWeekKey: "2026-10-19",
        stageStartedWeek: "2026-10-12",
      })
    ).toBe("2026-10-18");

    resetFirestore();
    currentUser = mockUser;
    mockProgramState = {
      runDays: [],
      manualCompletions: {},
      runPlan: {
        mode: "starter",
        stageWeekKey: "2026-05-25",
        stageStartedWeek: "2026-05-18",
      },
    } as unknown as typeof mockProgramState;
    seedRuns([
      {
        id: "last-week",
        data: {
          date: "2026-05-20",
          distance: 3000,
          completedAt: Timestamp.fromMillis(1779270000_000),
        },
      },
    ]);
    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      await flushSnapshots();
    });
    expect(result.current.runs.map((r) => r.id)).toEqual(["last-week"]);
  });
});

describe("useClaimMap - distance threshold", () => {
  // Sibling describe: the beforeEach above does not reach here, and without
  // its own reset the saved runs from earlier tests stay in the store and
  // compete for the slot through the single-claim walk.
  beforeEach(() => {
    resetFirestore();
    currentUser = mockUser;
    mockProgramState = null;
  });

  const LONG_15K_DAY = {
    id: "rd-long",
    date: "2026-05-26",
    dayIndex: 2,
    templateId: "long_15k",
    type: "long",
    status: "planned",
  };

  async function claimFor(
    runDay: Record<string, unknown>,
    distance: number
  ): Promise<ReturnType<typeof useClaimMap>> {
    mockProgramState = { runDays: [runDay], manualCompletions: {} };
    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      seedRuns([
        {
          id: "saved-d",
          data: {
            date: "2026-05-26",
            distance,
            avgPace: 330,
            completedAt: Timestamp.fromMillis(1779786000_000),
          },
        },
      ]);
      await flushSnapshots();
    });
    return result.current;
  }

  it("REJECTS a saved run below 70% of the planned distance", async () => {
    // 5km against a 15km slot = 33%.
    const r = await claimFor(LONG_15K_DAY, 5000);
    expect(r.claimMap.get("rd-long")?.claimedSavedRunId).toBeUndefined();
    // It is not silently dropped either - it surfaces as an extra run.
    expect(r.unclaimedByDate.get("2026-05-26")).toHaveLength(1);
  });

  it("accepts a saved run at exactly the 70% boundary", async () => {
    const r = await claimFor(LONG_15K_DAY, 10500);
    expect(r.claimMap.get("rd-long")?.claimedSavedRunId).toBe("saved-d");
  });

  it("accepts a saved run above the threshold", async () => {
    const r = await claimFor(LONG_15K_DAY, 15000);
    expect(r.claimMap.get("rd-long")?.claimedSavedRunId).toBe("saved-d");
  });

  it("compares METRES to METRES - a 60m run cannot claim a 15K slot", async () => {
    // The regression test for the unit bug. Under the old kilometre-valued
    // lookup this was 60 / 15 = 4, comfortably over the 0.7 bar, so a
    // sixty-metre walk completed a 15K long run. It must now be 60 / 15000.
    // (Sixty metres, not less: a run under 50 m counts nowhere, so it could
    // not claim the slot whatever the gate did.)
    const r = await claimFor(LONG_15K_DAY, 60);
    expect(r.claimMap.get("rd-long")?.claimedSavedRunId).toBeUndefined();
    expect(r.unclaimedByDate.get("2026-05-26")).toHaveLength(1);
  });

  it("a run saved anyway completes no planned run and is not an extra", async () => {
    // It counts in no total (`isVolumeEligible`), so the strip agrees with
    // the week's counts. The planned run can still be marked done by hand.
    mockProgramState = { runDays: [LONG_15K_DAY], manualCompletions: {} };
    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      seedRuns([
        {
          id: "saved-anyway",
          data: {
            date: "2026-05-26",
            distance: 15000,
            avgPace: 330,
            savedAnyway: true,
            completedAt: Timestamp.fromMillis(1779786000_000),
          },
        },
      ]);
      await flushSnapshots();
    });
    expect(
      result.current.claimMap.get("rd-long")?.claimedSavedRunId
    ).toBeUndefined();
    expect(result.current.unclaimedByDate.size).toBe(0);
    // Still read: the week's counts apply their own rule to it.
    expect(result.current.runs.map((run) => run.id)).toEqual(["saved-anyway"]);
  });

  it("judges a swapped day against the OVERRIDE, not the original template", async () => {
    // Tired user swaps their 15K down to an easy 30. `easy_30` is
    // duration-based (no targetDistanceKm), so the distance branch is skipped
    // and a 5km run completes the day. Resolving `templateId` alone would
    // still hold them to the 15K bar and reject it.
    const r = await claimFor(
      { ...LONG_15K_DAY, userOverride: "easy_30" },
      5000
    );
    expect(r.claimMap.get("rd-long")?.claimedSavedRunId).toBe("saved-d");
  });
});
/**
 * The quality-bucket half of the same "which session is this day?" question.
 *
 * `tempo_20` and `easy_30` are deliberate: neither carries a
 * `targetDistanceKm`, so planned distance is 0 and the distance branch is
 * skipped entirely — whatever these assert is the BUCKET's doing.
 */
describe("useClaimMap - quality bucket honours userOverride", () => {
  beforeEach(() => {
    resetFirestore();
    currentUser = mockUser;
    mockProgramState = null;
  });

  async function claimWith(
    runDay: Record<string, unknown>,
    avgPace: number
  ): Promise<ReturnType<typeof useClaimMap>> {
    mockProgramState = { runDays: [runDay], manualCompletions: {} };
    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      seedRuns([
        {
          id: "saved-b",
          data: {
            date: "2026-05-26",
            distance: 6000,
            avgPace,
            completedAt: Timestamp.fromMillis(1779786000_000),
          },
        },
      ]);
      await flushSnapshots();
    });
    return result.current;
  }

  const EASY_PACE = 330; // 5:30/km — reads as "easy"

  it("an easy day swapped UP to a tempo is not completed by an easy run", async () => {
    // Reading `templateId` alone would bucket this as easy and complete it.
    const r = await claimWith(
      {
        id: "rd-up",
        date: "2026-05-26",
        dayIndex: 2,
        templateId: "easy_30",
        userOverride: "tempo_20",
        type: "easy",
        status: "planned",
      },
      EASY_PACE
    );
    expect(r.claimMap.get("rd-up")?.claimedSavedRunId).toBeUndefined();
  });

  /* The 270 s/km bucket line itself, which nothing held. Measured on the
     suite as it stood: tightening `defaultPaceBucketFor`'s threshold from
     270 to 200 left all 15 tests green, while loosening it to 400 or 999
     failed. Only one direction of drift was caught.

     That asymmetry matters more than it looks. Tightening makes quality
     days HARDER to claim — at 200 s/km (3:20/km) an ordinary runner's
     tempo stops completing its own tempo slot and the day reads blank.
     It is the same shape as the race-day conjunct this file's other
     tests exist for: "Only a sub-4:30/km amateur was unaffected, which
     inverts who the leniency was written for."

     `tempo_20` carries no `targetDistanceKm`, so its planned distance is
     0 and the distance gate is skipped — these two cases turn on pace
     and nothing else. */
  it("completes a tempo day at 269 s/km, one second inside the bucket", async () => {
    const r = await claimWith(
      {
        id: "rd-fast",
        date: "2026-05-26",
        dayIndex: 2,
        templateId: "tempo_20",
        type: "tempo",
        status: "planned",
      },
      269
    );
    expect(r.claimMap.get("rd-fast")?.claimedSavedRunId).toBe("saved-b");
  });

  it("leaves it unclaimed at exactly 270 s/km — the bound is strict", async () => {
    /* Worth knowing rather than fixing: `tempo_20.config.targetPace` is
       ALSO 270, so a runner who hits their prescribed tempo pace exactly
       buckets as "easy" and does not complete the day. avgPace is
       duration/distance, so landing on 270.000 is measure-zero in
       practice — but the coincidence is exactly what would tempt someone
       into flipping `<` to `<=` without noticing they had moved the line
       for every other template too. Pinned so that change is a decision. */
    const r = await claimWith(
      {
        id: "rd-onthe-line",
        date: "2026-05-26",
        dayIndex: 2,
        templateId: "tempo_20",
        type: "tempo",
        status: "planned",
      },
      270
    );
    expect(r.claimMap.get("rd-onthe-line")?.claimedSavedRunId).toBeUndefined();
  });

  /* F13: none of the 86 tempo and interval sessions the training-engine
     simulator's runners did counted, the warm-up and cool-down putting
     the whole run's average over the bar above. A run done as a tempo is
     one, whatever its pace (Pgm7 A5); the bar stays for a run with no
     session type. Red before: the claim map read only the pace. */
  it("completes a tempo day with the run done as that tempo, at an ordinary pace", async () => {
    mockProgramState = {
      runDays: [
        {
          id: "rd-done-as-tempo",
          date: "2026-05-26",
          dayIndex: 2,
          templateId: "tempo_20",
          type: "tempo",
          status: "planned",
        },
      ],
      manualCompletions: {},
    };
    const { result } = renderHook(() => useClaimMap("2026-05-26"));
    await act(async () => {
      seedRuns([
        {
          id: "saved-tempo",
          data: {
            date: "2026-05-26",
            distance: 7000,
            avgPace: EASY_PACE,
            activityType: "tempo",
            actualTemplateId: "tempo_20",
            completedAt: Timestamp.fromMillis(1779786000_000),
          },
        },
      ]);
      await flushSnapshots();
    });
    expect(
      result.current.claimMap.get("rd-done-as-tempo")?.claimedSavedRunId
    ).toBe("saved-tempo");
  });

  it("a tempo day swapped DOWN to easy IS completed by an easy run", async () => {
    // The user removed the quality requirement; holding them to the tempo's
    // pace bar would be judging a session they chose not to do.
    const r = await claimWith(
      {
        id: "rd-down",
        date: "2026-05-26",
        dayIndex: 2,
        templateId: "tempo_20",
        userOverride: "easy_30",
        type: "tempo",
        status: "planned",
      },
      EASY_PACE
    );
    expect(r.claimMap.get("rd-down")?.claimedSavedRunId).toBe("saved-b");
  });
});
