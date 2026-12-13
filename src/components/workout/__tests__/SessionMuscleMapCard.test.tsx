import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import SessionMuscleMapCard from "../SessionMuscleMapCard";
import { buildSessionMuscleMap } from "@/lib/sessionMuscleMap";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/hooks/useIsDarkTheme", () => ({ useIsDarkTheme: () => true }));

afterEach(() => cleanup());

const MODEL = buildSessionMuscleMap([
  {
    name: "Barbell Bench Press",
    exerciseId: "bench-press",
    movementCategory: "horizontal_push",
    sets: [
      { reps: 6, weightKg: 90, type: "working" },
      { reps: 6, weightKg: 92.5, type: "working" },
    ],
    hasBest: true,
  },
  {
    name: "Cable Triceps Pushdown",
    exerciseId: "triceps-pushdown",
    movementCategory: "arms_triceps",
    sets: [{ reps: 12, weightKg: 30, type: "working" }],
  },
]);

function Harness() {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <SessionMuscleMapCard
      model={MODEL}
      selectedGroup={selected}
      onSelectGroup={setSelected}
    />
  );
}

describe("SessionMuscleMapCard", () => {
  it("renders dual Front and Back silhouettes and toggles muscle selection + readout", () => {
    render(<Harness />);

    expect(
      screen.getByRole("img", { name: "Muscles trained this session" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("session-muscle-front")).toBeInTheDocument();
    expect(screen.getByTestId("session-muscle-back")).toBeInTheDocument();

    // Default readout shows session lead
    const readout = screen.getByTestId("session-muscle-readout");
    expect(readout).toHaveTextContent("Chest led · 2 groups");

    // Tap Chest chip -> isolates Chest with top set, volume, and Best badge
    const chestBtn = screen.getByRole("button", { name: /Chest/ });
    fireEvent.click(chestBtn);
    expect(chestBtn).toHaveAttribute("aria-pressed", "true");
    expect(readout).toHaveTextContent("Best");
    expect(readout).toHaveTextContent("Top 92.5 kg × 6");

    // Show all clears selection
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(chestBtn).toHaveAttribute("aria-pressed", "false");
    expect(readout).toHaveTextContent("Chest led · 2 groups");
  });

  it("keeps count chips WCAG 2.5.3 compliant without an aria-label mismatch", () => {
    render(
      <SessionMuscleMapCard
        model={MODEL}
        selectedGroup={null}
        onSelectGroup={vi.fn()}
        chipFormat="count"
      />
    );

    const chestBtn = screen.getByRole("button", { name: "Chest 2 sets" });
    expect(chestBtn).not.toHaveAttribute("aria-label");
    expect(
      screen.getByRole("button", { name: "Triceps 1 set" })
    ).not.toHaveAttribute("aria-label");
  });
});
