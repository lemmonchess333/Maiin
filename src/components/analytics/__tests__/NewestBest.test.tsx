/**
 * Bests opens on the newest best while it is news (§14az): the last week's
 * latest, for the sport on screen, with its row still in the list below.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PRsTab from "../PRsTab";

type Props = Parameters<typeof PRsTab>[0];
const NO_RUNS: Props["runningPRs"] = {
  lifetime: [],
  recent30d: [],
  indoor: [],
  hasAnyIndoor: false,
  hasAnyRecent: false,
};
const lift = (
  name: string,
  weight: number,
  reps: number,
  date: string,
  isNew = true
) => ({ name, weight, reps, date, isNew });
const run = (label: string, value: string, dayKey: string, isNew = true) => ({
  label,
  value,
  date: dayKey,
  dayKey,
  isNew,
  runId: `${label}-${dayKey}`,
});

const mount = (props: Partial<Props>) =>
  render(
    <MemoryRouter>
      <PRsTab
        runningPRs={NO_RUNS}
        lifetimePRs={[]}
        recentLiftPRs={[]}
        hasAnyLifetimeWorkout
        hasAnyLifetimeRun={false}
        {...props}
      />
    </MemoryRouter>
  );
/** The card, by the words only it has. */
const card = () => screen.queryByText(/^New best · /)?.closest("a") ?? null;

describe("the newest best, over the lists", () => {
  it("is the latest lift set in the last week, and opens its exercise", () => {
    mount({
      lifetimePRs: [
        lift("Bench Press", 100, 5, "2026-08-02"),
        lift("Deadlift", 180, 12, "2026-08-05"),
        lift("Barbell Row", 90, 5, "2026-05-01", false),
      ],
    });
    const best = card()!;
    expect(best).toHaveTextContent("New best · 5 Aug");
    expect(
      within(best).getByRole("heading", { name: /^180\s?kg × 12$/ })
    ).toBeInTheDocument();
    expect(best).toHaveTextContent("Deadlift");
    expect(best).toHaveAttribute("href", "/history/exercise/Deadlift");
    // The record book keeps its row.
    expect(
      screen.getAllByRole("link").filter((a) => /Deadlift/.test(a.textContent!))
    ).toHaveLength(2);
  });

  it("is not there once nothing is new", () => {
    mount({ lifetimePRs: [lift("Deadlift", 180, 12, "2026-05-01", false)] });
    expect(card()).toBeNull();
    expect(screen.getByText("Lifting bests")).toBeInTheDocument();
  });

  it("says reps, or the weight added, for a bodyweight exercise", () => {
    const { unmount } = mount({
      lifetimePRs: [lift("Pull-Ups", 0, 14, "2026-08-05")],
    });
    expect(card()).toHaveTextContent("14 reps");
    unmount();
    mount({ lifetimePRs: [lift("Pull-Ups", 20, 5, "2026-08-05")] });
    expect(card()!.textContent).toMatch(/\+20\s?kg × 5/);
  });

  it("is the sport on screen's own", () => {
    mount({
      hasAnyLifetimeRun: true,
      lifetimePRs: [lift("Deadlift", 180, 12, "2026-08-05")],
      runningPRs: {
        ...NO_RUNS,
        lifetime: [run("Fastest 5K", "23:41", "2026-08-04")],
      },
    });
    expect(card()).toHaveTextContent("Deadlift");
    fireEvent.click(screen.getByRole("radio", { name: "Running" }));
    expect(card()).toHaveTextContent("23:41");
    expect(card()).toHaveTextContent("Fastest 5K");
    expect(card()).toHaveAttribute("href", "/run/Fastest 5K-2026-08-04");
  });

  it("of one run's bests is its time over the longest distance", () => {
    mount({
      hasAnyLifetimeWorkout: false,
      hasAnyLifetimeRun: true,
      runningPRs: {
        ...NO_RUNS,
        lifetime: [
          run("Best pace", "4:41 /km", "2026-08-05"),
          run("Fastest 1K", "4:20", "2026-08-05"),
          run("Fastest 5K", "23:41", "2026-08-05"),
          run("Longest run", "8.2 km", "2026-08-05"),
        ],
      },
    });
    expect(card()).toHaveTextContent("Fastest 5K");
  });

  it("takes a later run over an earlier one, indoors too", () => {
    mount({
      hasAnyLifetimeWorkout: false,
      hasAnyLifetimeRun: true,
      runningPRs: {
        ...NO_RUNS,
        hasAnyIndoor: true,
        lifetime: [run("Fastest 5K", "23:41", "2026-08-03")],
        indoor: [run("Longest run", "12 km", "2026-08-05")],
      },
    });
    expect(card()).toHaveTextContent("Longest run");
  });
});
