// @vitest-environment jsdom — needs DOM/storage APIs; the rest of this directory runs in the fast node environment (audit batch 2).
/**
 * P0-7: pins the schedule-editor behaviour extracted from Settings.tsx.
 *
 * The hook is the single source of truth for weekly-schedule edits,
 * consumed today by TrainingSection and (from P0-8 onwards) by
 * Programme's Run/Week tabs. Drift between the two surfaces is the
 * exact regression class this suite is designed to catch.
 *
 * Why renderHook + injected fakes (no firestore mock):
 *   The hook deliberately takes its side-effect surface — updateProfile,
 *   refreshRunSchedule, regenerateProgram — as injected callables. So
 *   tests don't have to mock firebase: pass a vi.fn() and assert on
 *   the call shape.
 */
import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useProgrammeScheduleEditor } from "../useProgrammeScheduleEditor";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import { toast } from "@/lib/toast";

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: "u-1",
    displayName: "Test",
    email: "t@example.com",
    weeklyWorkoutsTarget: 4,
    weeklyRunDaysTarget: 2,
    runMode: "starter",
    ...overrides,
  } as UserProfile;
}

const okResult: UpdateProfileResult = { ok: true } as UpdateProfileResult;

function makeArgs(profileOverrides: Partial<UserProfile> = {}) {
  const updateProfile = vi.fn<
    (data: Partial<UserProfile>, opts?: unknown) => Promise<UpdateProfileResult>
  >(async () => okResult);
  // PR-0b-ii: refreshRunSchedule now accepts optional overrides.
  // Mock signature widens to match so apply-path assertions can
  // inspect the schedule arg.
  const refreshRunSchedule = vi.fn<
    (overrides?: {
      profileUpdates?: Partial<UserProfile>;
      weekSchedule?: ScheduleDay[];
      weeklyRunDaysTarget?: number;
    }) => Promise<void>
  >(async () => {});
  const regenerateProgram = vi.fn<
    (
      goalOverride?: string,
      weeklyTargetOverride?: number,
      overrides?: {
        weekSchedule?: ScheduleDay[];
        weeklyRunDaysTarget?: number;
        profileUpdates?: Partial<UserProfile>;
      }
    ) => Promise<void>
  >(async () => {});
  return {
    profile: makeProfile(profileOverrides),
    updateProfile,
    refreshRunSchedule,
    regenerateProgram,
  };
}

describe("useProgrammeScheduleEditor — initial state", () => {
  it("derives workoutsTarget + runsTarget from the profile", () => {
    const args = makeArgs({ weeklyWorkoutsTarget: 5, weeklyRunDaysTarget: 3 });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    expect(result.current.workoutsTarget).toBe(5);
    expect(result.current.runsTarget).toBe(3);
  });

  it("uses custom weekSchedule when the profile has a 7-entry one", () => {
    const ws: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "run" },
      { day: 5, type: "rest" },
      { day: 6, type: "lift" },
    ];
    const args = makeArgs({ weekSchedule: ws });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    expect(result.current.schedule).toEqual(ws);
    expect(result.current.hasUnsavedScheduleChanges).toBe(false);
  });

  it("falls back to generateSchedule when profile.weekSchedule is missing", () => {
    const { result } = renderHook(() => useProgrammeScheduleEditor(makeArgs()));
    // 4 lift + 2 run → 6 active days + 1 rest, never 7 (generateSchedule's
    // contract). We don't pin the exact arrangement here — just shape.
    expect(result.current.schedule.length).toBe(7);
    expect(result.current.hasUnsavedScheduleChanges).toBe(false);
  });
});

