/**
 * A call made for one account (src/lib/accountCall.ts), and the name the
 * server checks it by (functions/lib/expectedAccount.js).
 */
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  auth: { currentUser: null as { uid: string } | null },
  run: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ auth: h.auth, functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => h.run }));

import {
  AccountChangedError,
  assertAccount,
  callForAccount,
} from "../accountCall";

const require = createRequire(import.meta.url);
const {
  requestForAccount,
} = require("../../../functions/lib/expectedAccount.js");

const signIn = (uid: string | null) => {
  h.auth.currentUser = uid ? { uid } : null;
};
/** Someone else signs in while the call is out, then it ends as `end`. */
const duringSwitch = (end: () => unknown) =>
  h.run.mockImplementationOnce(async () => {
    signIn("alex");
    return end();
  });

beforeEach(() => {
  h.run.mockReset().mockResolvedValue({ data: { ok: true } });
  signIn("sam");
});

describe("callForAccount", () => {
  it("names the account it is for, as the server reads it", async () => {
    const answer = await callForAccount("sam", "configurePlan", { days: 3 });
    expect(answer).toEqual({ ok: true });
    expect(h.run).toHaveBeenCalledWith({ days: 3, expectedUid: "sam" });

    const sent = h.run.mock.calls[0][0];
    class Refused extends Error {}
    expect(requestForAccount(sent, "sam", Refused)).toEqual({ days: 3 });
    expect(() => requestForAccount(sent, "alex", Refused)).toThrow(Refused);
  });

  it("sends nothing once another account, or none, is signed in", async () => {
    for (const now of ["alex", null]) {
      signIn(now);
      await expect(callForAccount("sam", "x", {})).rejects.toMatchObject({
        name: "AccountChangedError",
        done: false,
      });
    }
    expect(h.run).not.toHaveBeenCalled();
  });

  it("keeps the answer from the next person's screens, and says it was done", async () => {
    duringSwitch(() => ({ data: { inviterName: "Lee" } }));
    const err = await callForAccount("sam", "x", {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AccountChangedError);
    expect(err).toMatchObject({ done: true });
  });

  it("keeps a failure from them too", async () => {
    duringSwitch(() => {
      throw new Error("Couldn’t save");
    });
    await expect(callForAccount("sam", "x", {})).rejects.toMatchObject({
      name: "AccountChangedError",
      done: false,
    });
  });

  it("passes on a failure while the account stays", async () => {
    const refused = Object.assign(new Error("no"), { code: "functions/x" });
    h.run.mockRejectedValueOnce(refused);
    await expect(callForAccount("sam", "x", {})).rejects.toBe(refused);
  });
});

it("assertAccount holds the steps after a wait", () => {
  expect(() => assertAccount("sam")).not.toThrow();
  signIn("alex");
  expect(() => assertAccount("sam")).toThrow(AccountChangedError);
});
