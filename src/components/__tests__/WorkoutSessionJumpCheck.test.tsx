/**
 * Lift16: a set more than twice today's plan, or 25% past the best for its
 * reps, asks before it logs ("125 kg? Today's plan is 12.5 kg."). The plan
 * follows the load lifted, so a typo it logged moved next week's weight.
 * A yes logs it and it counts; Change it leaves the set open to fix.
 */
import { resetFirestore } from "@/test/firestoreHarness";
vi.mock("@/components/workout/SessionShareRow", () => ({
  default: () => null,
}));
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProgramExercise } from "@/features/program/programTypes";
import type { ComponentProps } from "react";
import type { LiftCompletionReceipt } from "@/lib/liftCompletion";

const h = vi.hoisted(() => ({
  load: vi.fn(() => null),
  save: vi.fn(),
  clear: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null, profile: null }),
  useUidForStorageKey: () => "test",
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: null },
}));
vi.mock("firebase/firestore");
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({}),
}));
vi.mock("@/hooks/useWorkoutDraft", async (importOriginal) => ({
  // The pure helpers (`draftLayout`) stay real.
  ...(await importOriginal<typeof import("@/hooks/useWorkoutDraft")>()),
  useWorkoutDraft: () => ({ load: h.load, save: h.save, clear: h.clear }),
  computeDraftIdentity: () => "test",
  createWorkoutCompletionId: () => "test",
}));
vi.mock("@/hooks/RemindersProvider", () => ({
  useStreakReminder: () => ({
    prefs: { enabled: false },
    loading: false,
    updatePrefs: vi.fn(),
    requestPermission: vi.fn(),
  }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("@/components/workout/PlateCalculatorSheet", () => ({
  default: () => null,
}));
vi.mock("@/lib/restTimerNotification", () => ({
  restNotificationDelaySeconds: () => 0,
  scheduleRestEndNotification: vi.fn(),
  cancelRestEndNotification: vi.fn(),
}));
import WorkoutSession from "../WorkoutSession";
import { LiftUnitContext } from "@/hooks/useLiftUnit";
import type { LiftUnit } from "@/lib/liftLoad";
import { doneChip, logNamedSet, setField } from "@/test/workoutScreen";

type CompleteDay = ComponentProps<typeof WorkoutSession>["onCompleteDay"];
const receipt = (): LiftCompletionReceipt => ({
  workoutId: "programme-test",
  share: {
    uid: "test",
    type: "workout",
    source: { kind: "workout", id: "programme-test" },
    post: async () => ({ status: "declined" }),
  },
  syncStatus: "synced",
  sync: Promise.resolve("synced"),
});

function openSession(unit: LiftUnit = "kg") {
  const complete = vi.fn<CompleteDay>(async () => receipt());
  render(
    <LiftUnitContext value={unit}>
      <WorkoutSession
        day={{
          dayName: "Shoulders",
          dayType: "upper",
          completed: false,
          exercises: [
            {
              exerciseId: "lateral-raise",
              name: "Lateral Raise",
              instanceId: "raise-1",
              sets: 2,
              reps: 12,
              weight: 12.5,
              restSeconds: 0,
            } as ProgramExercise,
          ],
        }}
        dayIndex={0}
        onCompleteDay={complete}
        onClose={vi.fn()}
      />
    </LiftUnitContext>
  );
  return complete;
}

const typeWeight = (set: string, kg: number) =>
  fireEvent.change(setField(set, "weight"), {
    target: { value: String(kg) },
  });
/** The set is chosen by its chip and logged by the screen's button. */
const tick = (set: string) => logNamedSet(set);
const done = (set: string) => doneChip(set) !== null;

beforeEach(() => {
  vi.clearAllMocks();
  h.save.mockReturnValue(true);
  resetFirestore();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a set far past today's plan", () => {
  it("asks before it logs, and Change it leaves the set to fix", async () => {
    openSession();
    typeWeight("Set 1", 125);
    tick("Set 1");
    const question = await screen.findByRole("alertdialog", {
      name: "125 kg?",
    });
    expect(question).toHaveTextContent("Today’s plan is 12.5 kg.");
    fireEvent.click(screen.getByRole("button", { name: "Change it" }));
    await vi.waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull()
    );
    expect(done("Set 1")).toBe(false);
    typeWeight("Set 1", 12.5);
    tick("Set 1");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(done("Set 1")).toBe(true);
  });

  it("logs it on a yes, and the session hands the plan that weight", async () => {
    const complete = openSession();
    tick("Warm-up 1");
    tick("Warm-up 2");
    typeWeight("Set 1", 125);
    tick("Set 1");
    fireEvent.click(await screen.findByRole("button", { name: "Log 125 kg" }));
    await vi.waitFor(() => expect(done("Set 1")).toBe(true));
    // Said once for the lift: the next set at that weight logs.
    typeWeight("Set 2", 125);
    tick("Set 2");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(
      await screen.findByRole("button", { name: "Save workout" })
    );
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(
      complete.mock.calls[0][1].setLogs[0].filter((set) => set.weight === 125)
    ).toMatchObject([{ completed: true }, { completed: true }]);
  });

  it("logs a decimal comma as the half kilo it is, not ten times it", async () => {
    const complete = openSession();
    tick("Warm-up 1");
    tick("Warm-up 2");
    // As the keypad of a phone whose region uses a comma types it. The
    // number box this was dropped the comma: 15,5 became 155.
    const weight = setField("Set 1", "weight");
    for (const typed of ["1", "15", "15,", "15,5"]) {
      fireEvent.change(weight, { target: { value: typed } });
      expect(weight).toHaveValue(typed);
    }
    tick("Set 1");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    tick("Set 2");
    fireEvent.click(
      await screen.findByRole("button", { name: "Save workout" })
    );
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(
      complete.mock.calls[0][1].setLogs[0].filter((set) => set.weight === 15.5)
    ).toHaveLength(1);
  });

  it("logs a heavier set within twice the plan without asking", () => {
    openSession();
    typeWeight("Set 1", 25);
    tick("Set 1");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(done("Set 1")).toBe(true);
  });

  it("asks again when a done set is edited past the plan", async () => {
    openSession();
    tick("Set 1");
    fireEvent.click(
      screen.getByRole("button", { name: "Edit completed set 1" })
    );
    fireEvent.change(await screen.findByLabelText("Weight (kg)"), {
      target: { value: "125" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("125 kg?")).toBeInTheDocument();
    expect(screen.getByText("Today’s plan is 12.5 kg.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Log 125 kg" }));
    await vi.waitFor(() =>
      expect(screen.queryByLabelText("Weight (kg)")).toBeNull()
    );
    expect(doneChip("Set 1")).toBeInTheDocument();
    expect(setField("Set 1", "weight")).toHaveValue("125");
  });
});

describe("a lifter who lifts in lb (Lift18)", () => {
  it("reads, types and is asked in lb, and the session keeps kg", async () => {
    const complete = openSession("lbs");
    // 12.5 kg (27.6 lb) dumbbell snaps to the loadable 30 lb rack step on screen.
    expect(screen.getByText(/ × .* · 30 lb$/)).toBeInTheDocument();
    expect(setField("Set 1", "weight")).toHaveValue("30");
    tick("Warm-up 1");
    tick("Warm-up 2");
    typeWeight("Set 1", 135);
    expect(setField("Set 1", "weight")).toHaveValue("135");
    tick("Set 1");
    const question = await screen.findByRole("alertdialog", {
      name: "135 lb?",
    });
    expect(question).toHaveTextContent("Today’s plan is 30 lb.");
    fireEvent.click(screen.getByRole("button", { name: "Log 135 lb" }));
    await vi.waitFor(() => expect(done("Set 1")).toBe(true));
    tick("Set 2");
    fireEvent.click(
      await screen.findByRole("button", { name: "Save workout" })
    );
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const logged = complete.mock.calls[0][1].setLogs[0].filter(
      (set) => set.weight > 50
    );
    expect(logged).toHaveLength(1);
    expect(logged[0].weight).toBeCloseTo(61.235, 3);
  });

  it("edits a done set in lb", async () => {
    openSession("lbs");
    tick("Set 1");
    fireEvent.click(
      screen.getByRole("button", { name: "Edit completed set 1" })
    );
    const weight = await screen.findByLabelText("Weight (lb)");
    expect(weight).toHaveValue("30");
    fireEvent.change(weight, { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await vi.waitFor(() =>
      expect(screen.queryByLabelText("Weight (lb)")).toBeNull()
    );
    expect(doneChip("Set 1")).toBeInTheDocument();
    expect(setField("Set 1", "weight")).toHaveValue("35");
  });
});
