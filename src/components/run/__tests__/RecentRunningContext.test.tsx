import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import RecentRunningContext from "../RecentRunningContext";
import PurposeDisclosure from "@/components/ui/PurposeDisclosure";
import type { RunSummaryItem } from "@/hooks/useRunningStats";

const state = vi.hoisted(() => ({
  runs: [] as RunSummaryItem[],
  loading: true,
  failed: false,
  refresh: vi.fn(),
}));
vi.mock("@/hooks/useRunningStats", () => ({ useRunningStats: () => state }));

describe("recent running evidence states", () => {
  /* Both tests drive the same hoisted `state` object, and each walks it
     through several values — so the starting point has to be restored,
     not assumed. It was not: the second test sets `loading = false` and
     puts back only `runs`, so the first test's opening assertion (the
     LOADING copy) holds purely because it happens to run first.

     Found with `--sequence.shuffle`, which fails this file on 1 of 5
     seeds. Restoring every field rather than the one that bit: a partial
     reset is the thing that produced this. */
  beforeEach(() => {
    state.runs = [];
    state.loading = true;
    state.failed = false;
    state.refresh.mockClear();
  });

  it("keeps loading, unavailable and empty distinct, with retry", () => {
    const view = render(<RecentRunningContext />);
    fireEvent.click(screen.getByText("Recent running"));
    expect(screen.getByText("Loading your recent runs…")).toBeVisible();
    state.loading = false;
    state.failed = true;
    view.rerender(<RecentRunningContext />);
    expect(
      screen.getByText(/has not been treated as zero training/)
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(state.refresh).toHaveBeenCalledOnce();
    state.failed = false;
    view.rerender(<RecentRunningContext />);
    expect(screen.getByText(/No eligible runs are recorded/)).toBeVisible();
    expect(screen.queryByText(/min in a week/)).not.toBeInTheDocument();
  });
  it("copies recorded evidence only after an explicit tap", () => {
    state.loading = false;
    state.failed = false;
    state.runs = [
      {
        id: "recorded",
        completedAt: new Date(),
        duration: 1800,
        distance: 5000,
        avgPace: 360,
        elevationGain: 0,
        calories: 0,
        activityType: "manual",
        relativeEffort: null,
      },
    ];
    const onUse = vi.fn();
    render(<RecentRunningContext onUse={onUse} />);
    fireEvent.click(screen.getByText("Recent running"));
    expect(onUse).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Use these numbers in my draft" })
    );
    expect(onUse).toHaveBeenCalledWith(
      expect.objectContaining({
        weeklyMinutes: 30,
        longestRunMinutes: 30,
        longestRunKm: 5,
        source: "recorded",
      })
    );
  });
});

describe("recent running's disclosure", () => {
  /* Its summary is a flex row, which loses the browser's own triangle, so
     closed it read as a heading with nothing under it. It carries the
     marker "Why this run" and "The weeks ahead" carry. */
  const marker = (summary: Element | null) =>
    (summary?.className ?? "")
      .split(/\s+/)
      .filter((name) => /(^|:)before:content-/.test(name))
      .sort();

  it("shows the house +/− marker", () => {
    render(<RecentRunningContext />);
    const own = marker(screen.getByText("Recent running").closest("summary"));
    render(
      <PurposeDisclosure label="Why this run">Easy day.</PurposeDisclosure>
    );
    const house = marker(screen.getByText("Why this run").closest("summary"));
    expect(own.length).toBeGreaterThan(0);
    expect(own).toEqual(house);
  });
});