describe("useProgrammeScheduleEditor — handleDayChange", () => {
  it("makes the one day what was chosen, and leaves the rest", () => {
    const { result } = renderHook(() => useProgrammeScheduleEditor(makeArgs()));
    // generateSchedule(4, 2) leaves at least one rest day.
    const before = result.current.schedule;
    const day = before.find((d) => d.type === "rest")!.day;
    for (const type of ["both", "lift", "run", "rest"] as const) {
      act(() => result.current.handleDayChange(day, type));
      expect(result.current.schedule).toEqual(
        before.map((d) => (d.day === day ? { ...d, type } : d))
      );
    }
  });

  it("says when saving would build the lift plan again", () => {
    const { result } = renderHook(() => useProgrammeScheduleEditor(makeArgs()));
    const day = result.current.schedule.find((d) => d.type === "rest")!.day;
    expect(result.current.rebuildsLifts).toBe(false);
    act(() => result.current.handleDayChange(day, "run"));
    expect(result.current.rebuildsLifts).toBe(false);
    act(() => result.current.handleDayChange(day, "lift"));
    expect(result.current.rebuildsLifts).toBe(true);
  });

  it("puts the week back as it opened, targets included", () => {
    const { result } = renderHook(() => useProgrammeScheduleEditor(makeArgs()));
    const { schedule, workoutsTarget, runsTarget } = result.current;
    act(() => result.current.handleDayChange(0, "both"));
    act(() => result.current.handleDayChange(3, "rest"));
    act(() => result.current.resetSchedule());
    expect(result.current.schedule).toEqual(schedule);
    expect(result.current.workoutsTarget).toBe(workoutsTarget);
    expect(result.current.runsTarget).toBe(runsTarget);
    expect(result.current.hasUnsavedScheduleChanges).toBe(false);
  });

  it("re-counts lift + run targets after every change", () => {
    // Pin a known schedule so the counts are known.
    const ws: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "run" },
      { day: 5, type: "rest" },
      { day: 6, type: "rest" },
    ];
    const args = makeArgs({
      weekSchedule: ws,
      weeklyWorkoutsTarget: 2,
      weeklyRunDaysTarget: 2,
    });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    // Day 6 is rest; as a lift the lift count is 3.
    act(() => result.current.handleDayChange(6, "lift"));
    expect(result.current.workoutsTarget).toBe(3);
    expect(result.current.runsTarget).toBe(2);
    // As a run, lifts are back to 2 and runs are 3.
    act(() => result.current.handleDayChange(6, "run"));
    expect(result.current.workoutsTarget).toBe(2);
    expect(result.current.runsTarget).toBe(3);
    // Both counts as 1 lift + 1 run.
    act(() => result.current.handleDayChange(6, "both"));
    expect(result.current.workoutsTarget).toBe(3);
    expect(result.current.runsTarget).toBe(3);
  });

  it("sets hasUnsavedScheduleChanges only after a real edit", () => {
    const ws: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "rest" },
      { day: 3, type: "rest" },
      { day: 4, type: "rest" },
      { day: 5, type: "rest" },
      { day: 6, type: "rest" },
    ];
    const args = makeArgs({ weekSchedule: ws });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    expect(result.current.hasUnsavedScheduleChanges).toBe(false);
    act(() => result.current.handleDayChange(0, "rest")); // As it was.
    expect(result.current.hasUnsavedScheduleChanges).toBe(false);
    act(() => result.current.handleDayChange(0, "lift"));
    expect(result.current.hasUnsavedScheduleChanges).toBe(true);
  });
});

