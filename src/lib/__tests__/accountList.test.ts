// @vitest-environment jsdom
/**
 * The lists a person adds to: the account's, with a copy on the phone, and
 * the one-time move of what a phone kept before the account had them.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const signedIn = vi.hoisted(() => ({
  currentUser: { uid: "u1" } as { uid: string } | null,
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: signedIn }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { collection, deleteDoc, doc, Timestamp } from "firebase/firestore";
import { forgetAccountLists } from "@/lib/accountList";
import {
  createCustomExercise,
  customExerciseList,
  deleteCustomExercise,
  readCustomExercises,
  updateCustomExercise,
  useCustomExercises,
} from "@/lib/customExercises";
import { getExerciseById } from "@/lib/exercises";
import { db } from "@/lib/firebase";
import { removeKeysForUid } from "@/lib/localStore";
import { copyPhoneListsUp, keepCopyingUp } from "@/lib/phoneListsCopyUp";
import { toast } from "@/lib/toast";
import {
  allPaths,
  deferReads,
  delayListeners,
  failNextFirestore,
  flushSnapshots,
  pendingReads,
  readDoc,
  readLog,
  rejectRead,
  releaseRead,
  resetFirestore,
  resumeReads,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
  writeLog,
} from "@/test/firestoreHarness";

const FOLDER = "users/u1/customExercises";
const PHONE_KEY = "u1:tropos.lifting.customExercises";
const COPY_KEY = "u1:tropos.list.customExercises";

/** An exercise as the app kept it on the phone. */
const kept = (n: number) => ({
  id: `custom-lift-${n}`,
  name: `Lift ${n}`,
  category: "Legs",
  muscleGroup: "Quadriceps & Glutes",
  equipment: "Machine",
  caloriesPerMinute: 6.5,
  custom: true,
  createdAtMs: 1_000 + n,
});
/** The same one in the account. */
const inAccount = (n: number, over: Record<string, unknown> = {}) => {
  const { id: _id, custom: _custom, ...fields } = kept(n);
  return { ...fields, ...over };
};
const MARK = { deletedAt: Timestamp.now() };

const phoneKeeps = (...ns: number[]) =>
  localStorage.setItem(PHONE_KEY, JSON.stringify(ns.map(kept)));
const names = () => readCustomExercises("u1").map((ex) => ex.name);
const waiting = () =>
  (JSON.parse(localStorage.getItem(PHONE_KEY) ?? "[]") as { id: string }[]).map(
    (ex) => ex.id
  );
const online = (value: boolean) =>
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(value);

