/**
 * FoodRow — the swipe Delete panel shows only while the row is off zero.
 *
 * At rest the row covers the red panel exactly, but the food log card's
 * rounded corner clips both layers with the same soft edge, and the red
 * showed through it as a hairline along the last row's bottom corners
 * (seen on an iPhone screenshot). The panel's opacity is a transform of
 * the row's offset, so this suite runs the real framer-motion; the
 * sibling FoodRow.test.tsx mocks it away to drive clicks.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import FoodRow, { type FoodRowGroup } from "../FoodRow";

vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => false }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

afterEach(cleanup);

const group: FoodRowGroup = {
  id: "lunch-chicken-salad",
  foodName: "Chicken salad",
  items: [{ portionSize: "1 bowl" }],
  count: 1,
  totalCal: 420,
  totalPro: 35,
  totalCarb: 25,
  totalFat: 18,
};

function row(isOpen: boolean) {
  return (
    <FoodRow
      group={group}
      isOpen={isOpen}
      onOpenChange={vi.fn()}
      onDelete={vi.fn()}
      onEdit={vi.fn()}
    />
  );
}

const deletePanel = () =>
  document.querySelector<HTMLElement>("[data-delete-panel]")!;

describe("FoodRow — the Delete panel under the row", () => {
  it("is invisible while the row rests at zero", () => {
    render(row(false));
    expect(deletePanel()).toHaveStyle({ opacity: "0" });
  });

  it("shows once the row slides open, and hides again when it closes", async () => {
    const { rerender } = render(row(false));
    const panel = deletePanel();
    rerender(row(true));
    await waitFor(() => expect(panel).toHaveStyle({ opacity: "1" }));
    rerender(row(false));
    await waitFor(() => expect(panel).toHaveStyle({ opacity: "0" }));
  });

  it("leaves a screen reader one Delete, the bin in the row", () => {
    render(row(false));
    expect(
      screen.getByRole("button", { name: "Delete Chicken salad" })
    ).toBeInTheDocument();
  });

  it("keeps the +1 repeat panel invisible at rest and while swiped left to Delete", async () => {
    const { container, rerender } = render(
      <FoodRow
        group={group}
        isOpen={false}
        onOpenChange={vi.fn()}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        onRepeat={vi.fn()}
      />
    );
    const repeatPanel = container.querySelector("[data-repeat-panel]");
    expect(repeatPanel).not.toBeNull();
    expect(repeatPanel).toHaveStyle({ opacity: "0" });

    rerender(
      <FoodRow
        group={group}
        isOpen={true}
        onOpenChange={vi.fn()}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        onRepeat={vi.fn()}
      />
    );
    await waitFor(() => expect(deletePanel()).toHaveStyle({ opacity: "1" }));
    expect(repeatPanel).toHaveStyle({ opacity: "0" });
  });
});
