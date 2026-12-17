/**
 * Home's run card draws a runner at the right, as the lift card draws the
 * session's lead lift: the fast stride for a tempo, intervals or a race,
 * the easy one for the rest.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import RunCTACard from "../RunCTACard";
import type { ScheduledRunDay } from "@/features/program/runScheduler";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import { runStartTarget } from "@/lib/todaySession";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/homeAnalytics", () => ({ track: vi.fn() }));

afterEach(cleanup);

function runDay(templateId: string, type: ScheduledRunDay["type"]) {
  return {
    id: `runday_${templateId}`,
    dayIndex: 2,
    templateId,
    type,
    completed: false,
    status: "planned",
    date: "2026-05-12",
    weekKey: "2026-05-10",
  } as ScheduledRunDay;
}

function runner(container: HTMLElement) {
  return container.querySelector("img");
}

/** The easy stride moves (heroMotion.data.ts): the hero draws its
 *  flipbook, a sheet of the easy runner's frames, in place of the still. */
function flipbook(container: HTMLElement) {
  return container.querySelector<HTMLElement>("[data-hero-motion]");
}

describe("RunCTACard — the runner", () => {
  it("distinguishes Home Start from Resume in the activation path", () => {
    const navigate = vi.fn();
    render(
      <RunCTACard
        unit="km"
        todayRun={null}
        startTarget={runStartTarget(null)}
        navigate={navigate}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(trackHomeEvent).toHaveBeenCalledWith("home_card_tapped", {
      card: "today_run",
      action: "start",
    });
    cleanup();
    vi.mocked(trackHomeEvent).mockClear();
    render(
      <RunCTACard
        unit="km"
        todayRun={null}
        startTarget={runStartTarget(null)}
        navigate={navigate}
        inProgress={{
          sport: "run",
          name: "Free run",
          sets: null,
          elapsedSeconds: 60,
          resumeTarget: "/run?resume=1",
        }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Resume Free run" }));
    expect(trackHomeEvent).toHaveBeenCalledWith("home_card_tapped", {
      card: "today_run",
      action: "resume",
    });
    expect(navigate).toHaveBeenLastCalledWith("/run?resume=1");
  });

  it("uses todayKey for the Train preview deep link", () => {
    const navigate = vi.fn();
    render(
      <RunCTACard
        unit="km"
        todayKey="2026-12-16"
        todayRun={runDay("easy_30", "easy")}
        startTarget={runStartTarget(runDay("easy_30", "easy"))}
        navigate={navigate}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Open Easy 30 in Train" })
    );
    expect(navigate).toHaveBeenCalledWith("/program?tab=run&rday=2026-12-16");
  });

  it("draws the fast stride for a tempo run", () => {
    const { container } = render(
      <RunCTACard
        unit="km"
        todayRun={runDay("tempo_20", "tempo")}
        startTarget={runStartTarget(runDay("tempo_20", "tempo"))}
        navigate={vi.fn()}
      />
    );
    expect(runner(container)?.getAttribute("src")).toMatch(
      /\/form-art\/run-fast\.webp$/
    );
  });

  it("draws the easy stride for an easy run and for a free run", () => {
    const { container } = render(
      <RunCTACard
        unit="km"
        todayRun={runDay("easy_30", "easy")}
        startTarget={runStartTarget(runDay("easy_30", "easy"))}
        navigate={vi.fn()}
      />
    );
    expect(flipbook(container)?.style.backgroundImage).toMatch(
      /\/form-art\/motion\/run-easy\.webp"?\)$/
    );
    cleanup();
    const free = render(
      <RunCTACard
        unit="km"
        todayRun={null}
        startTarget={runStartTarget(null)}
        navigate={vi.fn()}
      />
    );
    expect(flipbook(free.container)?.style.backgroundImage).toMatch(
      /\/form-art\/motion\/run-easy\.webp"?\)$/
    );
  });

  it("keeps the runner from screen readers and in place of the icon tile", () => {
    const { container } = render(
      <RunCTACard
        unit="km"
        todayRun={runDay("easy_30", "easy")}
        startTarget={runStartTarget(runDay("easy_30", "easy"))}
        navigate={vi.fn()}
      />
    );
    expect(flipbook(container)).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("img")).toBeNull();
    // The type's glyph tile is gone: the only drawing is in Start.
    expect(container.querySelectorAll("svg")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Start run" }).querySelector("svg")
    ).not.toBeNull();
    cleanup();
    // The fast stride has no flipbook: its still is decoration too.
    const fast = render(
      <RunCTACard
        unit="km"
        todayRun={runDay("tempo_20", "tempo")}
        startTarget={runStartTarget(runDay("tempo_20", "tempo"))}
        navigate={vi.fn()}
      />
    );
    const image = runner(fast.container)!;
    expect(image).toHaveAttribute("alt", "");
    expect(image).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("img")).toBeNull();
  });
});

/* Deep dive D15: the hero says the rest the run will play, a share of the
   repeat at the runner's own interval pace. */
describe("RunCTACard — an interval session's rest", () => {
  const heroLine = (intervalPaceSPerKm: number | null) => {
    render(
      <RunCTACard
        unit="km"
        todayRun={runDay("4x1k", "intervals")}
        startTarget={runStartTarget(runDay("4x1k", "intervals"))}
        navigate={vi.fn()}
        intervalPaceSPerKm={intervalPaceSPerKm}
      />
    );
    const line = screen.getByText(/easy between$/).textContent;
    cleanup();
    return line;
  };

  it("is the template's 90 seconds without a confirmed pace", () => {
    expect(heroLine(null)).toBe("90 s easy between");
  });

  it("is the runner's own rest at their pace", () => {
    expect(heroLine(397)).toBe("4½ min easy between");
    expect(heroLine(240)).toBe("3 min easy between");
  });
});

describe("RunCTACard — bidirectional readiness strip", () => {
  it("shows leg-day-yesterday readiness and navigates to easierTarget on Go easier today", () => {
    const navigate = vi.fn();
    render(
      <RunCTACard
        unit="km"
        todayRun={runDay("tempo_20", "tempo")}
        startTarget={runStartTarget(runDay("tempo_20", "tempo"))}
        navigate={navigate}
        readiness={{
          today: {
            feel: null,
            setFeel: vi.fn(),
            readiness: {
              word: "Steady",
              line: "Leg day yesterday, before today’s hard run",
              reasons: [
                {
                  kind: "leg_day_yesterday",
                  weight: "mild",
                  text: "Leg day yesterday, before today’s hard run",
                },
              ],
              offerEasier: true,
            },
          },
          easierTarget: "/run?easier=1",
          easierSummary: "swap to an easy run",
        }}
      />
    );
    expect(screen.getByText("Steady")).toBeInTheDocument();
    expect(
      screen.getByText(/Leg day yesterday, before today’s hard run/)
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Go easier today · swap to an easy run",
      })
    );
    expect(navigate).toHaveBeenCalledWith("/run?easier=1");
  });
});
