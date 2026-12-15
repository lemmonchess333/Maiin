// @vitest-environment jsdom
/**
 * The boot half of clearing a signed-out account's Firestore copy
 * (firestoreCacheClear.ts): firebase.ts clears the persistent cache when,
 * and only when, the last sign-out marked it, and takes the mark so the
 * clear happens once. Driven through the one fake (ADR-0009), which counts
 * the clear requests.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const platformState = vi.hoisted(() => ({ native: false }));
vi.mock("@/lib/platform", () => ({
  isNativePlatform: () => platformState.native,
}));
vi.mock("firebase/firestore");
vi.mock("../firebaseApp", () => ({
  app: {},
  auth: {},
  firebaseConfig: { storageBucket: "bucket" },
}));

const MARK = "tropos.clear-firestore-cache";

/** A fresh module body, as a page load runs it. Returns how many clears
 *  that boot asked for, read from the same fresh fake it used. */
async function boot(): Promise<number> {
  vi.resetModules();
  await import("../firebase");
  const { persistenceClears } = await import("@/test/firestoreHarness");
  return persistenceClears();
}

beforeEach(() => {
  localStorage.clear();
  platformState.native = false;
});

describe("firebase.ts at boot", () => {
  it("clears the cache the last sign-out marked, once", async () => {
    localStorage.setItem(MARK, "1");
    expect(await boot()).toBe(1);
    expect(localStorage.getItem(MARK)).toBeNull();
    // The next page load finds no mark.
    expect(await boot()).toBe(0);
  });

  it("clears nothing without a mark", async () => {
    expect(await boot()).toBe(0);
  });

  it("uses persistentSingleTabManager on native iOS and multi-tab on web", async () => {
    vi.resetModules();
    const firestoreMod = await import("firebase/firestore");
    const singleSpy = vi.spyOn(firestoreMod, "persistentSingleTabManager");
    const multiSpy = vi.spyOn(firestoreMod, "persistentMultipleTabManager");

    platformState.native = true;
    await import("../firebase");
    expect(singleSpy).toHaveBeenCalledOnce();
    expect(multiSpy).not.toHaveBeenCalled();

    singleSpy.mockClear();
    multiSpy.mockClear();
    vi.resetModules();
    const firestoreMod2 = await import("firebase/firestore");
    const singleSpy2 = vi.spyOn(firestoreMod2, "persistentSingleTabManager");
    const multiSpy2 = vi.spyOn(firestoreMod2, "persistentMultipleTabManager");

    platformState.native = false;
    await import("../firebase");
    expect(multiSpy2).toHaveBeenCalledOnce();
    expect(singleSpy2).not.toHaveBeenCalled();
  });
});
