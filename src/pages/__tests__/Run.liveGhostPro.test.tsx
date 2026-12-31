/**
 * Racing a past run live is Pro (owner, 31 December 2026), through the real
 * Run page with the real GPS hook and run timer: a free account on a route
 * it has run before reads one line, starts its run all the same, and sees no
 * gap while it runs. A route loaded with times of its own is the same race,
 * so its gap is held back too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { restoreRealTimers } from "@/test/fakeTimers";
import { DEFAULT_CONFIG } from "@/components/run/runConfigDefaults";
import type { RouteRun } from "@/lib/runGhost";
import Run from "../Run";

const UID = "live-ghost-test";
const T0 = Date.parse("2026-10-04T08:00:00Z");

const h = vi.hoisted(() => ({
  isPro: false,
  recent: [] as unknown[],
  watches: [] as { onFix: PositionCallback; cleared: boolean }[],
}));

vi.mock("@/lib/locationSource", () => ({
  getLocationSource: () => ({
    getCurrent: () => {},
    watch: (_options: PositionOptions, onFix: PositionCallback) => {
      const watch = { onFix, cleared: false };
      h.watches.push(watch);
      return {
        clear: () => {
          watch.cleared = true;
        },
      };
    },
  }),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: UID },
    profile: {
      uid: UID,
      runMode: "freeform",
      coachVoice: "phone",
      hasUsedTrial: true,
      ...(h.isPro ? { subscriptionTier: "pro" } : {}),
    },
  }),
  useUidForStorageKey: () => UID,
  useUid: () => UID,
}));
vi.mock("@/lib/firebase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/firebase")>()),
  auth: { currentUser: { uid: "live-ghost-test" } },
}));
vi.mock("@/lib/savedRuns", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/savedRuns")>()),
  readRunTraces: vi.fn(async () => ({ runs: [], known: true })),
  readRecentRunTraces: vi.fn(async () => ({ runs: h.recent, known: true })),
}));
vi.mock("@/features/program/useProgram", () => ({
  useProgram: () => ({ programState: null, loading: false }),
}));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));
vi.mock("@/lib/weather", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/weather")>()),
  getCurrentWeather: vi.fn(async () => null),
}));
vi.mock("@/components/run/ShoeSelector", () => ({ default: () => null }));
vi.mock("@/components/run/RouteSetupSection", () => ({ default: () => null }));
vi.mock("@/components/run/RunMapLazy", () => ({ default: () => null }));
vi.mock("@/components/run/RunBottomSheet", () => ({
  default: () => <p>Running</p>,
}));
vi.mock("@/hooks/useLastRunType", () => ({ useLastRunType: () => null }));
vi.mock("@/hooks/useRunMotion", () => ({ useRunMotion: () => null }));
vi.mock("@/hooks/useWakeLock", () => ({
  useWakeLock: () => ({ request: vi.fn(), release: vi.fn() }),
}));
vi.mock("@/hooks/useHeartRate", () => ({
  useHeartRate: () => ({ bpm: null }),
}));
// The full setup, which a loaded route opens: what it draws for the route,
// and a Start.
vi.mock("@/components/run/RunSetupModal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/run/RunSetupModal")>()),
  default: ({
    onStart,
    routeSection,
  }: {
    onStart: (config: unknown) => void;
    routeSection?: import("react").ReactNode;
  }) => (
    <>
      {routeSection}
      <button onClick={() => onStart({ ...DEFAULT_CONFIG, place: "outdoor" })}>
        Start run
      </button>
    </>
  ),
}));

const M_PER_DEG = (6371000 * Math.PI) / 180;
const north = (metres: number) => 51.5 + metres / M_PER_DEG;

/** 1 km due north in 5 minutes, a point every 10 m. */
const PAST: RouteRun = {
  id: "past",
  startedAt: new Date(T0 - 7 * 86_400_000),
  completedAt: new Date(T0 - 7 * 86_400_000 + 300_000),
  distance: 1000,
  duration: 300,
  avgPace: 300,
  activityType: "easy",
  points: Array.from({ length: 101 }, (_, i) => ({
    lat: north(i * 10),
    lon: -0.12,
    rawLat: north(i * 10),
    rawLon: -0.12,
    altitude: null,
    speed: null,
    accuracy: 5,
    timestamp: T0 - 7 * 86_400_000 + i * 3000,
  })),
};

