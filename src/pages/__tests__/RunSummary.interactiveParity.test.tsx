import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { GPSPoint } from "@/lib/gps";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "runner" } },
}));

const h = vi.hoisted(() => ({
  privacyZones: [] as { id: string; lat: number; lng: number; radiusM: number }[],
  privacyLoading: false,
  privacyError: false,
  mapProps: null as Record<string, unknown> | null,
  flyoverProps: null as Record<string, unknown> | null,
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
    zones: h.privacyZones,
    loading: h.privacyLoading,
    error: h.privacyError,
    refresh: vi.fn(),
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
  useOnlineStatus: () => ({ isOnline: true }),
}));
vi.mock("@/hooks/useShoes", () => ({
  useShoes: () => ({ updateMileage: vi.fn(), defaultShoe: null }),
}));
vi.mock("@/hooks/useWeekPulse", () => ({ useWeekPulse: () => null }));
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({ streakWithDay: () => null }),
}));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/components/run/RunMapLazy", () => ({
  default: (props: Record<string, unknown>) => {
    h.mapProps = props;
    return <div data-testid="mock-run-map" />;
  },
}));
vi.mock("@/components/analytics/ElevationProfile", () => ({
  default: (props: {
    points: GPSPoint[];
    onScrubPoint?: (point: GPSPoint | null) => void;
  }) => (
    <button
      type="button"
      data-testid="mock-elevation-scrub"
      onClick={() => props.onScrubPoint?.(props.points[1] ?? null)}
    >
      Scrub elevation
    </button>
  ),
}));
vi.mock("@/components/run/RunFlyoverModal", () => ({
  default: (props: Record<string, unknown>) => {
    h.flyoverProps = props;
    return (
      <div data-testid="mock-flyover-modal">
        <button
          type="button"
          onClick={() => (props.onClose as () => void)()}
        >
          Close flyover
        </button>
      </div>
    );
  },
}));
vi.mock("@/components/share/ShareCardSheet", () => ({
  default: () => null,
  ShareCardSheet: () => null,
}));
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

/** ~2.6 km continuous GPS trace (~44 m every 10 s) so km 1 and km 2 splits map cleanly. */
function makeTrace(): GPSPoint[] {
  const startTs = 1_760_000_000_000;
  return Array.from({ length: 60 }, (_, i) => {
    const lat = 51.5 + i * 0.0004;
    const lon = -0.1;
    return {
      lat,
      lon,
      rawLat: lat,
      rawLon: lon,
      altitude: 20 + i * 0.4,
      accuracy: 5,
      timestamp: startTs + i * 10_000,
      speed: 4.4,
    };
  });
}

function renderSummary() {
  const points = makeTrace();
  return render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/run-summary",
          state: {
            distance: 2600,
            elapsed: 590,
            points,
            splits: [
              { km: 1, time: 230, paceSeconds: 230, elevationGain: 4, elevationLoss: 0 },
              { km: 2, time: 225, paceSeconds: 225, elevationGain: 6, elevationLoss: 0 },
            ],
            elevationGain: 24,
            runConfig: { activityType: "easy", mode: "free" },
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

beforeEach(() => {
  h.privacyZones = [];
  h.privacyLoading = false;
  h.privacyError = false;
  h.mapProps = null;
  h.flyoverProps = null;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RunSummary finish-line interactive parity", () => {
  it("opens RunFlyoverModal with privacy-safe points and hides 3D Flyover while privacy zones are unresolved", async () => {
    h.privacyLoading = true;
    const { unmount } = renderSummary();
    expect(screen.queryByRole("button", { name: /3D Flyover/i })).toBeNull();
    unmount();

    h.privacyLoading = false;
    renderSummary();
    const flyoverBtn = screen.getByRole("button", { name: /3D Flyover/i });
    fireEvent.click(flyoverBtn);

    expect(await screen.findByTestId("mock-flyover-modal")).toBeInTheDocument();
    expect(Array.isArray(h.flyoverProps?.points)).toBe(true);
    const pts = h.flyoverProps?.points as GPSPoint[];
    expect(pts.length).toBeGreaterThan(2);
    expect(pts.length).toBeLessThan(60);

    fireEvent.click(screen.getByRole("button", { name: "Close flyover" }));
    await waitFor(() => {
      expect(screen.queryByTestId("mock-flyover-modal")).toBeNull();
    });
  });

  it("highlights a tapped split on RunMap with coral tone and clears via the map pill", () => {
    renderSummary();
    expect(h.mapProps?.highlight).toBeNull();
    expect(screen.queryByTestId("run-summary-map-split-pill")).toBeNull();

    const splitRow = screen.getByRole("rowheader", { name: /^1\b/ });
    fireEvent.click(splitRow);

    expect(h.mapProps?.highlight).toBeTruthy();
    expect(h.mapProps?.highlightTone).toBe("running");
    expect(h.mapProps?.fitHighlight).toBe(true);

    const pill = screen.getByTestId("run-summary-map-split-pill");
    expect(pill).toHaveTextContent("Km 1");
    fireEvent.click(pill);
    expect(h.mapProps?.highlight).toBeNull();
    expect(screen.queryByTestId("run-summary-map-split-pill")).toBeNull();
  });

  it("forwards ElevationProfile scrub points into RunMap focusPoint", () => {
    renderSummary();
    expect(h.mapProps?.focusPoint).toBeNull();

    fireEvent.click(screen.getByTestId("mock-elevation-scrub"));
    expect(h.mapProps?.focusPoint).toMatchObject({
      lat: 51.5 + 0.0004,
      lon: -0.1,
    });
  });
});
