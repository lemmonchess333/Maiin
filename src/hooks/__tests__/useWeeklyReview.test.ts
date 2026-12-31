/**
 * useWeeklyReview — second exemplar of the ADR-0009 Firestore seam, chosen
 * because it is the hook the seam most obviously unblocks: eight parallel
 * reads (six queries, three document gets), a conditional follow-up probe,
 * and a sessionStorage cache, all of which had to be simulated by hand
 * before. Under the fake the whole assembly is expressed as seeded data.
 *
 * Note there is no `vi.mock("@/lib/api")` here even though the hook calls
 * `fetchBodyweightLogs`. That helper reads Firestore through the same SDK,
 * so mocking the SDK once covers it — the seam composes through the app's
 * own layers rather than needing a mock per layer.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

let mockProfile: Record<string, unknown> | null = null;
let mockIsPro = false;
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: mockIsPro }),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "u1" }, profile: mockProfile }),
  useUid: () =>
    ({ user: { uid: "u1" }, profile: mockProfile }).user?.uid ?? null,
}));

import {
  useWeeklyReview,
  useReviewEligibility,
  reviewedWeekKey,
} from "../useWeeklyReview";
import {
  seedFirestore,
  resetFirestore,
  failNextFirestore,
} from "@/test/firestoreHarness";
import { savedRunDoc } from "@/test/sessionFixtures";
import { verdictFor } from "@/lib/weeklyReviewViewModel";

/** Wed 15 Jul 2026 → current week Mon 13th, reviewed week Mon 6th–Sun 12th. */
const NOW = new Date(2026, 6, 15, 9, 0, 0);
const WEEK = "2026-07-06";

function lift(date: string, weightKg: number, reps: number) {
  return {
    date,
    exercises: [{ exerciseName: "Bench Press", sets: [{ weightKg, reps }] }],
  };
}

