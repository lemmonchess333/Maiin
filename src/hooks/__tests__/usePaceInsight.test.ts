// @vitest-environment jsdom
/**
 * usePaceInsightFromRuns — Pro-gated controller with UID-scoped dismissal and
 * an honest 3-state accept. Pins the correctness fixes: dismissals can't leak
 * across accounts, and a failed persistence is a real "failure" (not a silent
 * success), while an account switch mid-write is "stale" (no A feedback under
 * B).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { PaceInsight } from "@/lib/runPaces";
import type { PaceInsightRun } from "../usePaceInsight";

// Hoisted mutable state (vi.mock factories are hoisted above module init).
const H = vi.hoisted(() => ({
  authState: {
    user: { uid: "A" } as { uid: string } | null,
    profile: { uid: "A", runFitness: { vdot: 42 } } as {
      uid: string;
      runFitness: unknown;
    } | null,
    updateProfile: undefined as unknown,
  },
  isPro: true,
  fbAuth: { currentUser: { uid: "A" } as { uid: string } | null },
  engineInsight: null as PaceInsight | null,
  /** The runs the engine was handed last. */
  engineRuns: [] as { id?: string }[],
}));
const authState = H.authState;
const fbAuth = H.fbAuth;

vi.mock("@/lib/auth", () => ({
  useAuth: () => H.authState,
  useUid: () => H.authState.user?.uid ?? null,
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: H.isPro }),
}));
vi.mock("@/lib/firebase", () => ({ auth: H.fbAuth }));
// Partial: the efforts read a break from the runs' days, by the real
// volume rule (Eng3 call 5).
vi.mock("@/lib/runStatsEligibility", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/runStatsEligibility")>()),
  isPaceEligible: () => true,
}));
vi.mock("@/lib/runPaces", () => ({
  resolvePaceInsight: (_fitness: unknown, runs: { id?: string }[]) => {
    H.engineRuns = runs;
    return runs.length ? H.engineInsight : null;
  },
  resolveFirstPaces: (fitness: unknown, runs: { id?: string }[]) =>
    runs.length
      ? {
          ...H.engineInsight!,
          currentVdot: (fitness as { vdot?: number } | null)?.vdot ?? 0,
          direction: "first",
        }
      : null,
  vdotFromRace: () => 45,
}));

import { usePaceInsightFromRuns } from "../usePaceInsight";

const INSIGHT: PaceInsight = {
  currentVdot: 42,
  suggestedVdot: 45,
  suggested: { benchmark: { distanceM: 5000, timeS: 1200 }, vdot: 45 },
  direction: "faster",
};
/** A 5K race: an effort a suggestion may come from (Pgm8 R1). */
const run = (): PaceInsightRun => ({
  id: "r1",
  distance: 5000,
  duration: 1200,
  avgPace: 240,
  completedAt: new Date(),
  activityType: "race",
});

beforeEach(() => {
  authState.user = { uid: "A" };
  authState.profile = { uid: "A", runFitness: { vdot: 42 } };
  authState.updateProfile = vi.fn().mockResolvedValue({ ok: true });
  H.isPro = true;
  fbAuth.currentUser = { uid: "A" };
  H.engineInsight = INSIGHT;
  try {
    window.localStorage.clear();
  } catch {
    /* noop */
  }
});
afterEach(() => vi.clearAllMocks());

