import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import {
  failNextFirestore,
  flushSnapshots,
  readsAt,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import { NO_EXAMPLES } from "@/lib/proExamples";
import { useProExamples } from "../useProExamples";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
const profile = {
  uid: "u1",
  primaryGoal: "general_fitness",
  weightKg: 82,
  targetCalories: 2600,
  targetProtein: 150,
  raceGoal: { distance: "half", targetDate: "2027-03-14" },
  weekSchedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    type: day % 2 ? "lift" : "rest",
  })),
};
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "u1" }, profile }),
}));

const day = (ago: number) => localDateString(addLocalDays(new Date(), -ago));

beforeEach(() => {
  resetFirestore();
  const docs: Record<string, Record<string, unknown>> = {
    "users/u1/programState/current": {
      runPlan: { mode: "race_prep", currentWeek: 2, totalWeeks: 14 },
    },
  };
  for (let ago = 0; ago < 21; ago += 1) {
    docs[`users/u1/meals/${ago}`] = { date: day(ago), totalCalories: 2200 };
    docs[`users/u1/bodyweightLogs/${day(ago)}`] = {
      date: day(ago),
      weight: 82,
    };
  }
  [200, 160, 120, 60, 10].forEach((ago, i) => {
    docs[`users/u1/workouts/${ago}`] = {
      date: day(ago),
      createdAt: new Date(),
      totalCalories: 0,
      exercises: [
        {
          exerciseId: "deadlift",
          exerciseName: "Deadlift",
          category: "Back",
          caloriesBurned: 0,
          sets: [{ setNumber: 1, reps: 5, weightKg: 100 + i * 10 }],
        },
      ],
    };
  });
  seedFirestore(docs);
});

it("draws every example from what the person has logged", async () => {
  const { result } = renderHook(() => useProExamples());
  await waitFor(() => {
    expect(result.current.target?.personal).toBeGreaterThan(2000);
    expect(result.current.lift?.name).toBe("Deadlift");
    expect(result.current.race).toMatchObject({ week: 3, totalWeeks: 14 });
  });
  expect(result.current.target?.personal).toBeLessThan(2400);
  expect(result.current.macros?.training.carbs).toBeGreaterThan(
    result.current.macros!.rest.carbs
  );
});

it("says what is still being read, and claims nothing of it", async () => {
  // Every render, since the fake answers its listeners before the first one
  // is handed back.
  const seen: ReturnType<typeof useProExamples>[] = [];
  const { result } = renderHook(() => {
    const examples = useProExamples();
    seen.push(examples);
    return examples;
  });
  expect([...seen[0].reading].sort()).toEqual([
    "adaptive_target",
    "long_charts",
    "race_plan",
    "training_macros",
  ]);
  await waitFor(() => expect(result.current.reading.size).toBe(0));
  expect(result.current.target?.personal).toBeGreaterThan(2000);
  // "Log about two weeks" was drawn here for people who had.
  for (const { reading, target } of seen)
    if (reading.has("adaptive_target")) expect(target).toBeNull();
});

it("a read that fails leaves the sample, not a wait", async () => {
  failNextFirestore("onSnapshot", { path: "users/u1/meals" });
  const { result } = renderHook(() => useProExamples());
  await waitFor(() => expect(result.current.reading.size).toBe(0));
  expect(result.current.target).toBeNull();
});

it("reads nothing when there is no offer to show", async () => {
  const { result } = renderHook(() => useProExamples(false));
  await flushSnapshots();
  for (const path of ["meals", "workouts", "bodyweightLogs"])
    expect(readsAt(`users/u1/${path}`), path).toHaveLength(0);
  expect(result.current.lift).toEqual(NO_EXAMPLES.lift);
  expect(result.current.race).toBeNull();
});
