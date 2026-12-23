/**
 * The flight a run's finish opens on: who sees it, how it is left, and that
 * the finish under it is whole whichever way it goes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { GPSPoint } from "@/lib/gps";
import type { PrivacyZone } from "@/lib/privacyZones";
import { FINISH_FLIGHT_WAIT_MS } from "@/lib/finishFlight";
import { restoreRealTimers } from "@/test/fakeTimers";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "runner" } },
}));

const h = vi.hoisted(() => ({
  zones: [] as PrivacyZone[],
  zonesLoading: false,
  zonesError: false,
  online: true,
  reduced: false,
  modal: null as Record<string, unknown> | null,
  modalThrows: false,
  save: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "runner" },
    profile: { displayName: "Runner" },
  }),
  useUid: () => "runner",
  useUidForStorageKey: () => "runner",
}));
vi.mock("@/hooks/usePrivacyZones", () => ({
  usePrivacyZones: () => ({
    zones: h.zones,
    loading: h.zonesLoading,
    error: h.zonesError,
    refresh: vi.fn(),
    confirmZones: () => Promise.resolve(h.zones),
  }),
}));
vi.mock("@/features/program/useProgram", () => ({
  useProgram: () => ({
    markManualComplete: vi.fn(),
    skipRunDay: vi.fn(),
    programState: { runDays: [] },
  }),
}));
vi.mock("@/hooks/usePaceInsight", () => ({
  usePaceInsightFromRuns: () => ({
    insight: null,
    accept: vi.fn(),
    dismiss: vi.fn(),
  }),
}));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));
vi.mock("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => ({ isOnline: h.online }),
}));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => h.reduced,
}));
vi.mock("@/hooks/useShoes", () => ({
  useShoes: () => ({ updateMileage: vi.fn(), defaultShoe: null }),
}));
vi.mock("@/hooks/useWeekPulse", () => ({ useWeekPulse: () => null }));
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({ streakWithDay: () => null }),
}));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/runCompletion", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  completeRun: (...args: unknown[]) => h.save(...args),
}));
vi.mock("@/components/run/RunMapLazy", () => ({
  default: () => <div data-testid="mock-run-map" />,
}));
vi.mock("@/components/analytics/ElevationProfile", () => ({
  default: () => null,
}));
vi.mock("@/components/run/RunFlyoverModal", () => ({
  default: (props: Record<string, unknown>) => {
    if (h.modalThrows) throw new Error("no map");
    h.modal = props;
    return <div data-testid="flight-map" />;
  },
}));
vi.mock("@/components/share/ShareCardSheet", () => ({ default: () => null }));
vi.mock("@/components/social/CircleShareSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/workout/CompletionExtras", () => ({
  default: () => null,
}));
vi.mock("@/components/run/PaceInsightCard", () => ({ default: () => null }));
vi.mock("@/components/WeekPulseView", () => ({ default: () => null }));
vi.mock("@/components/social/SavedSessionKudos", () => ({
  default: () => null,
}));

import RunSummary from "../RunSummary";

/** 2.6 km north, about 44 m every 10 s, ending now. */
function trace(): GPSPoint[] {
  const start = Date.now() - 600_000;
  return Array.from({ length: 60 }, (_, i) => {
    const lat = 51.5 + i * 0.0004;
    return {
      lat,
      lon: -0.1,
      rawLat: lat,
      rawLon: -0.1,
      altitude: 20,
      accuracy: 5,
      timestamp: start + i * 10_000,
      speed: 4.4,
    };
  });
}

function finishARun(over: Record<string, unknown> = {}) {
  return render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/run-summary",
          state: {
            distance: 2600,
            elapsed: 590,
            points: trace(),
            splits: [],
            elevationGain: 24,
            finishedAt: Date.now(),
            runConfig: { activityType: "easy", mode: "free" },
            ...over,
          },
        },
      ]}
    >
      <Routes>
        <Route path="/run-summary" element={<RunSummary />} />
      </Routes>
    </MemoryRouter>
  );
}

