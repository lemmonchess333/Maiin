import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import RacePredictionsCard from "../RacePredictionsCard";
import { finishTimeLabel } from "@/lib/runLabels";
import { predictRaceTimeS } from "@/lib/runPaces";

/* Pins the Analytics race-predictions surface: with a benchmark Pro's four
 * distances, and a free account's 5K, render finish times from the SAME Riegel engine the planner
 * uses; without one the card is the designed cold-start state (how-to
 * paths + settings deep-link), never a blank. */

const mockUseAuth = vi.fn();
vi.mock("@/lib/auth", () => ({
  useAuth: () => mockUseAuth(),
  useUid: () => mockUseAuth().user?.uid ?? null,
  useUidForStorageKey: () => "u1",
}));

const track = vi.fn();
vi.mock("@/lib/paywallAnalytics", () => ({
  track: (...args: unknown[]) => track(...args),
}));

const canSell = vi.fn(() => true);
vi.mock("@/lib/purchaseProvider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/purchaseProvider")>()),
  canSellInThisBuild: () => canSell(),
}));

function renderCard(
  runFitness: unknown,
  profile: Record<string, unknown> = { subscriptionTier: "pro" }
) {
  mockUseAuth.mockReturnValue({ profile: { runFitness, ...profile } });
  return render(
    <MemoryRouter>
      <RacePredictionsCard />
    </MemoryRouter>
  );
}

afterEach(() => {
  mockUseAuth.mockReset();
  track.mockReset();
});

describe("finishTimeLabel", () => {
  it("formats sub-hour as m:ss and over-hour as h:mm:ss", () => {
    expect(finishTimeLabel(1500)).toBe("25:00");
    expect(finishTimeLabel(3661)).toBe("1:01:01");
    expect(finishTimeLabel(0)).toBe("--:--");
  });
});

describe("RacePredictionsCard", () => {
  const benchmark = { distanceM: 5000, timeS: 1500 }; // 25:00 5K

  it("renders all four of Pro's distances from the shared engine", () => {
    renderCard({
      benchmark,
      vdot: null,
      source: "derived",
      updatedAt: "2026-07-04T00:00:00Z",
    });
    expect(screen.getByText("Race predictions")).toBeInTheDocument();
    for (const label of ["5K", "10K", "Half", "Marathon"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    // 5K = the benchmark itself (also echoed in the provenance line).
    expect(screen.getAllByText("25:00").length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText(finishTimeLabel(predictRaceTimeS(benchmark, 42195)))
    ).toBeInTheDocument();
  });

  it("shows benchmark provenance and the today-snapshot carve-out", () => {
    renderCard({
      benchmark,
      vdot: null,
      source: "derived",
      updatedAt: "2026-07-04T00:00:00Z",
    });
    expect(
      screen.getByText(/from a race or time trial you ran/)
    ).toBeInTheDocument();
    expect(screen.getByText(/^As of today\.$/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Update" })).toHaveAttribute(
      "href",
      "/settings/run-plan"
    );
  });

  /* Pgm8 R1: a benchmark derived from a tempo stores no race result, only
     the VDOT the tempo implies, and the card predicts from that. */
  it("predicts from a tempo's VDOT, naming no race it never was", () => {
    renderCard({
      benchmark: null,
      vdot: 41.4,
      source: "derived",
      updatedAt: "2026-10-11T00:00:00Z",
    });
    expect(screen.getByText("Marathon")).toBeInTheDocument();
    expect(
      screen.getByText(/Based on your current fitness level/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/from a race or time trial/)).toBeNull();
  });

  it("cold start renders the how-to-get-predictions explainer with a settings deep-link", () => {
    renderCard(null);
    expect(
      screen.getByRole("heading", { name: "Race predictions" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Record a race, time trial or tempo run outdoors/)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /enter a recent race time/i })
    ).toHaveAttribute("href", "/settings/run-plan");
    expect(
      screen.queryByRole("button", { name: /Splits & fuelling/i })
    ).toBeNull();
  });

  it("offers Splits & fuelling directly from race predictions", () => {
    renderCard({
      benchmark,
      vdot: null,
      source: "derived",
      updatedAt: "2026-07-04T00:00:00Z",
    });
    expect(
      screen.getByRole("button", { name: /Splits & fuelling/i })
    ).toBeInTheDocument();
  });

  describe("for a free account", () => {
    const fitness = {
      benchmark,
      vdot: null,
      source: "derived",
      updatedAt: "2026-07-04T00:00:00Z",
    };
    const free = { subscriptionTier: "free" };

    it("gives the 5K, and names the other three without their times", () => {
      const { container } = renderCard(fitness, free);
      const list = container.querySelector("dl")!;
      expect(within(list).getByText("5K")).toBeInTheDocument();
      expect(within(list).getByText("25:00")).toBeInTheDocument();
      expect(within(list).getAllByRole("term")).toHaveLength(1);
      const lock = screen.getByRole("link", { name: /Pro/ });
      expect(lock).toHaveTextContent(/10K Pro Half Pro Marathon Pro/);
      // Nowhere in the markup, so nothing to uncover.
      for (const metres of [10000, 21097.5, 42195])
        expect(container.innerHTML).not.toContain(
          finishTimeLabel(predictRaceTimeS(benchmark, metres))
        );
      expect(container.innerHTML).not.toMatch(/Durability/);
    });

    it("opens the offer on the times, and counts the tap", () => {
      renderCard(fitness, free);
      const lock = screen.getByRole("link", { name: /Pro/ });
      expect(lock).toHaveAttribute("href", "/upgrade?from=race_times");
      expect(lock).toHaveTextContent("Try Pro free");
      fireEvent.click(lock);
      expect(track).toHaveBeenCalledWith("paywall_cta_clicked", {
        source: "race_times",
      });
    });

    it("says See Pro to someone who has had the trial", () => {
      renderCard(fitness, { ...free, hasUsedTrial: true });
      expect(screen.getByRole("link", { name: /Pro/ })).toHaveTextContent(
        /See Pro$/
      );
    });

    it("promises no trial in a build that cannot sell one", () => {
      canSell.mockReturnValueOnce(false);
      renderCard(fitness, free);
      expect(screen.getByRole("link", { name: /Pro/ })).toHaveTextContent(
        /See Pro$/
      );
    });

    it("opens the pacing sheet on the 5K, whatever race they train for", async () => {
      renderCard(fitness, { ...free, raceGoal: { distance: "half" } });
      fireEvent.click(
        screen.getByRole("button", { name: /Splits & fuelling/i })
      );
      const target = await screen.findByRole("region", {
        name: "Target finish time",
      });
      expect(target).toHaveTextContent("25:00");
      expect(document.body.innerHTML).not.toContain(
        finishTimeLabel(predictRaceTimeS(benchmark, 21097.5))
      );
    });

    it("locks nothing before there is a prediction to lock", () => {
      renderCard(null, free);
      expect(screen.queryByRole("link", { name: /Pro/ })).toBeNull();
    });
  });
});
