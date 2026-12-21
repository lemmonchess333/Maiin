import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

import { useRaceHistory } from "../useRaceHistory";
import type { RaceGhostRun } from "@/lib/raceGhost";
import {
  failNextFirestore,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { savedRunDoc } from "@/test/sessionFixtures";

const online = (value: boolean) =>
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => value,
  });

function raceDoc(day: string, splitSec: number, raceEventSpaceId: string) {
  const splits = Array.from({ length: 5 }, (_, i) => ({
    km: i + 1,
    time: splitSec,
    paceSeconds: splitSec,
    pace: "5:00",
    elevationGain: 0,
    elevationLoss: 0,
  }));
  return {
    ...savedRunDoc(day, { distance: 5000, duration: splitSec * 5 }),
    splits,
    raceEventSpaceId,
  };
}

function makeCurrentRun(
  id: string,
  day: string,
  splitSec: number,
  raceEventSpaceId?: string
): RaceGhostRun {
  const startedAt = new Date(`${day}T09:00:00Z`);
  return {
    id,
    day,
    startedAt,
    completedAt: new Date(startedAt.getTime() + splitSec * 5 * 1000),
    distance: 5000,
    duration: splitSec * 5,
    avgPace: splitSec,
    activityType: "race",
    place: undefined,
    isInvalid: false,
    savedAnyway: false,
    kmSplitSeconds: [splitSec, splitSec, splitSec, splitSec, splitSec],
    raceEventSpaceId,
  };
}

beforeEach(() => {
  resetFirestore();
  online(true);
});

afterEach(() => {
  online(true);
});

describe("useRaceHistory (Run32 step 3)", () => {
  it("loads earlier editions of the same catalogue race and resolves its name", async () => {
    seedFirestore({
      "users/u1/runs/r2025": raceDoc("2025-04-27", 300, "london-marathon"),
      "users/u1/runs/r2026": raceDoc("2026-04-26", 290, "london-marathon"),
      "users/u1/runs/other": raceDoc("2025-09-21", 280, "berlin-marathon"),
    });
    const current = makeCurrentRun(
      "r2026",
      "2026-04-26",
      290,
      "london-marathon"
    );
    const { result } = renderHook(() => useRaceHistory("u1", current));

    await waitFor(() => {
      expect(result.current).not.toBeNull();
    });
    expect(result.current!.times).toBe(2);
    expect(result.current!.best.id).toBe("r2025");
    expect(result.current!.raceName).toMatch(/London Marathon/i);
  });

  it("returns null for non-catalogue runs, offline reads, or errors", async () => {
    const plain = makeCurrentRun("r1", "2026-04-26", 290, undefined);
    expect(
      renderHook(() => useRaceHistory("u1", plain)).result.current
    ).toBeNull();

    seedFirestore({
      "users/u1/runs/r2025": raceDoc("2025-04-27", 300, "london-marathon"),
    });
    online(false);
    const current = makeCurrentRun(
      "r2026",
      "2026-04-26",
      290,
      "london-marathon"
    );
    const offline = renderHook(() => useRaceHistory("u1", current));
    await new Promise((r) => setTimeout(r, 20));
    expect(offline.result.current).toBeNull();

    online(true);
    failNextFirestore("getDocs");
    const failed = renderHook(() => useRaceHistory("u1", current));
    await new Promise((r) => setTimeout(r, 20));
    expect(failed.result.current).toBeNull();
  });
});
