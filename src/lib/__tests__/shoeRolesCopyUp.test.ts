// @vitest-environment jsdom
/**
 * The roles a phone kept for its pairs, moved onto the pairs once.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const signedIn = vi.hoisted(() => ({
  currentUser: { uid: "u1" } as { uid: string } | null,
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: signedIn }));

import { copyPhoneListsUp } from "@/lib/phoneListsCopyUp";
import {
  failNextFirestore,
  readDoc,
  readLog,
  resetFirestore,
  seedFirestore,
  writeLog,
} from "@/test/firestoreHarness";

const KEY = "u1:tropos.running.shoeRoles";
const phoneKeeps = (roles: Record<string, unknown>) =>
  localStorage.setItem(KEY, JSON.stringify(roles));
const pair = (id: string) => `users/u1/shoes/${id}`;

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  signedIn.currentUser = { uid: "u1" };
});

describe("a phone's shoe roles", () => {
  it("go onto their pairs, and then only the pairs have them", async () => {
    phoneKeeps({ a: "race", b: "daily" });
    seedFirestore({
      [pair("a")]: { name: "Vaporfly", totalKm: 42 },
      [pair("b")]: { name: "Pegasus", totalKm: 300 },
    });
    await copyPhoneListsUp("u1");
    expect(readDoc(pair("a"))).toEqual({
      name: "Vaporfly",
      totalKm: 42,
      role: "race",
    });
    expect(readDoc(pair("b"))?.role).toBe("daily");
    expect(localStorage.getItem(KEY)).toBeNull();

    const [asked, wrote] = [readLog().length, writeLog().length];
    await copyPhoneListsUp("u1");
    expect(readLog()).toHaveLength(asked);
    expect(writeLog()).toHaveLength(wrote);
  });

  it("leave a role the pair has, and one taken off it", async () => {
    phoneKeeps({ a: "race", b: "daily" });
    seedFirestore({
      [pair("a")]: { name: "Vaporfly", role: "tempo" },
      [pair("b")]: { name: "Pegasus", role: null },
    });
    await copyPhoneListsUp("u1");
    expect(readDoc(pair("a"))?.role).toBe("tempo");
    expect(readDoc(pair("b"))?.role).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("bring back no pair that has gone", async () => {
    phoneKeeps({ gone: "race" });
    await copyPhoneListsUp("u1");
    expect(writeLog()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("wait for a connection, and for their own account", async () => {
    phoneKeeps({ a: "race", b: "daily" });
    seedFirestore({ [pair("a")]: { name: "A" }, [pair("b")]: { name: "B" } });
    failNextFirestore("getDoc", { path: pair("b"), code: "unavailable" });
    await copyPhoneListsUp("u1");
    expect(readDoc(pair("a"))?.role).toBe("race");
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ b: "daily" });

    signedIn.currentUser = { uid: "u2" };
    await copyPhoneListsUp("u1");
    expect(readDoc(pair("b"))).toEqual({ name: "B" });

    signedIn.currentUser = { uid: "u1" };
    await copyPhoneListsUp("u1");
    expect(readDoc(pair("b"))?.role).toBe("daily");
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