describe("useProgrammeScheduleEditor — handleApplyScheduleChanges", () => {
  it.each(["lift", "both"] as const)(
    "rejects a saved seven-%s-day layout before any profile or programme write",
    async (type) => {
      const args = makeArgs({
        weeklyWorkoutsTarget: 7,
        weekSchedule: Array.from({ length: 7 }, (_, day) => ({ day, type })),
      });
      const { result } = renderHook(() => useProgrammeScheduleEditor(args));
      await act(async () => {
        expect(await result.current.handleApplyScheduleChanges()).toBe(
          "failed"
        );
      });
      expect(result.current.showRestructureModal).toBe(false);
      expect(args.updateProfile).not.toHaveBeenCalled();
      expect(args.regenerateProgram).not.toHaveBeenCalled();
      expect(args.refreshRunSchedule).not.toHaveBeenCalled();
    }
  );

  it("lets a seven-lift-day draft be corrected to six lifts and seven runs", async () => {
    const args = makeArgs({
      weeklyWorkoutsTarget: 6,
      weeklyRunDaysTarget: 7,
      weekSchedule: Array.from({ length: 7 }, (_, day) => ({
        day,
        type: day === 6 ? "run" : "both",
      })),
    });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    act(() => result.current.handleDayChange(6, "both")); // Seven lifts.
    await act(async () => {
      expect(await result.current.handleApplyScheduleChanges()).toBe("failed");
    });
    expect(args.updateProfile).not.toHaveBeenCalled();
    // The draft remains intact, so changing another day can correct it.
    act(() => result.current.handleDayChange(0, "run"));
    await act(async () => {
      expect(await result.current.handleApplyScheduleChanges()).toBe("saved");
    });
    expect(args.updateProfile).not.toHaveBeenCalled();
    expect(args.refreshRunSchedule.mock.calls[0][0]?.profileUpdates).toEqual({
      weekSchedule: Array.from({ length: 7 }, (_, day) => ({
        day,
        type: day === 0 ? "run" : "both",
      })),
      weeklyWorkoutsTarget: 6,
      weeklyRunDaysTarget: 7,
      weeklyRunsTarget: 7,
    });
    expect(args.regenerateProgram).not.toHaveBeenCalled();
  });

  it("plain update when the lift-day count is unchanged", async () => {
    const ws: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "run" },
      { day: 5, type: "rest" },
      { day: 6, type: "lift" },
    ];
    const args = makeArgs({
      weekSchedule: ws,
      weeklyWorkoutsTarget: 3,
      weeklyRunDaysTarget: 2,
    });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    await act(async () => {
      await result.current.handleApplyScheduleChanges();
    });
    expect(args.updateProfile).not.toHaveBeenCalled();
    expect(args.refreshRunSchedule).toHaveBeenCalledOnce();
    expect(
      args.refreshRunSchedule.mock.calls[0][0]?.profileUpdates?.weekSchedule
    ).toEqual(result.current.schedule);
    expect(result.current.showRestructureModal).toBe(false);
  });

  it("opens the restructure modal when the lift-day count changed", async () => {
    const ws: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "run" },
      { day: 5, type: "rest" },
      { day: 6, type: "lift" },
    ];
    const args = makeArgs({
      weekSchedule: ws,
      weeklyWorkoutsTarget: 3,
      weeklyRunDaysTarget: 2,
    });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    // Day 5 from rest to lift: the lift count goes 3 → 4.
    act(() => result.current.handleDayChange(5, "lift"));
    await act(async () => {
      await result.current.handleApplyScheduleChanges();
    });
    expect(result.current.showRestructureModal).toBe(true);
    expect(result.current.pendingLiftDays).toBe(4);
    // No write should fire before user confirms.
    expect(args.updateProfile).not.toHaveBeenCalled();
    expect(args.regenerateProgram).not.toHaveBeenCalled();
  });

  it("freeform users skip refreshRunSchedule on plain update", async () => {
    // Same-lift-count change but profile.runMode = "freeform" — we
    // shouldn't waste a refresh call when the run scheduler doesn't
    // apply.
    const ws: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "rest" },
      { day: 3, type: "lift" },
      { day: 4, type: "rest" },
      { day: 5, type: "lift" },
      { day: 6, type: "lift" },
    ];
    const args = makeArgs({
      weekSchedule: ws,
      weeklyWorkoutsTarget: 4,
      weeklyRunDaysTarget: 0,
      runMode: "freeform",
    });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    await act(async () => {
      await result.current.handleApplyScheduleChanges();
    });
    expect(args.updateProfile).toHaveBeenCalledOnce();
    expect(args.refreshRunSchedule).not.toHaveBeenCalled();
  });
});

describe("useProgrammeScheduleEditor — the week after a race", () => {
  it("has the lifts laid again on new days with no run plan left", async () => {
    // The leg lifts kept the weights laid for the old days (H3).
    const args = {
      ...makeArgs({
        weeklyWorkoutsTarget: 3,
        weeklyRunDaysTarget: 0,
        runMode: "freeform",
        weekSchedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
          day,
          type: [1, 3, 5].includes(day) ? "lift" : "rest",
        })),
      }),
      programState: { raceWeek: "after" } as never,
    };
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    await act(async () => {
      await result.current.handleApplyScheduleChanges();
    });
    expect(args.updateProfile).not.toHaveBeenCalled();
    expect(args.refreshRunSchedule).toHaveBeenCalledWith(
      expect.objectContaining({
        profileUpdates: expect.objectContaining({
          weekSchedule: expect.any(Array),
        }),
      })
    );
  });
});

