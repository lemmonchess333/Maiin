import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1" } },
}));
vi.mock("@/lib/auth", () => ({ useUidForStorageKey: () => "u1" }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/hooks/useWorkouts", () => ({
  useWorkouts: () => ({ workouts: [], loading: false }),
}));
vi.mock("@/components/ExerciseFormContent", () => ({
  default: () => null,
}));

import ExercisePicker from "../ExercisePicker";
import { allPaths, readDoc, resetFirestore } from "@/test/firestoreHarness";
import { getExerciseById } from "@/lib/exercises";

describe("ExercisePicker custom exercises", () => {
  beforeEach(() => {
    resetFirestore();
    window.localStorage.clear();
  });

  afterEach(cleanup);

  it("offers creating a custom exercise from zero search results and selects it", async () => {
    render(
      <MemoryRouter>
        <ExercisePicker
          open
          onSelect={vi.fn()}
          onClose={vi.fn()}
          headerTitle="Add exercise"
        />
      </MemoryRouter>
    );

    const search = screen.getByPlaceholderText(/search exercises/i);
    fireEvent.change(search, { target: { value: "Pendulum Squat" } });

    const createCta = screen.getByRole("button", {
      name: /Create “Pendulum Squat”/i,
    });
    fireEvent.click(createCta);

    // The sheet is a chunk of its own, which a busy run takes over the
    // default second to load.
    const saveBtn = await screen.findByRole(
      "button",
      { name: "Create exercise" },
      { timeout: 20_000 }
    );
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(screen.getByText("Pendulum Squat")).toBeInTheDocument();
    });

    const checkbox = screen.getByRole("checkbox", { name: "Pendulum Squat" });
    expect(checkbox).toHaveAttribute("aria-checked", "true");
    // Registered in global exercise lookup for WorkoutSession, plate math, and thumbnails
    const detailsBtn = screen.getByRole("button", {
      name: "Pendulum Squat details",
    });
    expect(detailsBtn.querySelector("[data-thumb]")).toHaveAttribute(
      "data-thumb",
      "muscles"
    );
    const [path] = allPaths();
    expect(path).toMatch(/^users\/u1\/customExercises\/custom-pendulum-squat-/);
    expect(readDoc(path)).toMatchObject({ name: "Pendulum Squat" });
    expect(getExerciseById(path.split("/")[3])?.name).toBe("Pendulum Squat");
  });
});
