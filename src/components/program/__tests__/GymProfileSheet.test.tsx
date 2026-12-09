import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import GymProfileSheet from "../GymProfileSheet";
import type {
  ProgramExercise,
  WorkoutDay,
} from "@/features/program/programTypes";

function makeEx(
  overrides: Pick<
    ProgramExercise,
    "exerciseId" | "name" | "movementCategory" | "instanceId"
  >
): ProgramExercise {
  return {
    sets: 3,
    reps: 8,
    weight: 60,
    restSeconds: 120,
    progressionType: "double",
    lastSuccessfulWeight: 60,
    lastAttemptedWeight: 60,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
    ...overrides,
  };
}

const COMMERCIAL_DAY: WorkoutDay = {
  dayName: "Upper A",
  dayType: "upper",
  completed: false,
  exercises: [
    makeEx({
      exerciseId: "bench-press",
      name: "Bench Press",
      movementCategory: "horizontal_push",
      instanceId: "slot-1",
    }),
    makeEx({
      exerciseId: "lat-pulldown",
      name: "Lat Pulldown",
      movementCategory: "vertical_pull",
      instanceId: "slot-2",
    }),
  ],
};

describe("GymProfileSheet", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("previews live exercise swaps when switching to Travel / bodyweight and starts adapted day", () => {
    const onStartWithProfile = vi.fn();
    const onClose = vi.fn();

    render(
      <GymProfileSheet
        open
        uid="u1"
        day={COMMERCIAL_DAY}
        defaultEquipment="full_gym"
        onStartWithProfile={onStartWithProfile}
        onClose={onClose}
      />
    );

    expect(
      screen.getByText("Every lift in today’s session already fits this kit.")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Travel \/ bodyweight/i })
    );

    expect(
      screen.getByText(/adapted for Travel \/ bodyweight/i)
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Start at Travel / bodyweight" })
    );

    expect(onStartWithProfile).toHaveBeenCalledTimes(1);
    const [adaptedDay, selectedProfile] = onStartWithProfile.mock.calls[0];
    expect(selectedProfile.id).toBe("travel-bodyweight");
    expect(
      adaptedDay.exercises.some((ex: { exerciseId: string }) => ex.exerciseId === "bench-press")
    ).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("saves a custom gym profile inline and selects it", () => {
    render(
      <GymProfileSheet
        open
        uid="u1"
        day={COMMERCIAL_DAY}
        defaultEquipment="full_gym"
        onStartWithProfile={vi.fn()}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Save gym/i }));
    fireEvent.change(screen.getByLabelText("Gym name"), {
      target: { value: "Work basement" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Dumbbells" }));
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));

    expect(
      screen.getByRole("button", { name: "Start at Work basement" })
    ).toBeInTheDocument();
  });
});
