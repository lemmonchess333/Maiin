// @vitest-environment jsdom — this phone's unsent writes wait in localStorage.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1" } },
}));

import {
  failNextFirestore,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { queueDurableWritesBatch } from "@/lib/offlineQueue";
import { accountDocs, ImportConnectionError } from "../importExisting";

const MEALS = "users/u1/meals";

const online = (onLine: boolean) =>
  Object.defineProperty(navigator, "onLine", {
    value: onLine,
    configurable: true,
  });

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  online(true);
  seedFirestore({
    [`${MEALS}/may`]: { date: "2026-05-01", foodName: "Oats" },
    [`${MEALS}/june`]: { date: "2026-06-01", foodName: "Toast" },
  });
});
afterEach(() => online(true));

describe("what an import finds in the account", () => {
  it("is every document, or the ones of the days asked for", async () => {
    expect([...(await accountDocs("u1", "meals")).keys()].sort()).toEqual([
      "june",
      "may",
    ]);
    const days = { from: "2026-06-01", to: "2026-06-30" };
    expect([...(await accountDocs("u1", "meals", days)).keys()]).toEqual([
      "june",
    ]);
  });

  it("holds what this phone saved and has not sent yet", async () => {
    queueDurableWritesBatch("u1", [
      {
        collectionPath: MEALS,
        docId: "lunch",
        data: { date: "2026-06-02", foodName: "Soup" },
      },
      {
        collectionPath: MEALS,
        docId: "may",
        data: { foodName: "Porridge" },
        merge: true,
      },
    ]);
    const docs = await accountDocs("u1", "meals");
    expect(docs.get("lunch")).toMatchObject({ foodName: "Soup" });
    expect(docs.get("may")).toEqual({
      date: "2026-05-01",
      foodName: "Porridge",
    });
  });

  it("is never a guess: with no answer from the server the import stops", async () => {
    failNextFirestore("getDocs", { path: MEALS, code: "unavailable" });
    await expect(accountDocs("u1", "meals")).rejects.toThrow(
      ImportConnectionError
    );
    online(false);
    await expect(accountDocs("u1", "meals")).rejects.toThrow(
      "Couldn’t check what’s already in your account. Check your connection and try again."
    );
  });
});
