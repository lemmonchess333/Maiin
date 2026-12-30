import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1" } },
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import IntervalBuilderPanel from "../IntervalBuilderPanel";
import { resetFirestore } from "@/test/firestoreHarness";

describe("IntervalBuilderPanel", () => {
  beforeEach(() => {
    resetFirestore();
    window.localStorage.clear();
  });

  afterEach(cleanup);

  it("applies built-in time-based presets and saves custom interval workouts", () => {
    const onChange = vi.fn();

    render(
      <IntervalBuilderPanel
        uid="u1"
        unit="km"
        value={{ reps: 5, workDistance: 1000, restDuration: 90 }}
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "6 × 3 min VO2" }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        reps: 6,
        workDuration: 180,
        restDuration: 120,
        warmupDuration: 600,
        cooldownDuration: 300,
      })
    );

    fireEvent.click(screen.getByRole("button", { name: /Save current/i }));
    fireEvent.change(screen.getByLabelText("Custom interval workout name"), {
      target: { value: "Tuesday Track 5x1K" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(
      screen.getByRole("button", { name: "Tuesday Track 5x1K" })
    ).toBeInTheDocument();
  });
});