describe("useProgrammeScheduleEditor — restructure flow", () => {
  it("confirm path writes profile + regenerates + closes modal", async () => {
    const ws: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "run" },
      { day: 5, type: "rest" },
      { day: 6, type: "lift" },
    ];
    const args = makeArgs({
      weekSchedule: ws,
      weeklyWorkoutsTarget: 3,
      weeklyRunDaysTarget: 2,
    });
    const success = vi.spyOn(toast, "success");
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    act(() => result.current.handleDayChange(5, "lift")); // 4 lift days
    await act(async () => {
      await result.current.handleApplyScheduleChanges();
    });
    expect(result.current.showRestructureModal).toBe(true);
    await act(async () => {
      await result.current.handleConfirmRestructure();
    });
    // The editor says what it did. The writer it calls says nothing, so a
    // reset from Settings shows one toast, not two.
    expect(success).toHaveBeenCalledWith("Programme rebuilt");
    success.mockRestore();
    expect(args.updateProfile).not.toHaveBeenCalled();
    expect(args.regenerateProgram).toHaveBeenCalledOnce();
    expect(
      args.regenerateProgram.mock.calls[0][2]?.profileUpdates?.weekSchedule
    ).toEqual(result.current.schedule);
    const [goalOverride, weeklyTargetOverride, overrides] =
      args.regenerateProgram.mock.calls[0];
    expect(goalOverride).toBeUndefined();
    expect(weeklyTargetOverride).toBe(4);
    expect(overrides).toMatchObject({ weeklyRunDaysTarget: 2 });
    expect(result.current.showRestructureModal).toBe(false);
    expect(result.current.pendingLiftDays).toBeNull();
    expect(result.current.restructuring).toBe(false);
  });

  it("cancelRestructure closes the modal without writes", async () => {
    const ws: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "run" },
      { day: 5, type: "rest" },
      { day: 6, type: "lift" },
    ];
    const args = makeArgs({
      weekSchedule: ws,
      weeklyWorkoutsTarget: 3,
      weeklyRunDaysTarget: 2,
    });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    act(() => result.current.handleDayChange(5, "lift"));
    await act(async () => {
      await result.current.handleApplyScheduleChanges();
    });
    expect(result.current.showRestructureModal).toBe(true);
    act(() => result.current.cancelRestructure());
    expect(result.current.showRestructureModal).toBe(false);
    expect(result.current.pendingLiftDays).toBeNull();
    expect(args.updateProfile).not.toHaveBeenCalled();
    expect(args.regenerateProgram).not.toHaveBeenCalled();
  });
});

// ─── PR-0b-ii — stale-schedule fix + restructure cleanup ─────────────

describe("PR-0b-ii — apply uses the confirmed schedule, not stale profile.weekSchedule", () => {
  it("passes the freshly-confirmed schedule to refreshRunSchedule via overrides", async () => {
    // Profile starts with one schedule; the user toggles a day to
    // produce a different schedule; apply should pass the NEW
    // schedule explicitly so refreshRunSchedule doesn't read the
    // stale profile.weekSchedule from the closure.
    const oldSchedule: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "rest" },
      { day: 3, type: "lift" },
      { day: 4, type: "rest" },
      { day: 5, type: "lift" },
      { day: 6, type: "rest" },
    ];
    const args = makeArgs({
      weekSchedule: oldSchedule,
      weeklyWorkoutsTarget: 3,
      weeklyRunDaysTarget: 0,
      runMode: "starter",
    });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));

    // Toggle a rest day → cycle to lift (changes the lift count
    // count is unchanged staying with apply path, not restructure).
    // Day 0 goes from rest to a run, so the lift count stays 3 and this is
    // the apply path, not the rebuild.
    act(() => result.current.handleDayChange(0, "run"));
    // Now schedule has 3 lift + 1 run + 3 rest, same lift count
    // (3) → apply path, not restructure.

    await act(async () => {
      await result.current.handleApplyScheduleChanges();
    });

    // Apply path takes restructure-or-not branch on lift count.
    // With lift count unchanged, refreshRunSchedule must have
    // been called with overrides containing the toggled schedule.
    expect(args.refreshRunSchedule).toHaveBeenCalledOnce();
    const callArg = args.refreshRunSchedule.mock.calls[0][0];
    expect(callArg).toBeDefined();
    expect(callArg!.weekSchedule).toBeDefined();
    // Day 0 has type "run" in the override, NOT "rest" from the
    // stale profile.
    const day0 = callArg!.weekSchedule!.find((d) => d.day === 0);
    expect(day0?.type).toBe("run");
    // weeklyRunDaysTarget is also threaded through.
    expect(callArg!.weeklyRunDaysTarget).toBe(1);
  });
});

