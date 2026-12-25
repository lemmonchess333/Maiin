// @vitest-environment jsdom — renders the hook; the rest of this directory runs in the node environment.
/**
 * Run15's wiring: does the layoff a runner actually has reach the plan they
 * are actually given?
 *
 * The pure classifier and the generator branch are pinned in
 * `layoffDetection.test.ts` and `detrainedRacePlan.test.ts`. Both can be
 * perfectly correct while the hook never calls one or never passes the other's
 * answer along — which is the failure ADR-0008 exists for: the tested copy is
 * not the running copy. So these tests drive the REAL hook and assert on the
 * runDays it persists.
 *
 * They also pin the account-switch property. `recentLayoff` is read-then-held,
 * and a held value is exactly the shape that leaks across a sign-out: the
 * effect refires on the new uid, but until the new read lands the old class is
 * still readable, and a regeneration in that window builds user B's week from
 * user A's fitness. `pumpHolding` keeps that one read in flight while letting
 * every other read through, so the window is somewhere the test can stand
 * rather than something it has to catch by timing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";

import { generateSchedule } from "@/lib/scheduleUtils";
import {
  localDateString,
  localWeekKey,
  addLocalDays,
  parseLocalDate,
} from "@/lib/dateHelpers";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  functions: {},
  auth: {
    get currentUser() {
      return userRefs[currentUid];
    },
  },
}));

import {
  seedFirestore,
  resetFirestore,
  readDoc,
  writeLog,
  readLog,
  deferReads,
  resumeReads,
  releaseRead,
  releaseAllReads,
  pendingReads,
} from "@/test/firestoreHarness";
import { savedRunDoc } from "@/test/sessionFixtures";

/* ── auth, with a SWITCHABLE uid ───────────────────────────────────── */

let currentUid = "userA";
let mockProfile: Record<string, unknown> | null = null;
// Stable per-uid identity: a fresh object literal each call churns the hook's
// effect deps into an infinite re-render.
const userRefs: Record<string, { uid: string }> = {
  userA: { uid: "userA" },
  userB: { uid: "userB" },
};

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: userRefs[currentUid],
    profile: mockProfile,
    updateProfile: vi.fn(async () => ({ ok: true })),
    refreshProfile: vi.fn(async () => undefined),
  }),
  useUid: () => currentUid,
}));

vi.mock("../programCommandClient", () => ({
  sendProgramCommand: vi.fn(async () => undefined),
}));
vi.mock("@/lib/socialApi", () => ({ postActivity: vi.fn() }));
vi.mock("@/lib/shareComposer", () => ({
  compose: vi.fn(),
  enqueueShare: vi.fn(),
  showQueuedToast: vi.fn(),
}));
vi.mock("@/lib/workoutBurn", () => ({ estimateLiftBurn: vi.fn(() => 0) }));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

import { toast } from "sonner";

import type { ProgramState } from "../programTypes";
import { useProgram } from "../useProgram";

/* ── fixtures ──────────────────────────────────────────────────────── */

// A full local week: Run19 correctly drops past days on a midweek rollover,
// including this fixture's Tuesday quality session. These tests compare a
// trained runner's whole week with a returner's, not the days left when CI
// happens to run. Keep the clock, race and run history on the same Monday.
// Midweek catch-up remains covered explicitly in weekRollover.test.ts.
const TODAY = "2026-10-19";
/** "YYYY-MM-DD" + n days, back to "YYYY-MM-DD". */
const shift = (key: string, n: number) =>
  localDateString(addLocalDays(parseLocalDate(key), n));
/**
 * Six weeks out, against a block CARRIED as 16 weeks (see `ageIntoMidBlock`).
 * The pair is what puts the rollover in the BUILD phase — the only phase where
 * trained and returning weeks differ. Six weeks out with a fresh 6-week block
 * would be below the marathon floor; the carry is what keeps it a real plan.
 */
const RACE_DATE = shift(TODAY, 6 * 7);
/** The block length carried across the rollover. */
const CARRIED_BLOCK_WEEKS = 16;

function raceProfile() {
  return {
    uid: currentUid,
    weekSchedule: generateSchedule(2, 4),
    weekScheduleVersion: 1,
    weeklyWorkoutsTarget: 2,
    weeklyRunDaysTarget: 4,
    runMode: "race_prep" as const,
    raceGoal: { distance: "marathon" as const, targetDate: RACE_DATE },
    primaryGoal: "hypertrophy",
    program: { goal: "recomp" },
  };
}

/** Waits until the hook has written `uid`'s first plan. Its week can hold
 *  no runs: a plan made after the week's run days plans none before the
 *  day it is made (Run19). */