beforeEach(() => {
  resetFirestore();
  // Only `Date` — faking setTimeout as well would freeze the clock that
  // `waitFor` polls on, and every await here would hang.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  sessionStorage.clear();
  localStorage.clear();
  mockIsPro = false;
  mockProfile = {
    targetCalories: 2400,
    weekSchedule: [
      { type: "lift" },
      { type: "run" },
      { type: "lift" },
      { type: "rest" },
      { type: "lift" },
      { type: "run" },
      { type: "rest" },
    ],
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("reviewedWeekKey", () => {
  it("names the last COMPLETED week, not the one in progress", () => {
    expect(reviewedWeekKey(NOW)).toBe(WEEK);
  });
});

describe("useWeeklyReview assembly", () => {
  it("assembles lifts, runs, meals and PI from the reviewed week only", async () => {
    seedFirestore({
      // In-week
      "users/u1/workouts/w1": lift("2026-07-06", 100, 5),
      "users/u1/workouts/w2": lift("2026-07-08", 105, 5),
      // Out of week — must not be counted
      "users/u1/workouts/w3": lift("2026-07-13", 200, 5),
      "users/u1/runs/r1": savedRunDoc("2026-07-07", {
        distance: 5000,
        duration: 1500,
      }),
      "users/u1/runs/r2": savedRunDoc("2026-07-11", {
        distance: 10000,
        duration: 3000,
      }),
      "users/u1/meals/m1": { date: "2026-07-06", totalCalories: 2200 },
      "users/u1/meals/m2": { date: "2026-07-07", totalCalories: 2600 },
      // Compute-date keys: the doc that summarises the reviewed week
      // landed the Monday AFTER it (2026-07-13); the one named after the
      // week's own first day is last week's number.
      "users/u1/performance/2026-07-13": {
        weekKey: "2026-07-13",
        performanceIndex: 68,
      },
      "users/u1/performance/2026-07-06": {
        weekKey: "2026-07-06",
        performanceIndex: 60,
      },
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    const review = result.current.review!;
    expect(review.weekKey).toBe(WEEK);
    expect(review.range).toEqual({ start: WEEK, end: "2026-07-12" });
    // 68 against 60: a change of 8 in the moderate band picks the verdict;
    // the review carries no number (App1 Q12).
    expect(review.headline).toEqual({
      verdict: verdictFor({
        delta: 8,
        loadBand: "moderate",
        deloadRecommended: false,
      }),
      deload: false,
    });
    expect(review.training?.lifts).toMatchObject({ done: 2, planned: 3 });
    expect(review.training?.runs).toMatchObject({ count: 2, km: 15 });
    expect(review.nutrition).toMatchObject({
      daysLogged: 2,
      avgCalories: 2400,
      target: 2400,
    });
  });

  it("quotes the ADAPTIVE target for an engaged Pro user, like the PI does", async () => {
    /* The recap's calorie line and the PI's adherence factor must name the
       same number. `profile.targetCalories` deliberately never moves once
       the adaptive layer engages — the estimator reads it as its own
       anchor — so quoting it here scored a compliant Pro user against a
       target the app stopped showing weeks earlier, right beside the
       `retuned` chip proving this surface knows the adaptive layer
       exists. Resolution goes through the snapshot resolver pinned to the
       server's by adaptiveTargetMirror.cross.test.ts. */
    mockIsPro = true;
    mockProfile = {
      ...mockProfile,
      adaptiveCapState: {
        lastApplied: 2100,
        lastAppliedAt: "2026-07-01T08:00:00.000Z",
      },
    };
    seedFirestore({
      "users/u1/meals/m1": { date: "2026-07-06", totalCalories: 2100 },
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.review?.nutrition).toMatchObject({ target: 2100 });
  });

  it("keeps the formula target for a FREE user with the same cap state", async () => {
    /* The learned layer is Pro-gated; a lapsed subscription reverts the
       shown target to formula, and the review must follow the shown one. */
    mockIsPro = false;
    mockProfile = {
      ...mockProfile,
      adaptiveCapState: {
        lastApplied: 2100,
        lastAppliedAt: "2026-07-01T08:00:00.000Z",
      },
    };
    seedFirestore({
      "users/u1/meals/m1": { date: "2026-07-06", totalCalories: 2100 },
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.review?.nutrition).toMatchObject({ target: 2400 });
  });

  it("reviews a free account's race week against the carb load Food told it", async () => {
    // Race on the reviewed Sunday; only the two days before it are logged.
    // 2400 a day plus the 5 % carb load is 2520.
    mockProfile = {
      ...mockProfile,
      runMode: "race_prep",
      raceGoal: { distance: "half", targetDate: "2026-07-12" },
    };
    seedFirestore({
      "users/u1/meals/m1": { date: "2026-07-10", totalCalories: 2520 },
      "users/u1/meals/m2": { date: "2026-07-11", totalCalories: 2520 },
      // A coffee is not a food day, so its taper number is not averaged in.
      "users/u1/meals/m3": { date: "2026-07-07", totalCalories: 60 },
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.review?.nutrition).toMatchObject({
      avgCalories: 2520,
      target: 2520,
    });
  });

  it("treats the epoch seed anchor as never-applied", async () => {
    // applyWeeklyCap's first-engage seed — a Pro user mid-warmup still
    // sees (and must be reviewed against) the formula target.
    mockIsPro = true;
    mockProfile = {
      ...mockProfile,
      adaptiveCapState: {
        lastApplied: 2100,
        lastAppliedAt: "1970-01-01T00:00:00.000Z",
      },
    };
    seedFirestore({
      "users/u1/meals/m1": { date: "2026-07-06", totalCalories: 2100 },
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.review?.nutrition).toMatchObject({ target: 2400 });
  });

  it("ignores soft-deleted meals", async () => {
    seedFirestore({
      "users/u1/workouts/w1": lift("2026-07-06", 100, 5),
      "users/u1/meals/m1": { date: "2026-07-06", totalCalories: 2200 },
      "users/u1/meals/m2": {
        date: "2026-07-07",
        totalCalories: 9999,
        deletedAt: "2026-07-07T10:00:00Z",
      },
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.review?.nutrition).toMatchObject({
      daysLogged: 1,
      avgCalories: 2200,
    });
  });

  it("excludes ineligible runs from volume but still counts them", async () => {
    seedFirestore({
      "users/u1/workouts/w1": lift("2026-07-06", 100, 5),
      "users/u1/runs/good": savedRunDoc("2026-07-07", {
        distance: 5000,
        duration: 1500,
      }),
      "users/u1/runs/bad": savedRunDoc("2026-07-08", {
        distance: 40000,
        duration: 60,
        isInvalid: true,
      }),
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    // The 40km GPS-glitch run must not inflate weekly volume.
    expect(result.current.review?.training?.runs?.km).toBe(5);
  });

  it("counts PRs against a pre-week baseline, not the week itself", async () => {
    seedFirestore({
      // Baseline: three prior sessions establish 100kg×5.
      "users/u1/workouts/b1": lift("2026-06-10", 100, 5),
      "users/u1/workouts/b2": lift("2026-06-17", 100, 5),
      "users/u1/workouts/b3": lift("2026-06-24", 100, 5),
      // In-week: one clears the baseline, one does not.
      "users/u1/workouts/w1": lift("2026-07-06", 110, 5),
      "users/u1/workouts/w2": lift("2026-07-08", 95, 5),
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.review?.training?.prsHit).toBe(1);
  });

  it("renders the quiet variant for an established user with a blank week", async () => {
    seedFirestore({ "users/u1/workouts/old": lift("2026-05-01", 80, 5) });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.review?.kind).toBe("quiet");
  });

  it("stops loading with a null review when the fetch fails", async () => {
    // A thrown read must not strand the page on a spinner forever.
    seedFirestore({ "users/u1/workouts/w1": lift("2026-07-06", 100, 5) });
    failNextFirestore("getDocs", { path: "users/u1/workouts" });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.review).toBeNull();
    // Failed, not empty: the page says so rather than "Your first review".
    expect(result.current.failed).toBe(true);

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.failed).toBe(false);
    expect(result.current.review).not.toBeNull();
  });
});

describe("useReviewEligibility", () => {
  it("knows at once, when the app is opened again, that the week has a review", async () => {
    seedFirestore({
      "users/u1/workouts/a": { ...lift("2026-07-07", 80, 5) },
      "users/u1/workouts/b": { ...lift("2026-07-09", 80, 5) },
    });
    const first = renderHook(() => useReviewEligibility());
    await waitFor(() =>
      expect(first.result.current.eligibility).toBe("eligible")
    );
    first.unmount();
    // The app closed: what a session keeps is gone.
    sessionStorage.clear();
    const again = renderHook(() => useReviewEligibility());
    expect(again.result.current.eligibility).toBe("eligible");
    again.unmount();

    // Still asked behind that: the week's sessions may have been deleted.
    sessionStorage.clear();
    resetFirestore();
    const emptied = renderHook(() => useReviewEligibility());
    expect(emptied.result.current.eligibility).toBe("eligible");
    await waitFor(() =>
      expect(emptied.result.current.eligibility).toBe("none")
    );
    emptied.unmount();
    sessionStorage.clear();
    const after = renderHook(() => useReviewEligibility());
    expect(after.result.current.eligibility).toBe("unknown");
  });

  it("never hands the old week's answer to the new one", async () => {
    // Home, left open over Sunday night, settled its Monday on it.
    seedFirestore({ "users/u1/workouts/a": { ...lift("2026-07-14", 80, 5) } });
    const seen: string[] = [];
    const view = renderHook(() => {
      const now = useReviewEligibility();
      seen.push(`${now.weekKey} ${now.eligibility}`);
      return now;
    });
    await waitFor(() => expect(view.result.current.eligibility).toBe("none"));
    vi.setSystemTime(new Date(2026, 6, 20, 7, 0, 0));
    view.rerender();
    await waitFor(() =>
      expect(view.result.current.eligibility).toBe("eligible")
    );
    expect(seen).not.toContain("2026-07-13 none");
  });

  it("is eligible when the reviewed week has any activity", async () => {
    seedFirestore({
      "users/u1/runs/r1": savedRunDoc("2026-07-07", { distance: 5000 }),
    });
    const { result } = renderHook(() => useReviewEligibility());
    await waitFor(() => expect(result.current.eligibility).toBe("eligible"));
  });

  it("is eligible (quiet) when the week is blank but history exists", async () => {
    seedFirestore({ "users/u1/meals/m0": { date: "2026-05-02" } });
    const { result } = renderHook(() => useReviewEligibility());
    await waitFor(() => expect(result.current.eligibility).toBe("eligible"));
  });

  it("asks again when the app is left open past Sunday night", async () => {
    vi.setSystemTime(new Date(2026, 6, 19, 21, 0, 0)); // a first week's Sunday
    seedFirestore({ "users/u1/workouts/w1": lift("2026-07-15", 60, 5) });
    const { result, rerender } = renderHook(() => useReviewEligibility());
    await waitFor(() => expect(result.current.eligibility).toBe("none"));

    vi.setSystemTime(new Date(2026, 6, 20, 8, 0, 0));
    rerender();
    await waitFor(() => expect(result.current.eligibility).toBe("eligible"));
    expect(result.current.weekKey).toBe("2026-07-13");
  });

  it("is 'none' for a brand-new user with no history at all", async () => {
    const { result } = renderHook(() => useReviewEligibility());
    await waitFor(() => expect(result.current.eligibility).toBe("none"));
  });

  it("caches the verdict per (uid, week) so remounts don't re-probe", async () => {
    seedFirestore({
      "users/u1/runs/r1": savedRunDoc("2026-07-07", { distance: 5000 }),
    });
    const first = renderHook(() => useReviewEligibility());
    await waitFor(() =>
      expect(first.result.current.eligibility).toBe("eligible")
    );
    expect(sessionStorage.getItem(`tropos.review.elig:u1:${WEEK}`)).toBe(
      "eligible"
    );

    // Wipe the data: a remount that re-probed would now say "none".
    resetFirestore();
    const second = renderHook(() => useReviewEligibility());
    expect(second.result.current.eligibility).toBe("eligible");
  });

  it("fails closed to 'none' when the probe errors", async () => {
    // This row is a nicety; a permission blip must not surface an entry
    // point that then opens a broken page.
    failNextFirestore("getDocs", { times: 10 });
    const { result } = renderHook(() => useReviewEligibility());
    await waitFor(() => expect(result.current.eligibility).toBe("none"));
  });
});

describe("a weigh-in read that fails", () => {
  it("costs the review its weight line and nothing else", async () => {
    seedFirestore({
      "users/u1/workouts/w1": lift("2026-07-06", 100, 5),
    });
    failNextFirestore("getDocs", { path: "users/u1/bodyweightLogs" });
    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.failed).toBe(false);
    expect(result.current.review?.training?.lifts).toMatchObject({ done: 1 });
  });
});

describe("the load band is RESOLVED, not read raw", () => {
  /**
   * Weekly Review is the fourth surface to read this field, and it was
   * the last one still reading it raw. Home, the Analytics tab and the PI
   * chart all go through `resolveLoadBand`; this hook did
   * `typeof perfData.loadBand === "string" ? … : null` — beside a comment
   * that called the read canonical, because the DELOAD half next to it
   * had been moved to the resolver and the band had not.
   *
   * Both cases below are chosen so the verdict can ONLY come from the
   * resolver: the delta is deliberately inside the +-5 dead zone, so a
   * null or unmatched band falls through to "Steady week." All three
   * planned lifts are done, since a week that missed most of its plan says
   * so before it says its band (`planMissed`).
   */
  const ALL_LIFTS = {
    "users/u1/workouts/w1": lift("2026-07-06", 100, 5),
    "users/u1/workouts/w2": lift("2026-07-08", 100, 5),
    "users/u1/workouts/w3": lift("2026-07-10", 100, 5),
  };

  it("derives the band from PI when the doc never stored one", async () => {
    seedFirestore({
      ...ALL_LIFTS,
      // No loadBand field at all — a doc from before the band was stored.
      "users/u1/performance/2026-07-13": {
        weekKey: "2026-07-13",
        performanceIndex: 88,
      },
      "users/u1/performance/2026-07-06": {
        weekKey: "2026-07-06",
        performanceIndex: 86,
      },
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    // computeLoadBand(88) === "overreach" — the same pure function every
    // writer used to produce the stored value, so deriving reproduces it.
    expect(result.current.review!.headline!.verdict).toBe(
      "A big week. Keep an eye on recovery going into this one."
    );
  });

  it("tolerates a stored band whose case differs", async () => {
    seedFirestore({
      ...ALL_LIFTS,
      "users/u1/performance/2026-07-13": {
        weekKey: "2026-07-13",
        performanceIndex: 88,
        loadBand: "Overreach",
      },
      "users/u1/performance/2026-07-06": {
        weekKey: "2026-07-06",
        performanceIndex: 86,
      },
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    // The raw read passed "Overreach" straight through, where it matched
    // none of the lowercase comparisons and read as an unbanded week.
    expect(result.current.review!.headline!.verdict).toBe(
      "A big week. Keep an eye on recovery going into this one."
    );
  });

  /* The high band is the whole score, not the training, so the review says
     "You trained more than your usual week" only on the week's own figures
     against the usual week, which the document carries. PI 74 is what the
     server scores 90% of the usual week (trainedMoreThanUsual.test.ts). */
  it.each([
    ["under the usual week", 10800, 18, "A strong week."],
    [
      "over the usual week",
      13200,
      22,
      "A strong week. You trained more than your usual week.",
    ],
  ])(
    "a high week %s says what the figures show",
    async (_name, liftTonnage, runKm, verdict) => {
      seedFirestore({
        "users/u1/workouts/w1": lift("2026-07-06", 100, 5),
        "users/u1/performance/2026-07-13": {
          weekKey: "2026-07-13",
          performanceIndex: 74,
          loadBand: "high",
          aggregates: { liftTonnage, runKm },
          baseline: { liftTonnage: 12000, runKm: 20, weeksUsed: 4 },
        },
        "users/u1/performance/2026-07-06": {
          weekKey: "2026-07-06",
          performanceIndex: 73,
        },
      });

      const { result } = renderHook(() => useWeeklyReview());
      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.review!.headline!.verdict).toBe(verdict);
    }
  );

  /* The same flagged week, one lift of three done and then all three: only
     the one that missed its plan is spared "ease off" (audit, 23 December
     2026). The two runs the schedule plans were missed in both. */
  it.each([
    [
      "one of its three lifts",
      ["2026-07-06"],
      "You trained more than your usual week. The plan picks up from here.",
    ],
    [
      "all three",
      ["2026-07-06", "2026-07-08", "2026-07-10"],
      "You trained more than your usual week, so this is a good week to ease off.",
    ],
  ])("a flagged week that did %s", async (_name, days, verdict) => {
    seedFirestore({
      ...Object.fromEntries(
        days.map((day, i) => [`users/u1/workouts/w${i}`, lift(day, 100, 5)])
      ),
      "users/u1/performance/2026-07-13": {
        weekKey: "2026-07-13",
        performanceIndex: 88,
        loadBand: "overreach",
        deloadRecommended: true,
        aggregates: { liftTonnage: 15000, runKm: 0 },
        baseline: { liftTonnage: 12000, runKm: 0, weeksUsed: 4 },
      },
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.review!.headline!.verdict).toBe(verdict);
  });

  it("a band-less week with a flat delta really does fall through", async () => {
    /* The control: proves the two assertions above are discriminating,
       not just restating the default. PI 60 derives to "moderate", which
       verdictFor has no copy for, so the delta path is correct here. */
    seedFirestore({
      "users/u1/workouts/w1": lift("2026-07-06", 100, 5),
      "users/u1/performance/2026-07-13": {
        weekKey: "2026-07-13",
        performanceIndex: 60,
      },
      "users/u1/performance/2026-07-06": {
        weekKey: "2026-07-06",
        performanceIndex: 58,
      },
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.review!.headline!.verdict).toBe("Steady week.");
  });
});

describe("performance docs are keyed by COMPUTE date, and read by range", () => {
  /**
   * The server names each performance doc after the UTC date it was
   * computed on (PI1a: `weekKey` = compute date), and computes daily for
   * active users. The hook used to `getDoc` the id equal to the reviewed
   * week's Monday — the compute from the week's FIRST morning, i.e. last
   * week's number, and on a user without a compute on that exact day, no
   * doc at all. The reviewed week's number is the latest compute that
   * landed after the week ended (Tuesday 7th … up to and including the
   * following Monday's own compute); the previous week's is the latest at
   * or before the reviewed Monday.
   */
  const perf = (weekKey: string, performanceIndex: number) => ({
    weekKey,
    performanceIndex,
  });

  it("takes the latest compute in (reviewed Monday, next Monday], not the doc named after the week", async () => {
    seedFirestore({
      "users/u1/workouts/w1": lift("2026-07-06", 100, 5),
      "users/u1/performance/2026-07-05": perf("2026-07-05", 50),
      "users/u1/performance/2026-07-06": perf("2026-07-06", 60), // reviewed Monday itself → previous week
      "users/u1/performance/2026-07-09": perf("2026-07-09", 64), // mid-week daily refresh
      "users/u1/performance/2026-07-13": perf("2026-07-13", 68), // the Monday after → this week
      "users/u1/performance/2026-07-15": perf("2026-07-15", 75), // already next week's story
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    // 68 against 60 (a change of 8) picks "Momentum’s building."; the
    // mid-week 64 (4) would read "Steady week." and the later 75 is high.
    expect(result.current.review!.headline!.verdict).toBe(
      verdictFor({ delta: 8, loadBand: "moderate", deloadRecommended: false })
    );
  });

  it("with no compute after the week ended, claims no PI rather than last week's", async () => {
    seedFirestore({
      "users/u1/workouts/w1": lift("2026-07-06", 100, 5),
      "users/u1/performance/2026-07-06": perf("2026-07-06", 60),
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.review!.headline).toBeNull();
  });

  it("a partial-week compute still counts when nothing later exists", async () => {
    seedFirestore({
      "users/u1/workouts/w1": lift("2026-07-06", 100, 5),
      "users/u1/performance/2026-07-06": perf("2026-07-06", 60),
      "users/u1/performance/2026-07-09": perf("2026-07-09", 66),
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.review!.headline!.verdict).toBe(
      verdictFor({ delta: 6, loadBand: "moderate", deloadRecommended: false })
    );
  });
});

/* The recap's picture and "2 more than the week before" (owner, 29
   November 2026): the reviewed week day by day, and the week before
   counted by the same rules, Monday to Sunday in local time. */
describe("useWeeklyReview — the week's sessions and the week before", () => {
  it("hands on the reviewed week's sessions and how many more it had", async () => {
    seedFirestore({
      // The week before: Monday 29 June to Sunday 5 July.
      "users/u1/workouts/b1": {
        ...lift("2026-06-29", 100, 5),
        durationMinutes: 50,
      },
      "users/u1/runs/b2": savedRunDoc("2026-07-05"),
      // Saved anyway: it counts nowhere, so not in the week before either.
      "users/u1/runs/b3": savedRunDoc("2026-07-02", { savedAnyway: true }),
      // The reviewed week.
      "users/u1/workouts/w1": {
        ...lift("2026-07-06", 100, 5),
        durationMinutes: 60,
      },
      "users/u1/workouts/w2": {
        ...lift("2026-07-08", 105, 5),
        durationMinutes: 30,
      },
      "users/u1/runs/r1": savedRunDoc("2026-07-08", { duration: 1800 }),
      "users/u1/runs/r2": savedRunDoc("2026-07-12", {
        distance: 12000,
        duration: 3600,
      }),
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    const training = result.current.review!.training!;
    // Two lifts and two runs, with no plan to be a part of.
    expect(training.lifts?.done).toBe(2);
    expect(training.runs?.count).toBe(2);
    expect(training.ofPlanned).toBeNull();
    // The sessions themselves, for the page's tiles, and the week's name.
    expect(result.current.week?.workouts.map((w) => w.id).sort()).toEqual([
      "w1",
      "w2",
    ]);
    expect(result.current.week?.runs.map((r) => r.id).sort()).toEqual([
      "r1",
      "r2",
    ]);
    expect(result.current.week?.name.title).toBeTruthy();
    // Four sessions against the week before's two.
    expect(training.moreThanWeekBefore).toBe(2);
  });

  it("surfaces a new fastest 5K and longest run in WeeklyReview for runners", async () => {
    seedFirestore({
      // 3 prior baseline runs so both fastestEffort and longestRun can fire
      "users/u1/runs/b1": savedRunDoc("2026-06-15", {
        distance: 5200,
        duration: 1560,
        bestEfforts: [{ distance: 5000, time: 1500 }],
      }),
      "users/u1/runs/b2": savedRunDoc("2026-06-22", {
        distance: 7000,
        duration: 2240,
      }),
      "users/u1/runs/b3": savedRunDoc("2026-06-29", {
        distance: 8000,
        duration: 2560,
      }),
      // Reviewed week: faster 5K (1350s = 10% faster) + longer 10 km run (+25%)
      "users/u1/runs/w1": savedRunDoc("2026-07-08", {
        distance: 5200,
        duration: 1410,
        bestEfforts: [{ distance: 5000, time: 1350 }],
      }),
      "users/u1/runs/w2": savedRunDoc("2026-07-11", {
        distance: 10000,
        duration: 3200,
      }),
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    const training = result.current.review!.training!;
    expect(training.prsHit).toBe(2);
    expect(training.best).toEqual({
      kind: "run",
      metric: "longestRun",
      meters: 10000,
      date: "2026-07-11",
      previous: { meters: 8000, date: "2026-06-29" },
    });
  });

  it("highlights a fastest 5K effort when it is the week's biggest PB", async () => {
    seedFirestore({
      "users/u1/runs/b1": savedRunDoc("2026-06-20", {
        distance: 6000,
        duration: 1860,
        bestEfforts: [{ distance: 5000, time: 1500 }],
      }),
      "users/u1/runs/w1": savedRunDoc("2026-07-09", {
        distance: 5500,
        duration: 1540,
        bestEfforts: [{ distance: 5000, time: 1380 }],
      }),
    });

    const { result } = renderHook(() => useWeeklyReview());
    await waitFor(() => expect(result.current.loading).toBe(false));

    const training = result.current.review!.training!;
    expect(training.prsHit).toBe(1);
    expect(training.best).toEqual({
      kind: "run",
      metric: "fastestEffort",
      meters: 5000,
      seconds: 1380,
      date: "2026-07-09",
      previous: { meters: 5000, seconds: 1500, date: "2026-06-20" },
    });
  });
});