const finishProps = () =>
  h.modal?.finish as { onReady: () => void; onSave: () => void };
const waiting = () => screen.queryByTestId("finish-flight");
const flying = () => screen.queryByTestId("flight-map");

beforeEach(() => {
  sessionStorage.clear();
  Object.assign(h, {
    zones: [],
    zonesLoading: false,
    zonesError: false,
    online: true,
    reduced: false,
    modal: null,
    modalThrows: false,
  });
  h.save.mockReset();
});

afterEach(async () => {
  cleanup();
  await restoreRealTimers();
  vi.restoreAllMocks();
});

describe("the run's finish opens on its flight", () => {
  it("flies the route, then shows the finish with its own map", async () => {
    finishARun();
    expect(await screen.findByTestId("flight-map")).toBeInTheDocument();
    expect(h.modal).toMatchObject({ distanceM: 2600, durationSec: 590 });
    // One map at a time: the finish's own comes in as the flight leaves.
    expect(screen.queryByTestId("mock-run-map")).toBeNull();

    act(() => finishProps().onReady());
    act(() => (h.modal?.onClose as () => void)());
    expect(flying()).toBeNull();
    expect(screen.getByTestId("mock-run-map")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Save run" })
    ).toBeInTheDocument();
  });

  it("saves the run from the flight's own button", async () => {
    h.save.mockReturnValue({ runId: "run-1", resumed: false, share: null });
    finishARun();
    await screen.findByTestId("flight-map");
    act(() => finishProps().onSave());
    expect(flying()).toBeNull();
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
  });

  it("flies a run once: a reload opens on the finish", async () => {
    const finishedAt = Date.now();
    const first = finishARun({ finishedAt });
    await screen.findByTestId("flight-map");
    first.unmount();
    finishARun({ finishedAt });
    expect(flying()).toBeNull();
    expect(waiting()).toBeNull();
    expect(screen.getByTestId("mock-run-map")).toBeInTheDocument();
  });

  it.each<[string, () => Record<string, unknown> | void]>([
    [
      "with no signal",
      () => {
        h.online = false;
      },
    ],
    [
      "under Reduce Motion",
      () => {
        h.reduced = true;
      },
    ],
    [
      "for a treadmill run",
      () => ({ runConfig: { activityType: "treadmill", mode: "free" } }),
    ],
    ["for a run come back to", () => ({ finishedAt: undefined })],
    [
      "when the private places could not be read",
      () => {
        h.zonesError = true;
      },
    ],
    [
      "when most of the route is private",
      () => {
        h.zones = [
          { id: "z", name: "Home", lat: 51.5, lon: -0.1, radiusMeters: 2_000 },
        ];
      },
    ],
  ])("opens on the finish %s", (_, arrange) => {
    const over = arrange();
    finishARun(over ?? {});
    expect(flying()).toBeNull();
    expect(waiting()).toBeNull();
    expect(screen.getByRole("button", { name: /^Save/ })).toBeInTheDocument();
  });

  it("holds the route back until the private places are known", async () => {
    h.zonesLoading = true;
    const view = finishARun();
    expect(waiting()).toBeInTheDocument();
    expect(flying()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(waiting()).toBeNull();
    view.unmount();
  });

  it("gives way to the finish when the map is not ready in time", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    h.zonesLoading = true;
    finishARun();
    expect(waiting()).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(FINISH_FLIGHT_WAIT_MS);
    });
    expect(waiting()).toBeNull();
    expect(screen.getByRole("button", { name: "Save run" })).toBeEnabled();
  });

  it("gives way to the finish when the flight cannot be drawn", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.modalThrows = true;
    finishARun();
    expect(await screen.findByTestId("mock-run-map")).toBeInTheDocument();
    expect(waiting()).toBeNull();
  });
});