describe("PR-0b-ii — restructure no longer triggers redundant refreshRunSchedule", () => {
  it("does NOT call refreshRunSchedule after handleConfirmRestructure", async () => {
    const ws: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "run" },
      { day: 5, type: "rest" },
      { day: 6, type: "lift" },
    ];
    const args = makeArgs({
      weekSchedule: ws,
      weeklyWorkoutsTarget: 3,
      weeklyRunDaysTarget: 2,
    });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    act(() => result.current.handleDayChange(5, "lift")); // 4 lift days
    await act(async () => {
      await result.current.handleApplyScheduleChanges();
    });
    await act(async () => {
      await result.current.handleConfirmRestructure();
    });

    // regenerateProgram already used the confirmed schedule via
    // its `overrides` arg. A trailing refreshRunSchedule would
    // re-write the same runDays against the same schedule for no
    // benefit. PR-0b-ii drops the redundant call.
    expect(args.regenerateProgram).toHaveBeenCalledOnce();
    expect(args.refreshRunSchedule).not.toHaveBeenCalled();
  });
});

describe("useProgrammeScheduleEditor — PR-2 zero-as-zero", () => {
  it("runsTarget initialises to 0 when getWeeklyRunTarget returns 0", () => {
    // Pre-PR-2 the initialiser was `getWeeklyRunTarget(profile) || 2`
    // — a user with weeklyRunDaysTarget:0 (legitimate freeform setup)
    // would see the editor open with 2 selected. Tapping Apply could
    // then silently restore 2 runs to a user who deliberately removed
    // them. The fix: `getWeeklyRunTarget(profile)` alone; zero stays
    // zero.
    const args = makeArgs({ weeklyRunDaysTarget: 0, weeklyRunsTarget: 0 });
    const { result } = renderHook(() => useProgrammeScheduleEditor(args));
    expect(result.current.runsTarget).toBe(0);
  });

  it("a fresh remount (sheet re-opens) re-reads runsTarget from the latest profile", () => {
    // PR-2 hydration contract: ScheduleLayoutSheet mounts/unmounts
    // its body component on every open transition, so the hook's
    // useState initialisers fire fresh each open. Simulate that
    // here by re-mounting the hook against a changed profile and
    // asserting the new value surfaces.
    const argsA = makeArgs({ weeklyRunDaysTarget: 0, weeklyRunsTarget: 0 });
    const { result: resultA, unmount } = renderHook(() =>
      useProgrammeScheduleEditor(argsA)
    );
    expect(resultA.current.runsTarget).toBe(0);
    unmount();

    // Profile updated externally between opens (e.g. Configure Plan
    // ran a save). Next mount must reflect it.
    const argsB = makeArgs({ weeklyRunDaysTarget: 3, weeklyRunsTarget: 3 });
    const { result: resultB } = renderHook(() =>
      useProgrammeScheduleEditor(argsB)
    );
    expect(resultB.current.runsTarget).toBe(3);
  });
});

it("keeps a failed race-layout change as a draft without a separate profile write", async () => {
  const args = makeArgs({ runMode: "race_prep" });
  args.refreshRunSchedule.mockRejectedValue(new Error("unavailable"));
  const { result } = renderHook(() => useProgrammeScheduleEditor(args));
  await act(async () =>
    expect(await result.current.handleApplyScheduleChanges()).toBe("failed")
  );
  expect(args.updateProfile).not.toHaveBeenCalled();
});