async function firstPlanWritten(uid: string): Promise<void> {
  await waitFor(() =>
    expect(
      (
        readDoc(`users/${uid}/programState/current`) as
          { runPlan?: unknown } | undefined
      )?.runPlan
    ).toBeDefined()
  );
}

/** Seed `uid`'s runs: a trained history ending `daysAgo` days back, with
 *  one 24 km long run, as a runner mid-block has run (Eng1 call 13: a long
 *  run comes a rung past the month's longest run). */
function seedRunHistory(uid: string, daysAgo: number, count = 10): void {
  const tree: Record<string, Record<string, unknown>> = {};
  for (let i = 0; i < count; i++) {
    const date = shift(TODAY, -(daysAgo + i * 3));
    tree[`users/${uid}/runs/r${i}`] = savedRunDoc(
      date,
      i === 1
        ? { distance: 24000, duration: 8400 }
        : { distance: 9000, duration: 3000 }
    );
  }
  seedFirestore(tree);
}

/** The run days most recently persisted to `uid`'s program doc. */
function persistedRunDays(uid: string) {
  const path = `users/${uid}/programState/current`;
  const writes = writeLog().filter(
    (w) => w.path === path && w.op.startsWith("set")
  );
  for (let i = writes.length - 1; i >= 0; i--) {
    const days = (writes[i].data as { runDays?: unknown[] })?.runDays;
    if (Array.isArray(days) && days.length) {
      return days as { templateId: string; type: string; date?: string }[];
    }
  }
  return [];
}

const HARD = new Set(["tempo", "intervals"]);
const hardCount = (days: { type: string }[]) =>
  days.filter((d) => HARD.has(d.type)).length;
const longestKm = (days: { templateId: string }[]) =>
  Math.max(
    0,
    ...days.map((d) => {
      const m = /^long_(\d+)k$/.exec(d.templateId);
      return m ? Number(m[1]) : 0;
    })
  );

