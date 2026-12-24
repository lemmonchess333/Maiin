/**
 * The coach in a workout, through the real session screen: off until the
 * first rest's offer (or the header's button) is answered, then speaking as
 * a set is logged, as a rest ends in place of the chime, and at the finish.
 * The words are `liftCues.test.ts`'s.
 */
import { resetFirestore } from "@/test/firestoreHarness";
vi.mock("@/components/workout/SessionShareRow", () => ({
  default: () => null,
}));
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type { ProgramExercise } from "@/features/program/programTypes";
import type { UserProfile } from "@/lib/auth";

const h = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>,
  updateProfile: vi.fn(async (_changes: object) => ({ ok: true }) as const),
  said: [] as string[],
  stops: 0,
  chimes: 0,
  saved: [] as string[],
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: null,
    profile: h.profile,
    updateProfile: h.updateProfile,
  }),
  useUidForStorageKey: () => "test",
}));
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));
vi.mock("firebase/firestore");
vi.mock("@/features/streaks/useStreaks", () => ({ useStreaks: () => ({}) }));
vi.mock("@/hooks/useWorkoutDraft", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useWorkoutDraft")>()),
  useWorkoutDraft: () => ({ load: () => null, save: vi.fn(), clear: vi.fn() }),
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
  restNotificationDelaySeconds: () => null,
  scheduleRestEndNotification: vi.fn(),
  cancelRestEndNotification: vi.fn(),
}));
vi.mock("@/lib/restAudio", () => ({
  unlockRestAudio: vi.fn(),
  playRestChime: () => {
    h.chimes += 1;
  },
}));
vi.mock("@/lib/coachPlayer", () => ({
  loadCoach: async () => {},
  coachCanSay: () => true,
  coachBusySeconds: () => 0,
  playCue: async (_coach: string, cue: string) => {
    h.said.push(cue);
    return 1;
  },
  saveCueSound: async (_coach: string, cue: string) => {
    h.saved.push(cue);
    return null;
  },
  stopVoices: () => {
    h.stops += 1;
  },
}));
import WorkoutSession from "../WorkoutSession";
import { logButton } from "@/test/workoutScreen";

const lift = (over: Partial<ProgramExercise>) =>
  ({
    sets: 2,
    reps: 8,
    // The empty bar: the session adds no warm-ups before it.
    weight: 20,
    restSeconds: 5,
    ...over,
  }) as ProgramExercise;

function open(profile: Partial<UserProfile>) {
  h.profile = { uid: "u1", autoRestTimer: true, ...profile };
  return render(
    <WorkoutSession
      day={{
        dayName: "Push",
        dayType: "upper",
        completed: false,
        exercises: [
          lift({ exerciseId: "bench-press", name: "Bench Press" }),
          lift({
            exerciseId: "plank",
            name: "Plank",
            sets: 1,
            reps: 30,
            weight: 0,
            repUnit: "seconds",
          }),
        ],
      }}
      dayIndex={0}
      onCompleteDay={
        vi.fn() as ComponentProps<typeof WorkoutSession>["onCompleteDay"]
      }
      onClose={vi.fn()}
    />
  );
}
const tick = async (seconds: number) => {
  for (let i = 0; i < seconds; i += 1)
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
};
const press = async (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const log = async () =>
  act(async () => {
    fireEvent.click(logButton());
  });
const coach = () => screen.getByRole("button", { name: "Coach" });

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  Object.assign(h, { said: [], stops: 0, chimes: 0, saved: [] });
  h.updateProfile.mockClear();
});
afterEach(async () => {
  cleanup();
  const { restoreRealTimers } = await import("@/test/fakeTimers");
  await restoreRealTimers();
});

describe("the coach in a workout", () => {
  it("keeps quiet, and the chime rings, until asked for", async () => {
    open({ liftCues: false, coachVoice: "warm" });
    expect(coach()).toHaveAttribute("aria-pressed", "false");
    await log();
    expect(screen.queryByText("Hear your next set")).not.toBeInTheDocument();
    await tick(8);
    expect(h.said).toEqual([]);
    expect(h.chimes).toBe(1);
  });

  it("offers in the first rest, and calls that rest's end once taken", async () => {
    open({ coachVoice: "warm" });
    await log();
    await press("Turn on");
    expect(h.updateProfile).toHaveBeenCalledWith({ liftCues: true });
    expect(screen.queryByText("Hear your next set")).not.toBeInTheDocument();
    expect(coach()).toHaveAttribute("aria-pressed", "true");
    // The set in hand, so that they are heard at once.
    expect(h.said).toEqual(["Next, Bench Press. 20 kilos, 8 reps."]);
    await tick(8);
    expect(h.said.at(-1)).toBe("Last set. 8 reps.");
    expect(h.chimes).toBe(0);
    // Ready for a locked phone before it is needed.
    expect(h.saved).toContain("Last set. 8 reps.");
  });

  it("asks once: not now is remembered", async () => {
    open({ coachVoice: "warm" });
    await log();
    await press("Not now");
    expect(h.updateProfile).toHaveBeenCalledWith({ liftCues: false });
    expect(screen.queryByText("Hear your next set")).not.toBeInTheDocument();
  });

  it("asks who first, when nobody has been chosen", async () => {
    open({});
    await press("Coach");
    expect(h.updateProfile).not.toHaveBeenCalled();
    expect(
      await screen.findByRole("heading", { name: "Who’s coaching you?" })
    ).toBeInTheDocument();
    await press("Turn on");
    expect(h.updateProfile).toHaveBeenCalledWith({
      liftCues: true,
      coachVoice: "bright",
    });
  });

  it("says what to set up only when it changes, and the finish", async () => {
    open({ liftCues: true, coachVoice: "warm" });
    await log();
    // The same weight again: nothing to set up.
    expect(h.said).toEqual([]);
    await tick(8);
    expect(h.said).toEqual(["Last set. 8 reps."]);
    await log();
    expect(h.said.at(-1)).toBe("Next, Plank. 30 seconds.");
    await tick(8);
    expect(h.said.at(-1)).toBe("Last set of the day. 30 seconds.");
    // A hold is started and stopped on the bar's one button, which then
    // logs what was held.
    await press("Start 30 s hold");
    await tick(12);
    await press("Stop at 12 s");
    expect(logButton()).toHaveTextContent("12 s");
    await log();
    expect(h.said.at(-1)).toMatch(/^(Workout|All) done\./);
  });

  it("stops talking as the workout is left", async () => {
    const { unmount } = open({ liftCues: true, coachVoice: "warm" });
    await log();
    const before = h.stops;
    unmount();
    expect(h.stops).toBe(before + 1);
  });
});
