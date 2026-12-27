/**
 * Posting a SAVED workout to the feed, from `/workout/:id`.
 *
 * Two properties matter and neither is visual:
 *
 * 1. It must NOT go through `compose()`. That is the finish screen's sheet,
 *    whose "Make this my default" box rewrites the saved default for every
 *    future session. Posting one saved workout must never offer that.
 *
 * 2. It must write the `sharedActivityId` marker. `postActivity` addDocs a
 *    fresh activity on every call, so without the marker the same workout
 *    can be posted from here and from the post-save composer and land in
 *    the feed twice. The marker is best-effort — a failed marker write must
 *    never fail the post, because the post is the thing the user asked for.
 */
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  beforeAll,
} from "vitest";
import { loadWordFilter } from "@/lib/wordFilter";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";

const postActivityMock = vi.fn();
const updateDocGuardedMock = vi.fn();
const composeMock = vi.fn();

// ADR-0009 — one Firestore fake, bare mock. Nothing is seeded: the sheet
// only builds a doc ref, and the write itself goes through the mocked
// `updateDocGuarded` below so the marker call can be asserted directly.
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const restriction = vi.hoisted(() => ({ isRestricted: false, loading: false }));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => restriction,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), log: vi.fn() },
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile: { displayName: "Alex" } }),
}));
vi.mock("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => ({ isOnline: true }),
}));
vi.mock("@/lib/socialApi", () => ({
  postActivity: (...args: unknown[]) => postActivityMock(...args),
}));
vi.mock("@/lib/firestoreWrite", () => ({
  updateDocGuarded: (...args: unknown[]) => updateDocGuardedMock(...args),
}));
vi.mock("@/lib/shareComposer", () => ({
  compose: (...args: unknown[]) => composeMock(...args),
}));

import WorkoutFeedShareSheet from "../WorkoutFeedShareSheet";
import type { Workout } from "@/hooks/useWorkouts";
import { circuitWorkoutFields } from "@/lib/circuitCompletion";
import { builtInCircuit } from "@/features/circuit/builtInCircuits";

const WORKOUT = {
  id: "programme-abc",
  date: "2026-08-01",
  notes: "Push — Chest Focus",
  durationMinutes: 52,
  totalCalories: 310,
  exercises: [
    {
      exerciseId: "bench-press",
      exerciseName: "Barbell Bench Press",
      category: "push",
      caloriesBurned: 0,
      sets: [
        { setNumber: 1, reps: 8, weightKg: 60 },
        { setNumber: 2, reps: 8, weightKg: 60 },
      ],
    },
  ],
} as unknown as Workout;

function renderSheet(
  onShared = vi.fn(),
  workout: Workout = WORKOUT,
  title = "Push — Chest Focus"
) {
  render(
    <WorkoutFeedShareSheet
      open
      onOpenChange={vi.fn()}
      uid="u1"
      workout={workout}
      title={title}
      onShared={onShared}
    />
  );
  return onShared;
}

beforeEach(() => {
  postActivityMock.mockReset().mockResolvedValue("act-1");
  updateDocGuardedMock.mockReset().mockResolvedValue(undefined);
  composeMock.mockReset();
});
afterEach(cleanup);

