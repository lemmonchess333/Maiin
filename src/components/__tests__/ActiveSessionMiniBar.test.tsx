import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mockInFlight = vi.hoisted(() => ({
  drafts: [] as unknown[],
  run: null as { accumulatedSeconds: number; phase?: string } | null,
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
    expect(screen.getByText("13 min")).toBeInTheDocument();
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

  it("shows a resume bar for an active programme workout draft", () => {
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
    expect(screen.getByText("2 sets · 20 min")).toBeInTheDocument();
  });
});