function deliver(metres: number, takenAt: number) {
  act(() => {
    for (const w of h.watches)
      if (!w.cleared)
        w.onFix({
          coords: {
            latitude: north(metres),
            longitude: -0.12,
            accuracy: 5,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: 4,
          },
          timestamp: takenAt,
        } as GeolocationPosition);
  });
}

/** Open Run on a route, start it, and run 200 m of it in 50 seconds, ten
 *  seconds up on the past run. */
async function runRoute(state: Record<string, unknown>) {
  render(
    <MemoryRouter initialEntries={[{ pathname: "/run", state }]}>
      <Routes>
        <Route path="/run" element={<Run />} />
        <Route path="/upgrade" element={<p>Pro offer</p>} />
      </Routes>
    </MemoryRouter>
  );
  await act(async () => {});
  deliver(0, T0);
  return {
    start: async () => {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Start run" }));
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Start now" }));
      });
      for (let s = 5; s <= 50; s += 5) {
        await act(async () => {
          vi.advanceTimersByTime(5000);
        });
        deliver(s * 4, T0 + s * 1000);
      }
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByText("Running")).toBeInTheDocument();
    },
  };
}

const gap = () =>
  screen.queryByRole("img", { name: /ahead of|behind|^level with/i });
const FOLLOW = { followRoute: PAST.points, followRun: PAST };

beforeEach(() => {
  localStorage.clear();
  h.recent = [];
  h.watches.length = 0;
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "Date",
    ],
  });
  vi.setSystemTime(T0);
  Object.defineProperty(navigator, "geolocation", {
    value: {},
    configurable: true,
  });
  Object.defineProperty(navigator, "permissions", {
    value: {
      query: async () => ({
        state: "granted",
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    },
    configurable: true,
  });
});
afterEach(async () => {
  await restoreRealTimers();
  cleanup();
  localStorage.clear();
});

describe("racing a past run live", { timeout: 30_000 }, () => {
  it("a start cancelled takes back the route it raced, and the run's own card is there", async () => {
    h.isPro = true;
    h.recent = [
      PAST,
      { ...PAST, id: "older", startedAt: new Date(T0 - 9 * 86_400_000) },
    ];
    await runRoute({});
    await act(async () => {});
    fireEvent.click(screen.getByRole("switch", { name: /^Race/ }));
    const before = screen.getAllByRole("button").map((b) => b.textContent);
    // Long enough stood there that the start waits for a new fix.
    await act(async () => {
      vi.advanceTimersByTime(120_000);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Start/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start now" }));
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(
      before
    );
  });

  it("with Pro, races it from Run this route again", async () => {
    h.isPro = true;
    const run = await runRoute(FOLLOW);
    expect(
      screen.getByRole("switch", { name: "Race last time" })
    ).toBeChecked();
    expect(screen.queryByRole("note")).toBeNull();
    await run.start();
    expect(gap()).toHaveAccessibleName(/ahead of/);
  });

  it("without it, says so in one line, and the run starts with no gap", async () => {
    h.isPro = false;
    const run = await runRoute(FOLLOW);
    expect(screen.getByRole("note")).toHaveTextContent(
      "You’ve run this route before. Race your best live with Pro"
    );
    expect(screen.queryByRole("switch", { name: /^Race/ })).toBeNull();
    await run.start();
    expect(gap()).toBeNull();
  });

  it("the line, once put away, stays away", async () => {
    h.isPro = false;
    await runRoute(FOLLOW);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("note")).toBeNull();
    cleanup();
    await runRoute(FOLLOW);
    expect(screen.getByRole("button", { name: "Start run" })).toBeVisible();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it.each([
    [true, "shows"],
    [false, "holds back"],
  ])(
    "a loaded route with times of its own (Pro %s) %s the gap",
    async (pro) => {
      h.isPro = pro;
      const run = await runRoute({ followRoute: PAST.points });
      await run.start();
      if (pro) expect(gap()).not.toBeNull();
      else expect(gap()).toBeNull();
    }
  );
});