const mounted = async (uid = "u1") => {
  const view = renderHook(() => useCustomExercises(uid));
  await flushSnapshots();
  return view;
};

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  signedIn.currentUser = { uid: "u1" };
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("what a phone kept is moved to the account once", () => {
  it("under the ids it had, and then the phone's old list is gone", async () => {
    phoneKeeps(2, 1);
    await copyPhoneListsUp("u1");

    expect(allPaths()).toEqual([
      `${FOLDER}/custom-lift-1`,
      `${FOLDER}/custom-lift-2`,
    ]);
    expect(readDoc(`${FOLDER}/custom-lift-1`)).toEqual(inAccount(1));
    expect(localStorage.getItem(PHONE_KEY)).toBeNull();
    expect(names()).toEqual(["Lift 2", "Lift 1"]);
  });

  it("and asks nothing of the server ever after", async () => {
    phoneKeeps(1);
    await copyPhoneListsUp("u1");
    const [asked, wrote] = [readLog().length, writeLog().length];
    resetListsAsOnRestart();
    await copyPhoneListsUp("u1");
    expect(readLog()).toHaveLength(asked);
    expect(writeLog()).toHaveLength(wrote);
  });

  it("shows them meanwhile, offline too", async () => {
    online(false);
    phoneKeeps(1);
    await copyPhoneListsUp("u1");
    expect(names()).toEqual(["Lift 1"]);
    expect(getExerciseById("custom-lift-1")?.equipment).toBe("Machine");
    expect(allPaths()).toEqual([]);
    expect(waiting()).toEqual(["custom-lift-1"]);
  });

  it("when the connection comes back", async () => {
    const onLine = online(false);
    phoneKeeps(1);
    const stop = keepCopyingUp("u1");
    await flushSnapshots();
    expect(allPaths()).toEqual([]);

    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(waiting()).toEqual([]));
    expect(allPaths()).toEqual([`${FOLDER}/custom-lift-1`]);
    stop();
  });

  it("leaves alone what the account already has, and takes its version", async () => {
    phoneKeeps(1);
    seedFirestore({
      [`${FOLDER}/custom-lift-1`]: inAccount(1, { name: "Hack Squat" }),
    });
    await copyPhoneListsUp("u1");
    expect(readDoc(`${FOLDER}/custom-lift-1`)).toEqual(
      inAccount(1, { name: "Hack Squat" })
    );
    expect(writeLog()).toEqual([]);
    expect(names()).toEqual(["Hack Squat"]);
    expect(waiting()).toEqual([]);
  });

  it("does not bring back what was deleted on another phone", async () => {
    phoneKeeps(1, 2);
    seedFirestore({ [`${FOLDER}/custom-lift-1`]: MARK });
    await copyPhoneListsUp("u1");
    expect(readDoc(`${FOLDER}/custom-lift-1`)).toEqual(MARK);
    expect(names()).toEqual(["Lift 2"]);
    expect(waiting()).toEqual([]);
  });

  it("goes on from where it stopped", async () => {
    phoneKeeps(1, 2, 3);
    deferReads();
    const run = copyPhoneListsUp("u1");
    await vi.waitFor(() => expect(pendingReads()).toHaveLength(1));
    releaseRead();
    await vi.waitFor(() => expect(pendingReads()).toHaveLength(1));
    // The connection drops with one of the three in the account.
    rejectRead();
    await run;
    resumeReads();
    expect(allPaths()).toHaveLength(1);
    expect(waiting()).toHaveLength(2);
    expect(names()).toHaveLength(3);

    resetListsAsOnRestart();
    expect(names()).toHaveLength(3);
    await copyPhoneListsUp("u1");
    expect(allPaths()).toHaveLength(3);
    expect(names()).toHaveLength(3);
    expect(waiting()).toEqual([]);
  });

  it("shows one just copied through an answer given before it landed", async () => {
    phoneKeeps(1);
    setSnapshotMetadata(FOLDER, { fromCache: true });
    await mounted();
    await copyPhoneListsUp("u1");
    // Nothing in the app removes a document: this is the server's list as it
    // stood a moment earlier, arriving late.
    const landed = readDoc(`${FOLDER}/custom-lift-1`)!;
    await deleteDoc(doc(collection(db, FOLDER), "custom-lift-1"));
    setSnapshotMetadata(FOLDER, { fromCache: false });
    await flushSnapshots();
    expect(names()).toEqual(["Lift 1"]);

    seedFirestore({ [`${FOLDER}/custom-lift-1`]: landed });
    await flushSnapshots();
    seedFirestore({ [`${FOLDER}/custom-lift-1`]: MARK });
    await flushSnapshots();
    expect(names()).toEqual([]);
  });

  it("finishes one that was in the account but still on the phone's list", async () => {
    phoneKeeps(1);
    await copyPhoneListsUp("u1");
    const wrote = writeLog().length;
    // Closed after the account had it, before the phone's list was cleared.
    phoneKeeps(1);
    resetListsAsOnRestart();
    await copyPhoneListsUp("u1");
    expect(writeLog()).toHaveLength(wrote);
    expect(names()).toEqual(["Lift 1"]);
    expect(waiting()).toEqual([]);
  });

  it("stops when another account signs in, and goes on when it is back", async () => {
    phoneKeeps(1, 2);
    deferReads();
    const run = copyPhoneListsUp("u1");
    await vi.waitFor(() => expect(pendingReads()).toHaveLength(1));
    signedIn.currentUser = { uid: "u2" };
    resumeReads();
    releaseRead();
    await run;
    expect(allPaths()).toEqual([`${FOLDER}/custom-lift-1`]);
    expect(waiting()).toEqual(["custom-lift-2"]);
    expect(readCustomExercises("u2")).toEqual([]);

    signedIn.currentUser = { uid: "u1" };
    await copyPhoneListsUp("u1");
    expect(allPaths()).toHaveLength(2);
  });

  it("keeps one the server refuses on the phone, and moves the others", async () => {
    phoneKeeps(1, 2);
    failNextFirestore("commit", { code: "permission-denied" });
    await copyPhoneListsUp("u1");
    expect(unfiredFailures()).toEqual([]);
    expect(allPaths()).toEqual([`${FOLDER}/custom-lift-2`]);
    expect(waiting()).toEqual(["custom-lift-1"]);
    expect(names()).toHaveLength(2);
  });

  it("keeps two of the same name from two phones", async () => {
    seedFirestore({ [`${FOLDER}/custom-lift-7`]: inAccount(7) });
    localStorage.setItem(
      PHONE_KEY,
      JSON.stringify([{ ...kept(1), name: "Lift 7" }])
    );
    await copyPhoneListsUp("u1");
    await mounted();
    expect(names()).toEqual(["Lift 7", "Lift 7"]);
    expect(allPaths()).toHaveLength(2);
  });

  it("does not put back one deleted here while it waited", async () => {
    phoneKeeps(1);
    deleteCustomExercise("u1", "custom-lift-1");
    expect(names()).toEqual([]);
    expect(waiting()).toEqual([]);
    await copyPhoneListsUp("u1");
    expect(Object.keys(readDoc(`${FOLDER}/custom-lift-1`)!)).toEqual([
      "deletedAt",
    ]);
  });

  it("shows one still waiting beside the account's own answer", async () => {
    phoneKeeps(1);
    seedFirestore({ [`${FOLDER}/custom-lift-2`]: inAccount(2) });
    await mounted();
    expect(names()).toEqual(["Lift 2", "Lift 1"]);
  });
});