describe("usePaceInsightFromRuns — gating", () => {
  it("free users get no suggestion from the continuous form", () => {
    H.isPro = false;
    const { result } = renderHook(() => usePaceInsightFromRuns([run()]));
    expect(result.current.insight).toBeNull();
  });

  it("the run summary works it out for every account (Run24 (4))", () => {
    H.isPro = false;
    const { result } = renderHook(() =>
      usePaceInsightFromRuns([run()], { everyAccount: true })
    );
    expect(result.current.insight).toEqual(INSIGHT);
  });

  it("offers a runner with no confirmed paces their first on the run summary (Run24 (4))", () => {
    H.isPro = false;
    authState.profile = { uid: "A", runFitness: null };
    const none = renderHook(() =>
      usePaceInsightFromRuns([run()], { everyAccount: true })
    );
    expect(none.result.current.insight?.direction).toBe("first");
    // Eng1 call 11: first paces, after the plan's own time trial or another
    // effort, are every account's to take; faster ones after them are Pro's.
    expect(none.result.current.locked).toBe(false);
    authState.profile = {
      uid: "A",
      runFitness: { vdot: 45, pendingConfirmation: true },
    };
    const pending = renderHook(() =>
      usePaceInsightFromRuns([run()], { everyAccount: true })
    );
    expect(pending.result.current.insight?.direction).toBe("first");
    // Settings' continuous form keeps its own rule.
    authState.profile = { uid: "A", runFitness: null };
    H.isPro = true;
    const settings = renderHook(() => usePaceInsightFromRuns([run()]));
    expect(settings.result.current.insight).toBeNull();
  });

  it("faster paces on a free account are shown locked and cannot be taken", async () => {
    H.isPro = false;
    const { result } = renderHook(() =>
      usePaceInsightFromRuns([run()], { everyAccount: true })
    );
    expect(result.current.locked).toBe(true);
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.accept();
    });
    expect(outcome).toBe("failure");
    expect(authState.updateProfile).not.toHaveBeenCalled();
  });

  it("reads only the efforts since three weeks off (F3)", () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
    const runs = [
      { ...run(), id: "before", completedAt: daysAgo(60) },
      { ...run(), id: "back", completedAt: daysAgo(35), activityType: "easy" },
      { ...run(), id: "since", completedAt: daysAgo(15) },
    ];
    renderHook(() => usePaceInsightFromRuns(runs));
    expect(H.engineRuns.map((effort) => effort.id)).toEqual(["since"]);
    // Two weeks off is no such break.
    renderHook(() =>
      usePaceInsightFromRuns([
        ...runs,
        { ...run(), id: "mid", completedAt: daysAgo(46), activityType: "easy" },
      ])
    );
    expect(H.engineRuns.map((effort) => effort.id)).toEqual([
      "before",
      "since",
    ]);
  });

  it("slower paces stay one tap for a free account", async () => {
    H.isPro = false;
    H.engineInsight = { ...INSIGHT, suggestedVdot: 40, direction: "slower" };
    const { result } = renderHook(() =>
      usePaceInsightFromRuns([run()], { everyAccount: true })
    );
    expect(result.current.locked).toBe(false);
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.accept();
    });
    expect(outcome).toBe("success");
    expect(authState.updateProfile).toHaveBeenCalled();
    // Slower paces are free, so they are not kept as Pro's (App1 Q56).
    expect(authState.updateProfile).not.toHaveBeenCalledWith(
      expect.objectContaining({ proChanges: expect.anything() })
    );
  });

  it("a Pro account takes faster paces with no lock", () => {
    const { result } = renderHook(() =>
      usePaceInsightFromRuns([run()], { everyAccount: true })
    );
    expect(result.current.locked).toBe(false);
  });

  it("loading or missing fitness returns null", () => {
    const a = renderHook(() =>
      usePaceInsightFromRuns([run()], { loading: true })
    );
    expect(a.result.current.insight).toBeNull();
    authState.profile = { uid: "A", runFitness: null };
    const b = renderHook(() => usePaceInsightFromRuns([run()]));
    expect(b.result.current.insight).toBeNull();
  });

  it("a profile whose uid != the auth user cannot suggest", () => {
    authState.profile = { uid: "B", runFitness: { vdot: 42 } };
    const { result } = renderHook(() => usePaceInsightFromRuns([run()]));
    expect(result.current.insight).toBeNull();
  });

  it("surfaces the engine's insight for a Pro user", () => {
    const { result } = renderHook(() => usePaceInsightFromRuns([run()]));
    expect(result.current.insight).toEqual(INSIGHT);
  });
});

/* Run20 (5): a run-walk's time includes its walks, so its pace is no one's
   running. Three of them suggested a benchmark from a new runner's walking
   pace (review of #2655). A run-walk session is saved as the easy run it
   is, so since Pgm8 R1 it is no effort. */
describe("usePaceInsightFromRuns — a run-walk", () => {
  const walked = (id: string): PaceInsightRun => ({
    ...run(),
    id,
    duration: 1740,
    activityType: "easy",
  });

  it("sets no benchmark, and the runs around it do", () => {
    renderHook(() =>
      usePaceInsightFromRuns([walked("rw1"), run(), walked("rw2")])
    );
    expect(H.engineRuns.map((r) => r.id)).toEqual(["r1"]);
  });

  it("alone suggests nothing", () => {
    const { result } = renderHook(() =>
      usePaceInsightFromRuns([walked("rw1"), walked("rw2"), walked("rw3")])
    );
    expect(result.current.insight).toBeNull();
  });
});

/* Pgm8 R1: a suggested benchmark comes from efforts only, as the derived
   one does. Read as races, a base phase's easy runs told a fit runner their
   paces were too quick every week (running-engine-audit §3). */
