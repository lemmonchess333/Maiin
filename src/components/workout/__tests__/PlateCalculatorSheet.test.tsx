import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { lbToKg } from "@/lib/weightUnits";

const unitMock = vi.hoisted(() => ({ current: "kg" as "kg" | "lbs" }));
vi.mock("@/hooks/useLiftUnit", () => ({
  useLiftUnit: () => unitMock.current,
}));

import PlateCalculatorSheet from "../PlateCalculatorSheet";

afterEach(() => {
  cleanup();
  unitMock.current = "kg";
});

describe("PlateCalculatorSheet", () => {
  it("loads fractional metric weights exactly when smallPlates is enabled", () => {
    render(
      <PlateCalculatorSheet
        open
        onClose={() => {}}
        weightKg={61.25}
        smallPlates
      />
    );
    expect(
      screen.getByText(/20 kg bar · per side · small plates/)
    ).toBeInTheDocument();
    expect(screen.getByText("1 × 20")).toBeInTheDocument();
    expect(screen.getByText("1 × 0.625")).toBeInTheDocument();
    expect(screen.queryByText(/can’t be loaded/)).not.toBeInTheDocument();
  });

  it("switches cleanly between the 20 kg and 15 kg bar", () => {
    render(<PlateCalculatorSheet open onClose={() => {}} weightKg={55} />);
    expect(screen.getByText("1 × 15")).toBeInTheDocument();
    expect(screen.getByText("1 × 2.5")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /15 kg bar/i }));
    expect(screen.getByText(/15 kg bar · per side/)).toBeInTheDocument();
    expect(screen.getByText("1 × 20")).toBeInTheDocument();
    expect(screen.queryByText("1 × 2.5")).not.toBeInTheDocument();
  });

  it("supports lb kits with 45/35 lb bar toggle and small plates", () => {
    unitMock.current = "lbs";
    render(
      <PlateCalculatorSheet
        open
        onClose={() => {}}
        weightKg={lbToKg(137.5)}
        smallPlates
      />
    );
    expect(screen.getByText("1 × 45")).toBeInTheDocument();
    expect(screen.getByText("1 × 1.25")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /35 lb bar/i }));
    expect(
      screen.getByText(/35 lb bar · per side · small plates/)
    ).toBeInTheDocument();
  });

  /* One ramp on one screen (Lift4 (5)): the sheet plates up the warm-up
     sets the session lists, and works out none of its own. It used to:
     for 100 kg × 8 the session listed bar × 10, 50 × 5 and 70 × 3 while
     the sheet on top of it listed bar × 8, 50 × 5, 70 × 3 and 85 × 1. */
  const SESSION_RAMP = [
    { weight: 20, reps: 10 },
    { weight: 50, reps: 5 },
    { weight: 70, reps: 3 },
  ];

  it("plates up the session's own warm-up sets and adds none", () => {
    render(
      <PlateCalculatorSheet
        open
        onClose={() => {}}
        weightKg={100}
        warmups={SESSION_RAMP}
      />
    );
    const toggle = screen.getByRole("button", { name: /warm-up ramp/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("3 sets");
    expect(screen.queryByText("Bar only")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "20 kg × 10Bar only",
      "50 kg × 51 × 15",
      "70 kg × 31 × 25",
    ]);
    expect(screen.queryByText(/85 kg/)).not.toBeInTheDocument();

    // The bar changes the plates, never the session's weights.
    fireEvent.click(screen.getByRole("button", { name: /15 kg bar/i }));
    expect(
      screen.getAllByRole("listitem").map((row) => row.textContent)
    ).toEqual([
      "20 kg × 101 × 2.5",
      "50 kg × 51 × 15 + 1 × 2.5",
      "70 kg × 31 × 25 + 1 × 2.5",
    ]);
  });

  it("draws no ramp for an exercise the session gives no warm-up", () => {
    render(<PlateCalculatorSheet open onClose={() => {}} weightKg={100} />);
    expect(screen.getByText("1 × 25")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /warm-up ramp/i })
    ).not.toBeInTheDocument();
  });

  it("plates up a pound kit's warm-ups in pounds", () => {
    unitMock.current = "lbs";
    render(
      <PlateCalculatorSheet
        open
        onClose={() => {}}
        weightKg={lbToKg(225)}
        warmups={[
          { weight: lbToKg(45), reps: 10 },
          { weight: lbToKg(115), reps: 5 },
          { weight: lbToKg(160), reps: 3 },
        ]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /warm-up ramp/i }));
    expect(
      screen.getAllByRole("listitem").map((row) => row.textContent)
    ).toEqual([
      "45 lb × 10Bar only",
      "115 lb × 51 × 35",
      "160 lb × 31 × 45 + 1 × 10 + 1 × 2.5",
    ]);
  });

  it("renders proportional plates on the barbell sleeve diagram and updates with bar weight", () => {
    const { rerender } = render(
      <PlateCalculatorSheet open onClose={() => {}} weightKg={55} />
    );
    const diagram = screen.getByTestId("barbell-sleeve-diagram");
    // 3 structural bar rects (shaft, collar, sleeve) + 2 plate rects (15 + 2.5 per side)
    const getPlateRects = (el: HTMLElement) =>
      Array.from(el.querySelectorAll("rect")).filter(
        (r) => r.getAttribute("fill") === "hsl(var(--lifting))"
      );
    const plates20 = getPlateRects(diagram);
    expect(plates20).toHaveLength(2);
    // Heavier 15 kg plate is taller than 2.5 kg plate.
    expect(Number(plates20[0].getAttribute("height"))).toBeGreaterThan(
      Number(plates20[1].getAttribute("height"))
    );

    // Switching to 15 kg bar leaves a single 20 kg plate per side.
    fireEvent.click(screen.getByRole("button", { name: /15 kg bar/i }));
    expect(getPlateRects(diagram)).toHaveLength(1);

    // Below bar weight hides the sleeve diagram.
    rerender(<PlateCalculatorSheet open onClose={() => {}} weightKg={10} />);
    expect(
      screen.queryByTestId("barbell-sleeve-diagram")
    ).not.toBeInTheDocument();
  });

  it("lets lifters tap plates onto the bar, remove loaded plates, and apply the built weight", () => {
    const onApplyWeight = vi.fn();
    const onClose = vi.fn();
    render(
      <PlateCalculatorSheet
        open
        onClose={onClose}
        weightKg={60}
        onApplyWeight={onApplyWeight}
      />
    );

    // Starts at 60 kg (1 x 20 per side). Add a 10 kg plate per side -> 80 kg.
    fireEvent.click(
      screen.getByRole("button", { name: "Add 10 kg plate per side" })
    );
    expect(screen.getByRole("heading")).toHaveTextContent("Plate up 80 kg");
    expect(screen.getByText("1 × 20")).toBeInTheDocument();
    expect(screen.getByText("1 × 10")).toBeInTheDocument();

    // Tap the 20 kg loaded pill to pull it off -> 40 kg (1 x 10 per side).
    fireEvent.click(
      screen.getByRole("button", { name: "Remove one 20 kg plate per side" })
    );
    expect(screen.getByRole("heading")).toHaveTextContent("Plate up 40 kg");
    expect(screen.queryByText("1 × 20")).not.toBeInTheDocument();

    // Apply sends exact kg back to the active set and closes the sheet.
    fireEvent.click(screen.getByRole("button", { name: /Use 40 kg/i }));
    expect(onApplyWeight).toHaveBeenCalledWith(40);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports Clear bar and Reset back to the original set weight", () => {
    render(
      <PlateCalculatorSheet
        open
        onClose={() => {}}
        weightKg={100}
        onApplyWeight={() => {}}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear bar" }));
    expect(screen.getByRole("heading")).toHaveTextContent("Plate up 20 kg");
    expect(screen.getByText("Just the bar.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByRole("heading")).toHaveTextContent("Plate up 100 kg");
    expect(screen.getByText("1 × 25")).toBeInTheDocument();
    expect(screen.getByText("1 × 15")).toBeInTheDocument();
  });

  it("offers a one-tap Use nearest action when the current weight cannot be plated exactly", () => {
    const onApplyWeight = vi.fn();
    const onClose = vi.fn();
    render(
      <PlateCalculatorSheet
        open
        onClose={onClose}
        weightKg={61}
        onApplyWeight={onApplyWeight}
      />
    );

    expect(screen.getByText(/can’t be loaded/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Use 60 kg/i }));
    expect(onApplyWeight).toHaveBeenCalledWith(60);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("rounds up to the strictly closer plate step when above the midpoint (62 kg → 62.5 kg)", () => {
    const onApplyWeight = vi.fn();
    const onClose = vi.fn();
    render(
      <PlateCalculatorSheet
        open
        onClose={onClose}
        weightKg={62}
        onApplyWeight={onApplyWeight}
      />
    );

    expect(screen.getByText(/can’t be loaded/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Use 62\.5 kg/i }));
    expect(onApplyWeight).toHaveBeenCalledWith(62.5);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
