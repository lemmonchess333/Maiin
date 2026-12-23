/**
 * The Finish-run dialog reads the pace in the runner's unit. Its caption was
 * a hardcoded "/km", so a miles runner saw a per-mile pace labelled per
 * kilometre, over the bar behind it that said "/mi".
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { DistanceUnit } from "@/lib/distanceUnits";

const h = vi.hoisted(() => ({ unit: "km" as DistanceUnit }));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => h.unit,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import RunBottomSheet from "../RunBottomSheet";
import { HUD_DESTRUCTIVE } from "../runHudTypography";

afterEach(() => cleanup());

/** 2.14 km in 12:34: 352.3 s/km, which is 5:52 /km or 9:27 /mi. */
function openEndRunDialog(unit: DistanceUnit) {
  h.unit = unit;
  render(
    <RunBottomSheet
      elapsed={754}
      distance={2140}
      points={[]}
      formatTime={(s: number) =>
        `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
      }
      onPause={vi.fn()}
      onLock={vi.fn()}
      isPaused
      onResume={vi.fn()}
      onStop={vi.fn()}
      onDiscard={vi.fn()}
      weightKg={72}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "Hold to finish run" }));
  return screen.getByRole("alertdialog", { name: "Finish run?" });
}

describe("RunBottomSheet — the Finish-run dialog's pace", () => {
  it("is per mile for a miles runner, and says so", () => {
    const dialog = openEndRunDialog("mi");
    const pace = within(dialog).getByText("9:27");
    expect(pace.nextElementSibling?.textContent).toBe("/mi");
    expect(within(dialog).queryByText("/km")).toBeNull();
  });

  it("is per kilometre for a kilometres runner", () => {
    const dialog = openEndRunDialog("km");
    const pace = within(dialog).getByText("5:52");
    expect(pace.nextElementSibling?.textContent).toBe("/km");
  });
});

describe("RunBottomSheet — the Finish-run dialog's buttons", () => {
  it("gives Finish run the run's own fill and keeps red for Discard", () => {
    const dialog = openEndRunDialog("km");
    const end = within(dialog).getByRole("button", { name: "Finish run" });
    expect(end).toHaveClass("bg-running-fill");
    expect(end).not.toHaveClass("bg-destructive");
    expect(end).toHaveClass("focus-visible:ring-2");
    expect(
      within(dialog).getByRole("button", { name: "Discard run" })
    ).toHaveStyle({ color: HUD_DESTRUCTIVE });
  });

  it("renders readable, focusable Button actions on a sub-threshold run", () => {
    h.unit = "km";
    render(
      <RunBottomSheet
        elapsed={15}
        distance={20}
        points={[]}
        formatTime={(s: number) => `0:${String(s).padStart(2, "0")}`}
        onPause={vi.fn()}
        onLock={vi.fn()}
        isPaused
        onResume={vi.fn()}
        onStop={vi.fn()}
        onDiscard={vi.fn()}
        isInvalid
        weightKg={72}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Hold to finish run" }));
    const dialog = screen.getByRole("alertdialog", { name: "Finish run?" });
    const discard = within(dialog).getByRole("button", { name: "Discard run" });
    const keepGoing = within(dialog).getByRole("button", {
      name: "Keep going",
    });
    const review = within(dialog).getByRole("button", {
      name: "Review anyway",
    });
    expect(discard).toHaveClass("bg-destructive", "focus-visible:ring-2");
    expect(keepGoing).toHaveClass("text-white/85", "focus-visible:ring-2");
    expect(review).toHaveClass("text-white/75", "focus-visible:ring-2");
  });
});