beforeEach(() => {
  const monday = parseLocalDate(TODAY);
  monday.setHours(12);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(monday);
  resetFirestore();
  resumeReads();
  currentUid = "userA";
  mockProfile = raceProfile();
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Age the stored plan by a week so the hook's auto-rollover regenerates it
 * from a MID-BLOCK position.
 *
 * This detour is the point, not scaffolding. `getPhaseForWeek(0, …)` is
 * structurally always `"base"`, so a freshly created plan's `weeks[0]` is an
 * all-easy week with a base long run for EVERY runner — the layoff cannot
 * change a week that is already the softest one the generator emits. The
 * policy only becomes observable once a block length is carried, which is
 * what the weekly rollover does. So the returning runner this feature is for
 * is, by construction, someone whose plan already exists.
 *
 * Aging the `weekKey` is the same signal the real rollover keys on: "the
 * runDays were generated for a week that is now in the past".
 */
async function ageIntoMidBlock(uid: string, weekIndex: number): Promise<void> {
  const path = `users/${uid}/programState/current`;
  const doc = readDoc(path) as Record<string, unknown>;
  const staleKey = shift(String(localWeekKey()), -7);
  // A first plan made after its week's run days holds none that week
  // (Run19). The rollover moves on from the stored week's key, so the
  // stale week is given a day to carry it.
  const days = (doc.runDays as { weekKey: string }[] | undefined) ?? [];
  seedFirestore({
    [path]: {
      ...doc,
      runDays: (days.length
        ? days
        : [
            {
              id: `runday_${staleKey}_1_easy_30`,
              dayIndex: 1,
              templateId: "easy_30",
              type: "easy",
              completed: false,
              status: "planned",
              date: staleKey,
              weekKey: staleKey,
            },
          ]
      ).map((d) => ({
        ...d,
        weekKey: staleKey,
      })),
      runPlan: {
        ...(doc.runPlan as object),
        currentWeek: weekIndex,
        totalWeeks: CARRIED_BLOCK_WEEKS,
      },
    },
  });
  // The load effect keys on `profile` identity; a fresh object re-runs it.
  mockProfile = raceProfile();
}

/* ── tests ─────────────────────────────────────────────────────────── */

describe("the layoff reaches the plan the runner is given", () => {
  /**
   * Roll a plan into mid-block and return the week the hook persisted.
   * Identical either side of the layoff — only the run history differs.
   */
  async function weekAfterRollover(daysAway: number) {
    seedRunHistory("userA", daysAway);
    const { rerender } = renderHook(() => useProgram());
    await firstPlanWritten("userA");
    await ageIntoMidBlock("userA", 9);
    rerender();
    await waitFor(() =>
      expect(
        (
          readDoc(`users/userA/programState/current`) as {
            runPlan?: { currentWeek?: number };
          }
        )?.runPlan?.currentWeek
      ).toBeGreaterThan(9)
    );
    return persistedRunDays("userA");
  }

  it("a training runner rolls into a real build week", async () => {
    // The anchor. Mid-block a trained runner gets quality and a long run past
    // the base — if this ever stops being true the test below is vacuous.
    const week = await weekAfterRollover(1);
    expect(hardCount(week)).toBeGreaterThan(0);
    expect(longestKm(week)).toBeGreaterThan(16);
  });

  it("builds this week's runs again when a break passes three weeks inside it (A1)", async () => {
    // Monday: 18 days since the last run, and the week rolls over whole.
    const week = await weekAfterRollover(18);
    expect(longestKm(week)).toBeGreaterThan(12);
    // Friday, still away: 22 days. The app opens on the week it has.
    const friday = parseLocalDate(shift(TODAY, 4));
    friday.setHours(12);
    vi.setSystemTime(friday);
    renderHook(() => useProgram());
    await waitFor(() =>
      expect(
        (
          readDoc("users/userA/programState/current") as {
            runPlan?: { comingBack?: { back: string } };
          }
        ).runPlan?.comingBack?.back
      ).toBe(shift(TODAY, 4))
    );
    // Saturday's 24 km is the one run left, so it is the first run back:
    // an easy one, and the long run comes back next week (A2).
    const saturday = (days: ReturnType<typeof persistedRunDays>) =>
      days.find((day) => day.date === shift(TODAY, 5))?.type;
    expect(saturday(week)).toBe("long");
    const rebuilt = persistedRunDays("userA");
    expect(saturday(rebuilt)).toBe("easy");
    expect(longestKm(rebuilt)).toBe(0);
  });

  it("retains saved time limits when a real hook rolls into a build week", async () => {
    const limits = { sessionMinutes: 30, longRunMinutes: 45 };
    mockProfile = { ...raceProfile(), runTimeLimits: limits };
    seedRunHistory("userA", 1);
    const { rerender } = renderHook(() => useProgram());
    await firstPlanWritten("userA");
    await ageIntoMidBlock("userA", 9);
    mockProfile = { ...raceProfile(), runTimeLimits: limits };
    rerender();
    await waitFor(() =>
      expect(
        (
          readDoc("users/userA/programState/current") as {
            runPlan?: { currentWeek?: number };
          }
        ).runPlan?.currentWeek
      ).toBeGreaterThan(9)
    );
    const week = persistedRunDays("userA");
    const { RUN_TEMPLATES } = await import("@/lib/workoutTemplates");
    expect(longestKm(week)).toBeLessThanOrEqual(8);
    for (const day of week) {
      const template = RUN_TEMPLATES.find(
        (candidate) => candidate.id === day.templateId
      )!;
      expect(template.estimatedDuration).toBeLessThanOrEqual(
        template.type === "long" ? 45 : 30
      );
    }
    expect(week.some((day) => "timeLimit" in day)).toBe(true);
  });

  it("uses the saved starting point during a real hook rollover", async () => {
    // Given today, so the week rolled into is still the starting point's:
    // a start the running has climbed past shapes nothing.
    const runningBaseline = {
      version: 1 as const,
      // Easy for as long as the start holds the week; someone building has
      // one faster session by this week (B2).
      experience: "returning" as const,
      weeklyMinutes: 90,
      longestRunMinutes: 30,
      confirmedAt: localDateString(),
      source: "self_reported" as const,
    };
    mockProfile = { ...raceProfile(), runningBaseline };
    seedRunHistory("userA", 1);
    const { rerender } = renderHook(() => useProgram());
    await firstPlanWritten("userA");
    await ageIntoMidBlock("userA", 9);
    mockProfile = { ...raceProfile(), runningBaseline };
    rerender();
    await waitFor(() =>
      expect(
        (
          readDoc("users/userA/programState/current") as {
            runPlan?: { currentWeek?: number };
          }
        ).runPlan?.currentWeek
      ).toBeGreaterThan(9)
    );
    const week = persistedRunDays("userA");
    expect(week.every((day) => day.type === "easy")).toBe(true);
    expect(week.some((day) => "trainingBasis" in day)).toBe(true);
  });

  it("a returning runner rolls into a re-entry week instead", async () => {
    // Same rollover, same block position, same schedule — only the run
    // history differs. This is the whole feature, end to end through the hook.
    const week = await weekAfterRollover(70);
    expect(hardCount(week)).toBe(0);
    expect(longestKm(week)).toBeLessThanOrEqual(14);
  });
});

describe("the read is scoped", () => {
  it("a freeform runner never pays for it", async () => {
    // Per-read pricing, and a freeform runner has no plan for a layoff to
    // reshape. Asserting on the read LOG rather than on the output: a hook
    // that reads and discards is a different bug from one that skips.
    mockProfile = { ...raceProfile(), runMode: "freeform", raceGoal: null };
    seedRunHistory("userA", 70);
    renderHook(() => useProgram());
    await waitFor(() => expect(readLog().length).toBeGreaterThan(0));
    expect(readLog().filter((r) => r.path === "users/userA/runs")).toEqual([]);
  });

  it("a race-prep runner does", async () => {
    seedRunHistory("userA", 70);
    renderHook(() => useProgram());
    await waitFor(() =>
      expect(
        readLog().filter((r) => r.path === "users/userA/runs").length
      ).toBeGreaterThan(0)
    );
  });
});

/**
 * Let the hook make progress while ONE read stays in flight.
 *
 * `deferReads()` holds everything, which would also stall the program-doc read
 * the plan is built from — so the hook would simply do nothing and the test
 * would prove nothing. Releasing everything else keeps exactly one read open:
 * the window under test.
 *
 * Returns the number of times the held read was seen pending, so the caller
 * can assert the window genuinely existed rather than trusting it did.
 */
async function pumpHolding(holdPath: string, rounds = 40): Promise<number> {
  let heldSightings = 0;
  for (let i = 0; i < rounds; i++) {
    for (;;) {
      const idx = pendingReads().findIndex((p) => p !== holdPath);
      if (idx === -1) break;
      releaseRead(idx);
    }
    if (pendingReads().includes(holdPath)) heldSightings++;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 2));
    });
  }
  return heldSightings;
}

