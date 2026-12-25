/**
 * `usePlannedTraining`: the plan's ordinary week, worked out off its own
 * chunk, and what the screens hear when that chunk does not load.
 */
import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";

const h = vi.hoisted(() => ({ walk: vi.fn() }));
vi.mock("@/features/program/plannedTraining", () => ({
  plannedTraining: h.walk,
}));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), log: vi.fn(), warn: vi.fn() },
}));

import { logger } from "@/lib/logger";
import { usePlannedTraining } from "../usePlannedTraining";

const TODAY = "2026-11-16";
const profile = {} as UserProfile;
const WEEK = { runs: 5, runKm: 45, liftDays: 2, sessionMinutes: 60 };

describe("usePlannedTraining", () => {
  it("is pending, then known, and is not worked out twice", async () => {
    h.walk.mockReturnValue(WEEK);
    const program = {} as ProgramState;
    const { result, unmount } = renderHook(() =>
      usePlannedTraining(profile, program, TODAY)
    );
    expect(result.current).toEqual({ planned: null, pending: true });
    await waitFor(() =>
      expect(result.current).toEqual({ planned: WEEK, pending: false })
    );
    unmount();
    const again = renderHook(() => usePlannedTraining(profile, program, TODAY));
    expect(again.result.current.planned).toBe(WEEK);
    expect(h.walk).toHaveBeenCalledTimes(1);
  });

  it("stops waiting when the week cannot be read, and says so once", async () => {
    // Offline, with the chunk not cached: Food left the line out for good,
    // and the steps' offer never spoke.
    h.walk.mockImplementation(() => {
      throw new Error("Failed to fetch dynamically imported module");
    });
    const program = {} as ProgramState;
    const { result } = renderHook(() =>
      usePlannedTraining(profile, program, TODAY)
    );
    await waitFor(() =>
      expect(result.current).toEqual({ planned: null, pending: false })
    );
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
