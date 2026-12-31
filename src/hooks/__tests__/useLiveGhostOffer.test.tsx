// @vitest-environment jsdom
/**
 * Racing a past run live is Pro (owner, 31 December 2026). A free account
 * is still told where it would work, and for that it reads far less: the
 * last few runs to know a familiar route, and nothing for "Run this route
 * again", whose run came with it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { RouteRun } from "@/lib/runGhost";
import type { SavedRun, TracedRun } from "@/lib/savedRuns";
import { FREE_ROUTE_RUNS } from "@/lib/liveGhost";

const reads = vi.hoisted(() => ({
  race: vi.fn(),
  recent: vi.fn(),
  band: vi.fn(),
}));
vi.mock("@/lib/savedRuns", () => ({
  readRaceRuns: reads.race,
  readRecentRunTraces: reads.recent,
  readRunTraces: reads.band,
}));

import {
  useLiveGhostOffer,
  type UseLiveGhostOfferArgs,
} from "../useLiveGhostOffer";

/** A straight 2 km north from one start, `seconds` long. */
function run(id: string, seconds: number, day = "2026-06-01"): RouteRun {
  const startedAt = new Date(`${day}T07:00:00Z`);
  const steps = 100;
  return {
    id,
    startedAt,
    completedAt: new Date(startedAt.getTime() + seconds * 1000),
    distance: 2000,
    duration: seconds,
    avgPace: seconds / 2,
    activityType: "easy",
    points: Array.from({ length: steps + 1 }, (_, i) => {
      const lat = 51.5 + (i / steps) * (2000 / 111_195);
      return {
        lat,
        lon: -0.1,
        rawLat: lat,
        rawLon: -0.1,
        altitude: null,
        speed: null,
        timestamp: startedAt.getTime() + (i / steps) * seconds * 1000,
        accuracy: 5,
      };
    }),
  };
}

const BEST = run("best", 600);
const LAST = run("last", 660, "2026-06-08");
const START = { lat: 51.5, lon: -0.1 };

const args = (over: Partial<UseLiveGhostOfferArgs>): UseLiveGhostOfferArgs => ({
  uid: "u1",
  isPro: true,
  enabled: true,
  warmPoint: null,
  followRun: null,
  ...over,
});
const offerFor = (over: Partial<UseLiveGhostOfferArgs>) =>
  renderHook((props: UseLiveGhostOfferArgs) => useLiveGhostOffer(props), {
    initialProps: args(over),
  });

beforeEach(() => {
  reads.race.mockResolvedValue({ runs: [], known: true });
  reads.band.mockResolvedValue({ runs: [], known: true });
  reads.recent.mockResolvedValue({
    runs: [BEST, LAST] as unknown as TracedRun[],
    known: true,
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the read of recent runs", () => {
  it("is made again when the page moved on before it answered", async () => {
    let answer!: (read: { runs: TracedRun[]; known: boolean }) => void;
    reads.recent.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const { result, rerender } = offerFor({ warmPoint: START });
    // To the treadmill and back, on a slow connection.
    rerender(args({ warmPoint: START, enabled: false }));
    await act(async () => answer({ runs: [], known: true }));
    rerender(args({ warmPoint: START }));
    await waitFor(() => expect(result.current.activeRoute?.times).toBe(2));
    expect(reads.recent).toHaveBeenCalledTimes(2);
  });

  it("is made again after one that failed", async () => {
    reads.recent.mockResolvedValueOnce({ runs: [], known: false });
    const { result, rerender } = offerFor({ warmPoint: START });
    await act(async () => {});
    expect(result.current.activeRoute).toBeNull();
    rerender(args({ warmPoint: START, enabled: false }));
    rerender(args({ warmPoint: START }));
    await waitFor(() => expect(result.current.activeRoute?.times).toBe(2));
  });
});

describe("Run this route again", () => {
  it("races for Pro, from every run on the route", async () => {
    reads.band.mockResolvedValue({ runs: [BEST, LAST], known: true });
    const { result } = offerFor({ followRun: LAST });
    await waitFor(() => expect(result.current.chosenGhost?.id).toBe("best"));
    expect(result.current.racing).toBe(true);
  });

  it("races nothing for a free account, and reads nothing", async () => {
    const { result } = offerFor({ isPro: false, followRun: LAST });
    await act(async () => {});
    // The route is known, so the page can say what Pro would do.
    expect(result.current.activeRoute?.last.id).toBe("last");
    expect(result.current.racing).toBe(false);
    expect(result.current.chosenGhost).toBeNull();
    act(() => result.current.setRacing(true));
    expect(result.current.racing).toBe(false);
    expect(result.current.chosenGhost).toBeNull();
    expect(reads.band).not.toHaveBeenCalled();
    expect(reads.recent).not.toHaveBeenCalled();
  });
});

describe("standing at a familiar start", () => {
  it("offers Pro the route from 60 runs, and races it when asked", async () => {
    const { result } = offerFor({ warmPoint: START });
    await waitFor(() => expect(result.current.activeRoute?.times).toBe(2));
    expect(reads.recent).toHaveBeenCalledExactlyOnceWith("u1", 60);
    expect(result.current.chosenGhost).toBeNull();
    act(() => result.current.setRacing(true));
    expect(result.current.chosenGhost?.id).toBe("best");
  });

  it("finds it for a free account from its last few runs, and never races", async () => {
    const { result } = offerFor({ isPro: false, warmPoint: START });
    await waitFor(() => expect(result.current.activeRoute?.times).toBe(2));
    expect(reads.recent).toHaveBeenCalledExactlyOnceWith("u1", FREE_ROUTE_RUNS);
    act(() => result.current.setRacing(true));
    expect(result.current.chosenGhost).toBeNull();
  });

  it("looks again, further back, when Pro starts with the page open", async () => {
    const { result, rerender } = offerFor({ isPro: false, warmPoint: START });
    await waitFor(() => expect(result.current.activeRoute).not.toBeNull());
    rerender(args({ isPro: true, warmPoint: START }));
    await waitFor(() =>
      expect(reads.recent).toHaveBeenLastCalledWith("u1", 60)
    );
    act(() => result.current.setRacing(true));
    expect(result.current.chosenGhost?.id).toBe("best");
  });
});

describe("a race run before", () => {
  const race = {
    ...run("l25", 600),
    raceEventSpaceId: "london-marathon",
    kmSplitSeconds: [300, 300],
    place: undefined,
    isInvalid: false,
    savedAnyway: false,
    day: "2026-06-01",
  } as unknown as SavedRun;
  const onRaceDay = {
    raceEventSpaceId: "london-marathon",
    raceName: "London Marathon",
  };

  it("is raced for Pro and only named for a free account", async () => {
    reads.race.mockResolvedValue({ runs: [race], known: true });
    const pro = offerFor(onRaceDay);
    await waitFor(() => expect(pro.result.current.raceOffer).not.toBeNull());
    act(() => pro.result.current.setRacing(true));
    expect(pro.result.current.chosenRaceGhost?.id).toBe("l25");

    const free = offerFor({ ...onRaceDay, isPro: false });
    await waitFor(() =>
      expect(free.result.current.raceOffer?.raceName).toBe("London Marathon")
    );
    act(() => free.result.current.setRacing(true));
    expect(free.result.current.chosenRaceGhost).toBeNull();
  });
});
