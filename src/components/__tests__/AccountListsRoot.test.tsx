/**
 * An exercise a person made is known to every screen from its first frame,
 * without the picker being opened, on a phone with no signal too.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { useMemo } from "react";

const signedIn = vi.hoisted(() => ({
  currentUser: { uid: "u1" } as { uid: string } | null,
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: signedIn }));
vi.mock("@/lib/auth", () => ({ useUid: () => signedIn.currentUser?.uid }));

import AccountListsRoot from "../AccountListsRoot";
import { useRowsNamingExercises } from "@/lib/customExercises";
import { getExerciseById } from "@/lib/exercises";
import {
  allPaths,
  delayListeners,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";

const ID = "custom-belt-squat-1";
const EXERCISE = {
  name: "Belt Squat",
  category: "Legs",
  muscleGroup: "Quadriceps & Glutes",
  equipment: "Machine",
  caloriesPerMinute: 6.5,
  createdAtMs: 1,
};
const WORKOUTS = [{ exerciseId: ID }];
const kits: (string | undefined)[] = [];

/** A screen that works out the kit from its workouts and remembers it. */
function Screen() {
  const workouts = useRowsNamingExercises("u1", WORKOUTS);
  const kit = useMemo(
    () => workouts.map((row) => getExerciseById(row.exerciseId)?.equipment)[0],
    [workouts]
  );
  kits.push(kit);
  return <p>{kit ?? "Unknown"}</p>;
}
const open = () =>
  render(
    <>
      <AccountListsRoot />
      <Screen />
    </>
  );

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  kits.length = 0;
});

describe("AccountListsRoot", () => {
  it.each([
    [
      "the phone's copy of the account's list",
      "u1:tropos.list.customExercises",
    ],
    ["what the phone kept before", "u1:tropos.lifting.customExercises"],
  ])("knows them in the first frame from %s", (_name, key) => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    delayListeners(60_000);
    localStorage.setItem(key, JSON.stringify([{ id: ID, ...EXERCISE }]));
    open();
    expect(kits[0]).toBe("Machine");
  });

  it("tells a screen already up when they come after its workouts", async () => {
    delayListeners(1);
    seedFirestore({ [`users/u1/customExercises/${ID}`]: EXERCISE });
    open();
    expect(kits[0]).toBeUndefined();
    expect(await screen.findByText("Machine")).toBeInTheDocument();
  });

  it("moves what the phone kept to the account", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    localStorage.setItem(
      "u1:tropos.lifting.customExercises",
      JSON.stringify([{ id: ID, ...EXERCISE }])
    );
    open();
    await vi.waitFor(() =>
      expect(allPaths()).toEqual([`users/u1/customExercises/${ID}`])
    );
  });
});