describe("a layoff never crosses an account switch", () => {
  it("user B is not planned from user A's fitness", async () => {
    seedRunHistory("userA", 70); // A is detrained
    seedRunHistory("userB", 1); // B trained yesterday

    const { rerender } = renderHook(() => useProgram());
    // ANCHOR: prove A really did get the re-entry week first. Without it the
    // switch assertion below would pass against a hook where the layoff never
    // applied to anybody.
    await firstPlanWritten("userA");
    await ageIntoMidBlock("userA", 9);
    rerender();
    await waitFor(() => expect(hardCount(persistedRunDays("userA"))).toBe(0));
    expect(longestKm(persistedRunDays("userA"))).toBeLessThanOrEqual(14);

    // Switch accounts with B's layoff read HELD OPEN — the window in which a
    // uid-blind held value still answers with A's class.
    deferReads();
    currentUid = "userB";
    mockProfile = raceProfile();
    rerender();

    const heldSightings = await pumpHolding("users/userB/runs");
    // The window has to have actually existed, or this is a post-settle check
    // wearing a race-condition's clothes.
    expect(heldSightings).toBeGreaterThan(0);

    // B's first plan waits for B's own read (a returner's first week has
    // no strides), so nothing of B's is written while it is held…
    expect(readDoc("users/userB/programState/current")).toBeUndefined();
    releaseAllReads();
    resumeReads();
    await firstPlanWritten("userB");
    await ageIntoMidBlock("userB", 9);
    rerender();

    // …then the advance runs with B's OWN resolved class ("trained
    // yesterday") and it is the NORMAL plan. A's "detrained" is not visible
    // to B at any point — before the gate via uid-pairing, after it because
    // the write waits for B's read.
    await waitFor(() =>
      expect(hardCount(persistedRunDays("userB"))).toBeGreaterThan(0)
    );
    expect(longestKm(persistedRunDays("userB"))).toBeGreaterThan(14);
  });
});

