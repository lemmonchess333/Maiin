import { resetFirestore } from "@/test/firestoreHarness";
vi.mock("@/components/workout/SessionShareRow", () => ({
  default: () => null,
}));
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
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
  useAuth: () => ({ user: { uid: "u-pin" }, profile: null }),
  useUidForStorageKey: () => "u-pin",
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
  ...(await importOriginal<typeof import("@/hooks/useWorkoutDraft")>()),
  useWorkoutDraft: () => ({ load: h.load, save: h.save, clear: h.clear }),
  computeDraftIdentity: () => "test-pin",
  createWorkoutCompletionId: () => "test-pin",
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
import { subscribeHold, whileHeld } from "@/lib/sessionsInFlightHold";

type CompleteDay = ComponentProps<typeof WorkoutSession>["onCompleteDay"];
const receipt = (): LiftCompletionReceipt => ({
  workoutId: "programme-pin",
  share: {
    uid: "u-pin",
    type: "workout",
    source: { kind: "workout", id: "programme-pin" },
    post: async () => ({ status: "declined" }),
  },
  syncStatus: "synced",
  sync: Promise.resolve("synced"),
});

function openSession() {
  const complete = vi.fn<CompleteDay>(async () => receipt());
  return render(
    <LiftUnitContext value="kg">
      <WorkoutSession
        day={{
          dayName: "Lower A",
          dayType: "lower",
          completed: false,
          exercises: [
            {
              exerciseId: "leg-press",
              name: "Leg Press",
              instanceId: "lp-1",
              sets: 3,
              reps: 10,
              weight: 140,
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
}

describe("WorkoutSession persistent pinned setup cues", () => {
  beforeEach(() => {
    resetFirestore();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("pins a setup cue, persists it across sessions, and unpins cleanly", () => {
    const first = openSession();

    expect(
      screen.queryByRole("button", { name: "Pin note as permanent setup cue" })
    ).toBeNull();

    const noteInput = screen.getByLabelText("Exercise notes");
    fireEvent.change(noteInput, {
      target: { value: "Seat notch 4, feet low and narrow" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Pin note as permanent setup cue" })
    );
    expect(
      screen.getByText("Seat notch 4, feet low and narrow")
    ).toBeInTheDocument();

    // Simulate a future session (fresh mount, empty session note)
    first.unmount();
    openSession();

    expect(
      screen.getByText("Seat notch 4, feet low and narrow")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Unpin setup cue" }));
    expect(screen.queryByText("Seat notch 4, feet low and narrow")).toBeNull();
  });

  it("explains the effort line when it is tapped", async () => {
    openSession();
    fireEvent.click(
      screen.getByRole("button", { name: "Finish with 2 reps to spare" })
    );
    // It fades in.
    await waitFor(() =>
      expect(screen.getByText(/about 2 more clean reps/)).toBeVisible()
    );
  });
});

describe("WorkoutSession over Home and Train", () => {
  afterEach(cleanup);

  it("keeps their reading of its draft still until it closes", () => {
    const readAgain = vi.fn();
    const stop = subscribeHold(readAgain);
    const { unmount } = openSession();
    const during = whileHeld("u-pin", () => "a draft");
    // A set logged meanwhile is not read by the screens it covers.
    expect(whileHeld("u-pin", () => "the next set")).toBe(during);
    expect(readAgain).not.toHaveBeenCalled();
    unmount();
    expect(readAgain).toHaveBeenCalledTimes(1);
    expect(whileHeld("u-pin", () => "the next set")).toContain("the next set");
    stop();
  });
});