describe("usePaceInsightFromRuns — efforts only (Pgm8 R1)", () => {
  it("hands the engine a race and a tempo's work, never an easy or long run", () => {
    renderHook(() =>
      usePaceInsightFromRuns([
        { ...run(), id: "easy", activityType: "easy", duration: 1650 },
        {
          ...run(),
          id: "long",
          activityType: "long",
          distance: 15000,
          duration: 5400,
        },
        { ...run(), id: "race" },
        {
          ...run(),
          id: "tempo",
          activityType: "tempo",
          distance: 5500,
          duration: 1800,
          workPortion: { seconds: 1200, meters: 4000 },
        },
        {
          ...run(),
          id: "tempo-unrecorded",
          activityType: "tempo",
          distance: 5500,
          duration: 1800,
        },
      ])
    );
    expect(H.engineRuns.map((r) => r.id)).toEqual(["race", "tempo"]);
    // The tempo by its work, not the whole run.
    expect(H.engineRuns[1]).toMatchObject({
      kind: "tempo",
      distanceM: 4000,
      timeS: 1200,
    });
  });
});

describe("usePaceInsightFromRuns — dismissal is UID-scoped", () => {
  it("dismiss suppresses the rounded VDOT for the current uid only", () => {
    const { result, rerender } = renderHook(() =>
      usePaceInsightFromRuns([run()])
    );
    expect(result.current.insight).toEqual(INSIGHT);
    act(() => result.current.dismiss());
    rerender();
    expect(result.current.insight).toBeNull();
    // A's dismissal is stored under A's key.
    expect(window.localStorage.getItem("tropos.dismiss.paceInsight:A")).toBe(
      "45"
    );

    // Switch to B — B has no stored dismissal, so the suggestion re-surfaces.
    authState.user = { uid: "B" };
    authState.profile = { uid: "B", runFitness: { vdot: 42 } };
    fbAuth.currentUser = { uid: "B" };
    const b = renderHook(() => usePaceInsightFromRuns([run()]));
    expect(b.result.current.insight).toEqual(INSIGHT);
  });

  /* The case above switches accounts on a FRESH mount, so nothing A did in
     memory could reach B. These switch on the SAME mount — a surface that
     stays up across a sign-in — where a dismissal held in state, or a
     stored one read once, would otherwise carry over. */
  const switchToB = () => {
    authState.user = { uid: "B" };
    authState.profile = { uid: "B", runFitness: { vdot: 42 } };
    fbAuth.currentUser = { uid: "B" };
  };

  it("a dismissal made on this mount does not follow an account switch", () => {
    const { result, rerender } = renderHook(() =>
      usePaceInsightFromRuns([run()])
    );
    expect(result.current.insight).toEqual(INSIGHT);
    act(() => result.current.dismiss());
    expect(result.current.insight).toBeNull();

    switchToB();
    rerender();
    expect(result.current.insight).toEqual(INSIGHT);
  });

  it("the stored dismissal is read for the account now signed in", () => {
    window.localStorage.setItem("tropos.dismiss.paceInsight:A", "45");
    const { result, rerender } = renderHook(() =>
      usePaceInsightFromRuns([run()])
    );
    // A dismissed this suggestion on an earlier visit.
    expect(result.current.insight).toBeNull();

    // B never did: A's stored dismissal must not answer for B.
    switchToB();
    rerender();
    expect(result.current.insight).toEqual(INSIGHT);
  });
});

describe("usePaceInsightFromRuns — accept is honest", () => {
  it("success writes source:'derived' and returns 'success'", async () => {
    const { result } = renderHook(() => usePaceInsightFromRuns([run()]));
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.accept();
    });
    expect(outcome).toBe("success");
    expect(authState.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        runFitness: expect.objectContaining({ source: "derived" }),
      }),
      { throwOnError: true }
    );
    // Faster paces are Pro's, kept for what Pro did (App1 Q56) in a write
    // of their own.
    expect(authState.updateProfile).toHaveBeenCalledWith({
      proChanges: [
        expect.objectContaining({ kind: "paces", from: 42, to: 45 }),
      ],
    });
  });

  it("a failed persistence returns 'failure' (retryable)", async () => {
    authState.updateProfile = vi.fn().mockRejectedValue(new Error("nope"));
    const { result } = renderHook(() => usePaceInsightFromRuns([run()]));
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.accept();
    });
    expect(outcome).toBe("failure");
  });

  it("an account switch during persistence returns 'stale'", async () => {
    authState.updateProfile = vi.fn().mockImplementation(async () => {
      // Simulate B becoming current mid-write.
      fbAuth.currentUser = { uid: "B" };
      return { ok: true };
    });
    const { result } = renderHook(() => usePaceInsightFromRuns([run()]));
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.accept();
    });
    expect(outcome).toBe("stale");
  });
});