describe("the lifts after a race wait for the runs that say it was run", () => {
  const path = "users/userA/programState/current";
  const stored = () => readDoc(path) as unknown as ProgramState;
  const runReads = () =>
    readLog().filter((read) => read.path.includes("userA/runs")).length;
  /** Race week, on "It hurts to run" since three weeks ago, with a run ten
   *  days before the race the last one saved. */
  async function inRaceWeek(raceDay: string) {
    seedRunHistory("userA", 30);
    const first = renderHook(() => useProgram());
    await firstPlanWritten("userA");
    first.unmount();
    const weekKey = String(localWeekKey(parseLocalDate(raceDay)));
    const raceGoal = { distance: "marathon" as const, targetDate: raceDay };
    seedFirestore({
      [path]: {
        ...stored(),
        raceWeek: "race",
        currentPhase: "deload",
        liftWeekKey: weekKey,
        runDays: [
          {
            id: "race",
            dayIndex: parseLocalDate(raceDay).getDay(),
            templateId: "race_marathon",
            type: "race",
            completed: false,
            status: "planned",
            date: raceDay,
            weekKey,
          },
        ],
        runPlan: {
          ...stored().runPlan,
          raceGoal,
          pause: {
            kind: "stopped",
            since: shift(TODAY, -21),
            askedWeek: weekKey,
          },
        },
      } as unknown as Record<string, unknown>,
    });
    mockProfile = { ...raceProfile(), raceGoal };
    return weekKey;
  }

  it("and go on as usual for someone whose runs were off, with none saved", async () => {
    const lastWeek = await inRaceWeek(shift(TODAY, -1));
    deferReads();
    renderHook(() => useProgram());
    expect(await pumpHolding("users/userA/runs")).toBeGreaterThan(0);
    expect(stored().liftWeekKey).toBe(lastWeek);
    releaseAllReads();
    resumeReads();
    await waitFor(() => expect(stored().liftWeekKey).toBe(TODAY));
    expect(stored().raceWeek).toBeUndefined();
  });

  it.each(["race_prep", "freeform"] as const)(
    "and turn light once the race's run is saved late, on %s",
    async (runMode) => {
      const raceDay = shift(TODAY, -1);
      await inRaceWeek(raceDay);
      const monday = renderHook(() => useProgram());
      await waitFor(() => expect(stored().liftWeekKey).toBe(TODAY));
      const plain = stored();
      expect(plain.raceUnrun?.targetDate).toBe(raceDay);
      monday.unmount();
      if (runMode === "freeform") {
        // The race let go by the server, before its run came in.
        const { runPlan: _plan, ...free } = plain;
        seedFirestore({
          [path]: { ...free, runDays: [] } as unknown as Record<
            string,
            unknown
          >,
        });
        mockProfile = { ...raceProfile(), runMode, raceGoal: undefined };
      }
      // Opened again with nothing new: the week stands.
      const before = runReads();
      const again = renderHook(() => useProgram());
      await waitFor(() => expect(runReads()).toBeGreaterThan(before));
      await act(async () => {});
      expect(stored().raceWeek).toBeUndefined();
      again.unmount();

      seedFirestore({
        "users/userA/runs/race": savedRunDoc(raceDay, {
          distance: 42_300,
          duration: 14_400,
        }),
      });
      renderHook(() => useProgram());
      await waitFor(() => expect(stored().raceWeek).toBe("after"));
      expect(stored().raceRun).toMatchObject({
        distance: "marathon",
        targetDate: raceDay,
      });
      expect(stored().raceUnrun).toBeUndefined();
      expect(stored().currentPhase).toBe("deload");
    }
  );

  it.each([
    { saved: false, week: undefined },
    { saved: true, week: "after" },
  ])(
    "on Start next week too, the race's run saved: $saved",
    async ({ saved, week }) => {
      await inRaceWeek(TODAY);
      seedFirestore({
        [path]: {
          ...stored(),
          workouts: stored().workouts.map((day, i) =>
            i === 0 ? { ...day, completed: true } : { ...day, skipped: true }
          ),
        } as unknown as Record<string, unknown>,
        ...(saved && {
          "users/userA/runs/race": savedRunDoc(TODAY, {
            distance: 42_300,
            duration: 14_400,
          }),
        }),
      });
      const { result } = renderHook(() => useProgram());
      await waitFor(() => expect(result.current.programState).toBeTruthy());
      vi.mocked(toast.info).mockClear();
      await act(async () => {
        await result.current.advanceToNextWeek();
      });
      // Said as it starts, not put right after: a lighter week, or not.
      expect(vi.mocked(toast.info).mock.calls.length).toBe(saved ? 1 : 0);
      expect(stored().liftWeekKey).toBe(shift(TODAY, 7));
      expect(stored().raceWeek).toBe(week);
    }
  );
});

describe("RUN-EV-03 — the layoff read is a declared regeneration dependency", () => {
  it("a returning runner's rollover WAITS for the read, then converges to re-entry", async () => {
    // The production sequence the old suite never constructed: an EXISTING
    // stale plan, a cold mount (cache paints in ms, the layoff read is on
    // the wire), no manual refresh, no profile edit. Pre-fix the rollover
    // fired with the placeholder "none", persisted a full build week, and
    // the weekKey guard made it permanent for the week.
    seedRunHistory("userA", 70); // detrained
    const first = renderHook(() => useProgram());
    await firstPlanWritten("userA");
    first.unmount();
    await ageIntoMidBlock("userA", 9);

    // Cold mount with ONLY the layoff read held open.
    deferReads();
    renderHook(() => useProgram());
    const heldSightings = await pumpHolding("users/userA/runs");
    // The window genuinely existed…
    expect(heldSightings).toBeGreaterThan(0);
    // …and NOTHING was written from the placeholder class: the stale week
    // is still the persisted week.
    expect(
      (
        readDoc(`users/userA/programState/current`) as {
          runPlan?: { currentWeek?: number };
        }
      )?.runPlan?.currentWeek
    ).toBe(9);

    // The read lands → the effect re-runs (layoffRead is a dep now) → the
    // rollover advances with the REAL class.
    releaseAllReads();
    resumeReads();
    await waitFor(() =>
      expect(
        (
          readDoc(`users/userA/programState/current`) as {
            runPlan?: { currentWeek?: number };
          }
        )?.runPlan?.currentWeek
      ).toBeGreaterThan(9)
    );
    const week = persistedRunDays("userA");
    expect(hardCount(week)).toBe(0);
    expect(longestKm(week)).toBeLessThanOrEqual(14);
  });
});