describe("WorkoutFeedShareSheet", () => {
  it("posts the saved workout's real numbers", async () => {
    renderSheet();

    fireEvent.click(
      screen.getByRole("button", { name: /share to followers/i })
    );

    await waitFor(() => expect(postActivityMock).toHaveBeenCalledTimes(1));
    expect(postActivityMock.mock.calls[0][0]).toMatchObject({
      authorId: "u1",
      type: "workout",
      visibility: "followers",
      exerciseCount: 1,
      // 2 sets × 8 reps × 60kg — derived from the saved doc, not a
      // placeholder from the plan.
      totalVolume: 960,
      duration: 52 * 60,
      muscleGroups: ["push"],
    });
  });

  it("writes the rows the feed card draws, as the finish screens do", async () => {
    // Its rows had no summary, and the feed card that drew the post broke.
    renderSheet();

    fireEvent.click(
      screen.getByRole("button", { name: /share to followers/i })
    );

    await waitFor(() => expect(postActivityMock).toHaveBeenCalledTimes(1));
    expect(postActivityMock.mock.calls[0][0].exercises).toEqual([
      {
        name: "Barbell Bench Press",
        exerciseId: "bench-press",
        summary: "2 × 60 kg × 8",
        setCount: 2,
        targetReps: 8,
        targetWeightKg: 60,
      },
    ]);
  });

  it("posts a circuit (Circ1) as its own post: rounds, interval and moves", async () => {
    const circuit = builtInCircuit({ kit: "minimal", minutes: 20 });
    const saved = {
      id: "free-c1",
      ...circuitWorkoutFields({
        uid: "u1",
        completionId: "c1",
        startedAt: new Date(2026, 7, 1, 7).getTime(),
        circuit,
        outcome: {
          intervalsDone: 18,
          roundsDone: 3,
          workSecondsDone: 720,
          activeSeconds: 1100,
          finished: false,
        },
        bodyweightKg: 70,
      }),
    } as unknown as Workout;
    renderSheet(vi.fn(), saved, circuit.name);
    // The sheet's preview says what the post will.
    expect(screen.getByText("18 min · 3 rounds · 5 moves")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /share to followers/i })
    );

    await waitFor(() => expect(postActivityMock).toHaveBeenCalledTimes(1));
    const post = postActivityMock.mock.calls[0][0];
    expect(post).toMatchObject({
      type: "workout",
      workoutName: "20-minute circuit",
      exerciseCount: 5,
      duration: 1100,
      circuit: {
        rounds: 3,
        workSeconds: 40,
        restSeconds: 20,
        moves: circuit.moves.map((move) => move.exerciseId),
      },
    });
    expect(post).not.toHaveProperty("exercises");
    expect(post).not.toHaveProperty("totalVolume");
  });

  it("never routes through compose() — that would obey the stored default", async () => {
    // A user whose default is "never" is precisely who needs this button;
    // compose() would resolve null and post nothing, silently.
    renderSheet();

    fireEvent.click(screen.getByRole("button", { name: /make public/i }));

    await waitFor(() => expect(postActivityMock).toHaveBeenCalled());
    expect(composeMock).not.toHaveBeenCalled();
    expect(postActivityMock.mock.calls[0][0]).toMatchObject({
      visibility: "public",
    });
  });

  it("writes the dedupe marker so the page can't offer to post it twice", async () => {
    const onShared = renderSheet();

    fireEvent.click(
      screen.getByRole("button", { name: /share to followers/i })
    );

    await waitFor(() => expect(updateDocGuardedMock).toHaveBeenCalledTimes(1));
    expect(updateDocGuardedMock.mock.calls[0][1]).toEqual({
      sharedActivityId: "act-1",
    });
    expect(onShared).toHaveBeenCalledWith("act-1");
  });

  it("keeps the post when the marker write fails", async () => {
    // A failed marker costs a possible duplicate later; failing the share
    // would cost the post the user actually asked for.
    updateDocGuardedMock.mockRejectedValue(new Error("permission-denied"));
    const onShared = renderSheet();

    fireEvent.click(
      screen.getByRole("button", { name: /share to followers/i })
    );

    await waitFor(() => expect(onShared).toHaveBeenCalledWith("act-1"));
    expect(postActivityMock).toHaveBeenCalledTimes(1);
  });

  it("refuses to post an objectionable caption", async () => {
    renderSheet();

    fireEvent.change(screen.getByLabelText(/add a note/i), {
      target: { value: "fucking great session" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /share to followers/i })
    );

    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(postActivityMock).not.toHaveBeenCalled();
  });
});

describe("WorkoutFeedShareSheet — a restricted account (S4e)", () => {
  afterEach(() => {
    restriction.isRestricted = false;
  });

  it("holds the share and says why", async () => {
    restriction.isRestricted = true;
    renderSheet();
    expect(screen.getByText("Your account is restricted")).toBeInTheDocument();
    const followers = screen.getByRole("button", {
      name: /share to followers/i,
    });
    expect(followers).toBeDisabled();
    expect(screen.getByRole("button", { name: /make public/i })).toBeDisabled();
    fireEvent.click(followers);
    expect(postActivityMock).not.toHaveBeenCalled();
  });
});

/* The word filter as a session that has used it holds it: loaded, so the
   sheet draws on its first render (useWordFilter covers the wait). */
beforeAll(async () => {
  await loadWordFilter();
});
