import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mockInFlight = vi.hoisted(() => ({
  drafts: [] as unknown[],
  run: null as {
    accumulatedSeconds: number;
    phase?: "active" | "paused" | "finished";
    isRunning?: boolean;
    lastWriteAt?: number;
    config?: { target?: { type: string; value?: number } };
  } | null,
  routines: new Map(),
  refresh: vi.fn(),
}));

vi.mock("@/hooks/useSessionsInFlight", () => ({
  useSessionsInFlight: () => mockInFlight,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import ActiveSessionMiniBar from "../ActiveSessionMiniBar";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  mockInFlight.drafts = [];
  mockInFlight.run = null;
  mockInFlight.routines = new Map();
});

describe("ActiveSessionMiniBar", () => {
  it("shows a resume bar for an active run on non-session tabs", () => {
    mockInFlight.run = { accumulatedSeconds: 780 };
    render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/food" />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: /Run in progress/i });
    expect(link).toHaveAttribute("href", "/run?resume=1");
    expect(link).toHaveTextContent("Run in progress13:00Resume");
  });

  it("ticks live every second for a running session and updates time-target progress hairline", () => {
    vi.useFakeTimers();
    const start = new Date("2026-12-07T10:00:00Z").getTime();
    vi.setSystemTime(start + 5000);
    mockInFlight.run = {
      accumulatedSeconds: 600,
      phase: "active",
      isRunning: true,
      lastWriteAt: start,
      config: { target: { type: "time", value: 1200 } },
    };

    render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/food" />
      </MemoryRouter>
    );

    expect(screen.getByTestId("mini-bar-detail")).toHaveTextContent("10:05");
    // Still going: a look at it, not a way to start it again.
    expect(screen.getByRole("link")).toHaveTextContent("View");
    expect(screen.getByTestId("mini-bar-live")).toBeInTheDocument();
    expect(
      screen.getByTestId("mini-bar-progress").firstElementChild
    ).toHaveStyle({ width: "50%" });

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId("mini-bar-detail")).toHaveTextContent("10:08");
  });

  it("freezes elapsed time and labels a paused run honestly", () => {
    vi.useFakeTimers();
    const start = new Date("2026-12-07T10:00:00Z").getTime();
    vi.setSystemTime(start + 60_000);
    mockInFlight.run = {
      accumulatedSeconds: 780,
      phase: "paused",
      isRunning: false,
      lastWriteAt: start,
    };

    render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/food" />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("link", { name: /Run paused/i })
    ).toBeInTheDocument();
    expect(screen.getByTestId("mini-bar-detail")).toHaveTextContent("13:00");
    expect(screen.getByRole("link")).toHaveTextContent("Resume");
    expect(screen.queryByTestId("mini-bar-live")).toBeNull();
  });

  it("says a finished run is not saved, and goes to save it, before any workout", () => {
    mockInFlight.run = {
      accumulatedSeconds: 1700,
      phase: "finished",
      isRunning: false,
      lastWriteAt: 1,
    };
    mockInFlight.drafts = [
      {
        identity: "programme|0|1|Upper A|",
        dayIndex: 1,
        elapsedSeconds: 60,
        savedAt: 2,
        prescription: { dayName: "Upper A", exercises: [] },
        setLogs: [],
      },
    ];
    render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/food" />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: /Run finished/ });
    expect(link).toHaveAttribute("href", "/run-summary");
    expect(link).toHaveTextContent("28:20 · not saved");
    expect(link).toHaveTextContent("Review & save");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("stays hidden on Home and Train where the full in-progress strip renders", () => {
    mockInFlight.run = { accumulatedSeconds: 300 };
    const { rerender } = render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/" />
      </MemoryRouter>
    );
    expect(screen.queryByRole("link")).toBeNull();

    rerender(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/program" />
      </MemoryRouter>
    );
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows a resume bar with set-completion hairline for an active programme workout draft", () => {
    mockInFlight.drafts = [
      {
        identity: "programme|0|1|Upper A|",
        dayIndex: 1,
        elapsedSeconds: 1200,
        savedAt: 1000,
        prescription: { dayName: "Upper A", exercises: [] },
        setLogs: [
          [
            { reps: 8, weight: 60, completed: true, type: "working" },
            { reps: 8, weight: 60, completed: true, type: "working" },
            { reps: 8, weight: 60, completed: false, type: "working" },
            { reps: 8, weight: 60, completed: false, type: "working" },
          ],
        ],
      },
    ];
    render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/history" />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: /Upper A/i });
    expect(link).toHaveAttribute("href", "/program?day=1&resume=1");
    expect(screen.getByText("2/4 sets · 20:00")).toBeInTheDocument();
    expect(
      screen.getByTestId("mini-bar-progress").firstElementChild
    ).toHaveStyle({ width: "50%" });
  });

  it("reserves --mini-bar-height while visible and sits 8px above the tab bar", () => {
    mockInFlight.run = { accumulatedSeconds: 120 };
    const { container, unmount } = render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/food" />
      </MemoryRouter>
    );
    expect(
      document.documentElement.style.getPropertyValue("--mini-bar-height")
    ).toBe("70px");
    expect(
      container.querySelector("a")!.parentElement!.parentElement
    ).toHaveStyle({
      marginBottom: "calc(var(--tab-bar-height) + var(--safe-bottom) + 8px)",
    });
    unmount();
    expect(
      document.documentElement.style.getPropertyValue("--mini-bar-height")
    ).toBe("");
  });
});