/**
 * The rest of what a regenerated week is built from. The rollover, "Start
 * next week" and the run-plan editor each built the race plan's inputs
 * themselves until they shared one recipe (`regenerateRacePlan` and
 * `nextRunWeek` in weekRollover.ts); these pin what that recipe must keep
 * doing, through the real hook.
 */
describe("what else a regenerated week is built from", () => {
  const PROGRAM = "users/userA/programState/current";
  const stored = () =>
    readDoc(PROGRAM) as {
      runDays?: { date: string }[];
      runPlan?: { currentWeek?: number; raceGoal?: { targetDate?: string } };
      liftWeekKey?: string;
    };

  /** Mount, let the first plan land and age it into mid-block, then hand
   *  the hook `profile` and return it once the rollover has run. */
  async function rolledOver(profile: () => Record<string, unknown>) {
    mockProfile = profile();
    seedRunHistory("userA", 1);
    const hook = renderHook(() => useProgram());
    await firstPlanWritten("userA");
    await ageIntoMidBlock("userA", 9);
    mockProfile = profile();
    hook.rerender();
    return hook;
  }

  it("caps the long run at a slow runner's confirmed easy pace", async () => {
    // Run17: at a confirmed easy pace of 10:42/km (VDOT 20) the
    // marathon's 180-minute ceiling (Run24 (1)) admits no long run past
    // 16 km. The trained runner above reaches past 16 km in the same week,
    // so a week built without the pace would too.
    await rolledOver(() => ({
      ...raceProfile(),
      runFitness: { benchmark: null, vdot: 20 },
    }));
    await waitFor(() =>
      expect(stored().runPlan?.currentWeek).toBeGreaterThan(9)
    );
    const week = persistedRunDays("userA");
    expect(longestKm(week)).toBeGreaterThan(0);
    expect(longestKm(week)).toBeLessThanOrEqual(16);
  });

  it("gives a runner new to running no tempo or intervals in their first weeks", async () => {
    // Run20 (5). The same rollover gives a trained runner a build week with
    // quality ("a training runner rolls into a real build week").
    const began = Date.now() - 14 * 24 * 60 * 60 * 1000;
    await rolledOver(() => ({
      ...raceProfile(),
      runFrequency: "new",
      createdAt: { toMillis: () => began },
    }));
    await waitFor(() =>
      expect(stored().runPlan?.currentWeek).toBeGreaterThan(9)
    );
    const week = persistedRunDays("userA");
    expect(week.length).toBeGreaterThan(0);
    expect(hardCount(week)).toBe(0);
  });

  it("builds the week from the editor's tuning before the profile has it", async () => {
    // The run-plan editor saves new knobs and refreshes in the same tap, so
    // the profile this hook holds is still the old one. On this week's
    // Monday, so the refresh rebuilds the whole week: it keeps the days
    // already gone as they were (Run19), and on a Sunday the long run can
    // be one of them.
    const monday = parseLocalDate(String(localWeekKey()));
    monday.setHours(12);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(monday);
    try {
      await editorTuningReachesTheWeek();
    } finally {
      vi.useRealTimers();
    }
  });

  async function editorTuningReachesTheWeek() {
    const { result } = await rolledOver(raceProfile);
    await waitFor(() =>
      expect(stored().runPlan?.currentWeek).toBeGreaterThan(9)
    );
    const standard = longestKm(persistedRunDays("userA"));
    expect(standard).toBeGreaterThan(14);
    await act(async () => {
      await result.current.refreshRunSchedule({
        tuning: { volume: "lighter", difficulty: "standard" },
      });
    });
    expect(longestKm(persistedRunDays("userA"))).toBeLessThan(standard);
  }

  it("rolls a week that starts after the race into no runs, and leaves race week for the race's ending", async () => {
    // R3: the race is over, and the server has not yet ended race prep. The
    // week moved into plans no runs, never a race plan dated before it, and
    // none of race week's runs carry on into it. F6: race week stays where
    // it is, on its own dates, with the plan; the server's ending of race
    // prep reads them (the no-show, the return to free running, recovery
    // for a race logged late). Dropping them kept the person in race prep.
    const thisMonday = String(localWeekKey());
    const lastWeek = (key: string) => shift(key, -7);
    const sunday = shift(thisMonday, 6);
    const racing = (targetDate: string) => ({
      ...raceProfile(),
      raceGoal: { distance: "10k" as const, targetDate },
    });
    mockProfile = racing(sunday);
    seedRunHistory("userA", 1);
    const hook = renderHook(() => useProgram());
    await waitFor(() =>
      expect(persistedRunDays("userA").length).toBeGreaterThan(0)
    );
    // A week on: race week was last week, and its race last Sunday.
    const doc = readDoc(PROGRAM) as Record<string, unknown>;
    seedFirestore({
      [PROGRAM]: {
        ...doc,
        runDays: (doc.runDays as { date: string; weekKey: string }[]).map(
          (d) => ({
            ...d,
            date: lastWeek(d.date),
            weekKey: lastWeek(d.weekKey),
          })
        ),
        liftWeekKey: lastWeek(thisMonday),
        runPlan: {
          ...(doc.runPlan as object),
          raceGoal: { distance: "10k", targetDate: lastWeek(sunday) },
        },
      },
    });
    mockProfile = racing(lastWeek(sunday));
    hook.rerender();
    await waitFor(() => expect(stored().liftWeekKey).toBe(thisMonday));
    const days = stored().runDays ?? [];
    expect(days.some((d) => d.date === lastWeek(sunday))).toBe(true);
    expect(days.every((d) => d.date < thisMonday)).toBe(true);
    expect(stored().runPlan?.raceGoal?.targetDate).toBe(lastWeek(sunday));
  });
});

