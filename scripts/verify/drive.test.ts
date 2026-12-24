import { describe, expect, it } from "vitest";
import { sessionOnly } from "./drive";

describe("the saved sign-in", () => {
  it("keeps the session and leaves Firestore's cache behind", () => {
    const state = {
      cookies: [],
      origins: [
        {
          origin: "http://127.0.0.1:4173",
          localStorage: [
            { name: "theme", value: "dark" },
            { name: "firestore_clients_firestore/[DEFAULT]/demo", value: "{}" },
          ],
          indexedDB: [
            { name: "firebaseLocalStorageDb", version: 1, stores: [] },
            { name: "firestore/[DEFAULT]/demo-tropos/main", version: 17 },
          ],
        },
      ],
    };
    const [origin] = sessionOnly(
      state as unknown as Parameters<typeof sessionOnly>[0]
    ).origins;
    expect(origin.localStorage.map(({ name }) => name)).toEqual(["theme"]);
    expect(
      (origin as unknown as { indexedDB: { name: string }[] }).indexedDB.map(
        ({ name }) => name
      )
    ).toEqual(["firebaseLocalStorageDb"]);
  });
});