describe("the account's list and the phone's copy", () => {
  it("comes to a new phone, and is there the next time with no signal", async () => {
    seedFirestore({ [`${FOLDER}/custom-lift-1`]: inAccount(1) });
    const { result, unmount } = await mounted();
    expect(result.current.exercises).toMatchObject([
      { id: "custom-lift-1", name: "Lift 1", custom: true },
    ]);
    unmount();

    // Reopened offline: Firestore has no confirmed answer to give.
    resetListsAsOnRestart();
    setSnapshotMetadata(FOLDER, { fromCache: true });
    const again = renderHook(() => useCustomExercises("u1"));
    expect(again.result.current.exercises.map((ex) => ex.name)).toEqual([
      "Lift 1",
    ]);
  });

  it("is not emptied by an answer the server has not confirmed", async () => {
    localStorage.setItem(COPY_KEY, JSON.stringify([kept(1)]));
    setSnapshotMetadata(FOLDER, { fromCache: true });
    await mounted();
    expect(names()).toEqual(["Lift 1"]);

    // The server's word, that there is nothing, changes only the metadata.
    await act(async () => setSnapshotMetadata(FOLDER, { fromCache: false }));
    await flushSnapshots();
    expect(names()).toEqual([]);
  });

  it("follows an add, a change and a delete made on another phone", async () => {
    const { result } = await mounted();
    const shown = () => result.current.exercises.map((ex) => ex.name);
    seedFirestore({ [`${FOLDER}/custom-lift-1`]: inAccount(1) });
    await flushSnapshots();
    expect(shown()).toEqual(["Lift 1"]);
    seedFirestore({
      [`${FOLDER}/custom-lift-1`]: inAccount(1, { name: "Hack Squat" }),
    });
    await flushSnapshots();
    expect(shown()).toEqual(["Hack Squat"]);
    expect(getExerciseById("custom-lift-1")?.name).toBe("Hack Squat");
    seedFirestore({ [`${FOLDER}/custom-lift-1`]: MARK });
    await flushSnapshots();
    expect(shown()).toEqual([]);
    expect(getExerciseById("custom-lift-1")).toBeUndefined();
  });

  it("saves an add and a change whole, and a delete as a mark", async () => {
    await mounted();
    const made = createCustomExercise("u1", {
      name: "Pendulum Squat",
      category: "Legs",
      equipment: "Machine",
    })!;
    const path = `${FOLDER}/${made.id}`;
    const { id: _id, custom: _custom, ...fields } = made;
    expect(readDoc(path)).toEqual(fields);

    updateCustomExercise("u1", made.id, {
      name: "Belt Squat",
      category: "Legs",
      equipment: "Machine",
      tip: "Feet low",
    });
    expect(readDoc(path)).toEqual({
      ...fields,
      name: "Belt Squat",
      tip: "Feet low",
    });

    deleteCustomExercise("u1", made.id);
    expect(Object.keys(readDoc(path)!)).toEqual(["deletedAt"]);
    expect(names()).toEqual([]);
  });

  it("writes nothing for an account that is not signed in", () => {
    signedIn.currentUser = { uid: "u2" };
    expect(
      createCustomExercise("u1", {
        name: "Belt Squat",
        category: "Legs",
        equipment: "Machine",
      })
    ).toBeNull();
    customExerciseList.remove("u1", "custom-lift-1");
    expect(writeLog()).toEqual([]);
    expect(names()).toEqual([]);
  });

  it("says so when the server refuses a save", async () => {
    await mounted();
    failNextFirestore("setDoc", { code: "permission-denied" });
    createCustomExercise("u1", {
      name: "Belt Squat",
      category: "Legs",
      equipment: "Machine",
    });
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn’t save. Try again.")
    );
  });

  it("asks again after a read that failed, once a screen joins", async () => {
    seedFirestore({ [`${FOLDER}/custom-lift-1`]: inAccount(1) });
    failNextFirestore("onSnapshot", { path: FOLDER });
    // The SDK never fails a listener before it has handed it back.
    delayListeners(1);
    await mounted();
    await vi.waitFor(() => expect(unfiredFailures()).toEqual([]));
    expect(names()).toEqual([]);
    await mounted();
    await vi.waitFor(() => expect(names()).toEqual(["Lift 1"]));
  });

  it("leaves nothing on the phone once the account is deleted", async () => {
    phoneKeeps(1);
    seedFirestore({ [`${FOLDER}/custom-lift-2`]: inAccount(2) });
    await mounted();
    expect(localStorage.getItem(COPY_KEY)).not.toBeNull();
    localStorage.setItem("u2:tropos.lifting.customExercises", "[]");
    removeKeysForUid("u1");
    expect({ ...localStorage }).toEqual({
      "u2:tropos.lifting.customExercises": "[]",
    });
  });

  it("lets go of the account left, and of no other", async () => {
    seedFirestore({ [`${FOLDER}/custom-lift-1`]: inAccount(1) });
    await mounted();
    const held = readCustomExercises("u1");
    forgetAccountLists();
    expect(readCustomExercises("u1")).toBe(held);
    signedIn.currentUser = { uid: "u2" };
    forgetAccountLists();
    expect(readCustomExercises("u1")).not.toBe(held);
    expect(readCustomExercises("u2")).toEqual([]);
    expect(getExerciseById("custom-lift-1")).toBeUndefined();
  });
});

/** The app closed and opened again: what is in memory is gone. */
function resetListsAsOnRestart() {
  const was = signedIn.currentUser;
  signedIn.currentUser = null;
  forgetAccountLists();
  signedIn.currentUser = was;
}