/**
 * The rollover waits for today's read (RUN-EV-03); the rebuilds a person
 * asks for did not. Realign, "Start next week", a run-plan edit and a
 * regenerate each read the held value, which is the "none" seed until the
 * read lands, so a returner who tapped one before it answered got the full
 * week a trained runner gets. That week carries this week's key, so the
 * rollover never revisits it. Each now waits for the same read.
 *
 * On this week's Monday, so a rebuild from today plans the whole week.
 */
describe("a rebuild the person asks for waits for the layoff read", () => {
  const PROGRAM = "users/userA/programState/current";
  const RUNS = "users/userA/runs";

  function onMonday<T>(body: () => Promise<T>): Promise<T> {
    const monday = parseLocalDate(String(localWeekKey()));
    monday.setHours(12);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(monday);
    return body().finally(() => vi.useRealTimers());
  }

  /** A history ending `daysAway` days before the pinned day. */
  function seedHistoryBefore(daysAway: number): void {
    const today = localDateString(new Date());
    const tree: Record<string, Record<string, unknown>> = {};
    // One 24 km long run among them, as `seedRunHistory` holds.
    for (let i = 0; i < 10; i++) {
      tree[`${RUNS}/r${i}`] = savedRunDoc(
        shift(today, -(daysAway + i * 3)),
        i === 1
          ? { distance: 24000, duration: 8400 }
          : { distance: 9000, duration: 3000 }
      );
    }
    seedFirestore(tree);
  }

  /**
   * This week's plan, nine weeks into a sixteen-week block, then a cold
   * mount with only the run-history read held. Nothing rolls over: the
   * plan is already this week's.
   */
  async function midBlockWithTheReadHeld(
    daysAway: number,
    shape?: (doc: Record<string, unknown>) => Record<string, unknown>
  ) {
    seedHistoryBefore(daysAway);
    const first = renderHook(() => useProgram());
    await firstPlanWritten("userA");
    first.unmount();
    const doc = readDoc(PROGRAM) as Record<string, unknown>;
    const placed = {
      ...doc,
      runPlan: {
        ...(doc.runPlan as object),
        currentWeek: 9,
        totalWeeks: CARRIED_BLOCK_WEEKS,
      },
    };
    // The profile too: a regenerate commits a profile patch against it.
    seedFirestore({
      [PROGRAM]: shape ? shape(placed) : placed,
      "users/userA": raceProfile(),
    });
    mockProfile = raceProfile();

    deferReads();
    const hook = renderHook(() => useProgram());
    const sightings = await pumpHolding(RUNS);
    expect(sightings).toBeGreaterThan(0);
    expect(hook.result.current.programState?.runPlan?.currentWeek).toBe(9);
    return hook;
  }

  const programWrites = (from: number) =>
    writeLog()
      .slice(from)
      .filter((w) => w.path === PROGRAM);

  /** Start `act`, hold the read a while longer, then let it land. Returns
   *  whether anything was written, or the action settled, while held. */
  async function tapWhileHeld(action: () => Promise<unknown>) {
    const from = writeLog().length;
    let settled = false;
    let running!: Promise<unknown>;
    act(() => {
      running = action().finally(() => {
        settled = true;
      });
    });
    await pumpHolding(RUNS, 20);
    const early = { settled, writes: programWrites(from).length };
    releaseAllReads();
    resumeReads();
    await act(async () => {
      await running;
    });
    return { early, writes: programWrites(from).length };
  }

  const weekAfter = async (
    daysAway: number,
    action: (
      hook: ReturnType<
        typeof renderHook<ReturnType<typeof useProgram>, unknown>
      >
    ) => Promise<unknown>,
    shape?: (doc: Record<string, unknown>) => Record<string, unknown>
  ) => {
    const hook = await midBlockWithTheReadHeld(daysAway, shape);
    const tapped = await tapWhileHeld(() => action(hook));
    expect(tapped.early).toEqual({ settled: false, writes: 0 });
    expect(tapped.writes).toBeGreaterThan(0);
    return persistedRunDays("userA");
  };

  const realign = (hook: {
    result: { current: ReturnType<typeof useProgram> };
  }) => hook.result.current.realignRacePlan();
  const refresh = (hook: {
    result: { current: ReturnType<typeof useProgram> };
  }) => hook.result.current.refreshRunSchedule();

  it("Realign: a trained runner gets a build week (the anchor)", () =>
    onMonday(async () => {
      const week = await weekAfter(1, realign);
      expect(hardCount(week)).toBeGreaterThan(0);
      expect(longestKm(week)).toBeGreaterThan(14);
    }));

  it("Realign: a returner gets a re-entry week", () =>
    onMonday(async () => {
      const week = await weekAfter(70, realign);
      expect(hardCount(week)).toBe(0);
      expect(longestKm(week)).toBeLessThanOrEqual(14);
    }));

  it("a run-plan edit: a returner gets a re-entry week", () =>
    onMonday(async () => {
      const week = await weekAfter(70, refresh);
      expect(hardCount(week)).toBe(0);
      expect(longestKm(week)).toBeLessThanOrEqual(14);
    }));

  const strides = (days: { templateId: string }[]) =>
    days.filter((d) => d.templateId.endsWith("_strides")).length;
  const regenerate = (hook: {
    result: { current: ReturnType<typeof useProgram> };
  }) => hook.result.current.regenerateProgram();

  it("a regenerate: a trained runner's first week has strides (the anchor)", () =>
    onMonday(async () => {
      expect(strides(await weekAfter(1, regenerate))).toBeGreaterThan(0);
    }));

  it("a regenerate: a returner's first week has none", () =>
    onMonday(async () => {
      const week = await weekAfter(70, regenerate);
      expect(week.length).toBeGreaterThan(0);
      expect(strides(week)).toBe(0);
    }));

  it("a first plan waits for the read: a returner's has no strides", () =>
    onMonday(async () => {
      // The anchor first: a trained runner's first plan has them.
      seedHistoryBefore(1);
      const trained = renderHook(() => useProgram());
      await firstPlanWritten("userA");
      expect(strides(persistedRunDays("userA"))).toBeGreaterThan(0);
      trained.unmount();

      resetFirestore();
      seedHistoryBefore(70);
      deferReads();
      renderHook(() => useProgram());
      expect(await pumpHolding(RUNS)).toBeGreaterThan(0);
      expect(readDoc(PROGRAM)).toBeUndefined();
      releaseAllReads();
      resumeReads();
      await firstPlanWritten("userA");
      const week = persistedRunDays("userA");
      expect(week.length).toBeGreaterThan(0);
      expect(strides(week)).toBe(0);
    }));

  it("Start next week: waits for the read, and leaves the runs where they are", () =>
    onMonday(async () => {
      // Every lift session done, so the week can be advanced.
      const allDone = (doc: Record<string, unknown>) => ({
        ...doc,
        workouts: (doc.workouts as Record<string, unknown>[]).map((w) => ({
          ...w,
          completed: true,
        })),
      });
      const hook = await midBlockWithTheReadHeld(70, allDone);
      const before = readDoc(PROGRAM) as {
        runDays?: unknown[];
        weekNumber?: number;
      };
      expect(before.runDays?.length).toBeGreaterThan(0);
      const tapped = await tapWhileHeld(() =>
        hook.result.current.advanceToNextWeek()
      );
      // The lifts read next week's runs (where the race block lands, which
      // days hold quality runs), so the tap waits for the read as the
      // rollover does; the runs themselves move on Monday (H21).
      expect(tapped.early).toEqual({ settled: false, writes: 0 });
      expect(tapped.writes).toBeGreaterThan(0);
      const after = readDoc(PROGRAM) as typeof before & {
        runPlan?: { currentWeek?: number };
      };
      expect(after.weekNumber).toBe((before.weekNumber ?? 0) + 1);
      expect(after.runDays).toEqual(before.runDays);
      expect(after.runPlan?.currentWeek).toBe(9);
    }));
});
