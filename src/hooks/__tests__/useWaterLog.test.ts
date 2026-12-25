/** Water reads plus the durable optimistic queue across navigation and days. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  functions: {},
  auth: {
    get currentUser() {
      return mockUser;
    },
  },
}));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

let mockProfile: Record<string, unknown> | null = {};
let mockUser: { uid: string } | null = { uid: "u1" };
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: mockUser, profile: mockProfile }),
  useUid: () => ({ user: mockUser, profile: mockProfile }).user?.uid ?? null,
}));

import { dropLingeringStreams } from "@/lib/sharedStreamRegistry";
import { flushWater, pendingWater } from "@/lib/waterActions";
import { activeSharedWaterStreamCount, useWaterLog } from "../useWaterLog";
import {
  seedFirestore,
  failNextFirestore,
  resetFirestore,
  readDoc,
  flushSnapshots,
} from "@/test/firestoreHarness";
import { localDateString } from "@/lib/dateHelpers";
import { scopedKey, writeJson } from "@/lib/localStore";

const TODAY = localDateString();
const PATH = `users/u1/waterLog/${TODAY}`;

/** Wait until the current server total is available. */
async function mountSettled() {
  const { result } = renderHook(() => useWaterLog());
  await waitFor(() => expect(result.current.loading).toBe(false));
  return result;
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  vi.clearAllMocks();
  mockUser = { uid: "u1" };
  mockProfile = {};
});

afterEach(async () => {
  await flushWater("u1");
  vi.useRealTimers();
});

describe("reading today", () => {
  it("starts at zero when nothing is logged", async () => {
    const { result } = renderHook(() => useWaterLog());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ml).toBe(0);
  });

  it("reads today's document", async () => {
    seedFirestore({ [PATH]: { ml: 750, targetMl: 2000 } });
    const { result } = renderHook(() => useWaterLog());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ml).toBe(750);
  });

  it("migrates a legacy glasses-only document forward", async () => {
    // Days logged before the ml model must still render, not read as zero.
    seedFirestore({ [PATH]: { glasses: 3 } });
    const { result } = renderHook(() => useWaterLog());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ml).toBe(750); // 3 × 250
  });
});

describe("target", () => {
  it("defaults to 2 L when the profile has no preference", async () => {
    const { result } = renderHook(() => useWaterLog());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.target).toBe(2000);
  });

  it("derives from the legacy glasses target", async () => {
    mockProfile = { targetWaterGlasses: 10 };
    const { result } = renderHook(() => useWaterLog());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.target).toBe(2500); // 10 × 250
  });
});

describe("logging", () => {
  it("updates only after local persistence, then syncs without a debounce", async () => {
    const result = await mountSettled();

    act(() => result.current.logWater(250));
    expect(result.current.ml).toBe(250); // optimistic, no await
    expect(readDoc(PATH)).toBeUndefined(); // not yet written

    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(PATH)).toMatchObject({ ml: 250, targetMl: 2000 });
  });

  it("preserves every tap in a burst", async () => {
    // Tapping + four times must not cost four writes.
    const result = await mountSettled();

    act(() => result.current.logWater(250));
    act(() => result.current.logWater(250));
    act(() => result.current.logWater(250));
    act(() => result.current.logWater(250));
    expect(result.current.ml).toBe(1000);

    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(PATH)).toMatchObject({ ml: 1000 });
  });

  it("lists each drink and takes back the one it is asked for", async () => {
    /* The receipts have always held one record per tap; until the
       sheet grew a log nothing read them back, and the only way to
       remove water was subtracting an abstract amount — which takes
       back the wrong drink whenever the sizes differ. */
    const result = await mountSettled();

    act(() => result.current.logWater(500));
    act(() => result.current.logWater(250));
    expect(result.current.ml).toBe(750);
    // Newest first, and present on the tap rather than a round-trip later.
    expect(result.current.drinks.map((d) => d.ml)).toEqual([250, 500]);

    const bottle = result.current.drinks[1];
    act(() => {
      expect(result.current.removeDrink(bottle.id)).toBe(true);
    });
    expect(result.current.ml).toBe(250);
    expect(result.current.drinks.map((d) => d.ml)).toEqual([250]);

    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(PATH)).toMatchObject({ ml: 250 });
  });

  it("removing the same drink twice takes it back once", async () => {
    /* A second press — a double tap, or an undo from two devices —
       must not subtract the drink again. `applyWaterAction` no-ops on a
       receipt already marked undone; this pins that the hook's path
       inherits it rather than routing around it. */
    const result = await mountSettled();
    act(() => result.current.logWater(500));
    const drink = result.current.drinks[0];

    act(() => {
      result.current.removeDrink(drink.id);
      result.current.removeDrink(drink.id);
    });
    expect(result.current.ml).toBe(0);

    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(PATH)).toMatchObject({ ml: 0 });
  });

  it("clamps at zero so the − button can't go negative", async () => {
    seedFirestore({ [PATH]: { ml: 250, targetMl: 2000 } });
    const { result } = renderHook(() => useWaterLog());
    await waitFor(() => expect(result.current.ml).toBe(250));

    act(() => result.current.logWater(-1000));
    expect(result.current.ml).toBe(0);
  });

  it("setWater replaces rather than accumulates", async () => {
    seedFirestore({ [PATH]: { ml: 500, targetMl: 2000 } });
    const { result } = renderHook(() => useWaterLog());
    await waitFor(() => expect(result.current.ml).toBe(500));

    act(() => result.current.setWater(1750));
    expect(result.current.ml).toBe(1750);
  });

  it("does not let its OWN write echo back over the local value", async () => {
    // The skipNextSnapshot handshake. Without it the listener re-fires with
    // the just-written value and can clobber a tap made in between.
    const result = await mountSettled();

    act(() => result.current.logWater(500));
    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(PATH)).toMatchObject({ ml: 500 }); // write landed

    vi.useRealTimers();
    await flushSnapshots(); // its snapshot is swallowed…
    expect(result.current.ml).toBe(500); // …local value intact
  });

  it("progress reflects consumption against target", async () => {
    mockProfile = { targetWaterGlasses: 8 }; // 2000ml
    seedFirestore({ [PATH]: { ml: 1000 } });
    const { result } = renderHook(() => useWaterLog());
    await waitFor(() => expect(result.current.ml).toBe(1000));
    expect(result.current.progress).toBeCloseTo(0.5, 5);
  });
});

describe("repeat and correction amount", () => {
  it("remembers a custom drink across remount and subtracts that exact amount", async () => {
    seedFirestore({ [PATH]: { ml: 1000, targetMl: 2000 } });
    writeJson(scopedKey("tropos-water-serving", "u1"), 750);
    const offline = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      const view = renderHook(() => useWaterLog());
      await waitFor(() => expect(view.result.current.ml).toBe(1000));
      expect(view.result.current.servingMl).toBe(750);

      act(() => expect(view.result.current.logWater(375)).toBe(true));
      expect(view.result.current.ml).toBe(1375);
      expect(view.result.current.servingMl).toBe(375);
      view.unmount();

      const reopened = renderHook(() => useWaterLog());
      await waitFor(() => expect(reopened.result.current.ml).toBe(1375));
      expect(reopened.result.current.servingMl).toBe(375);
      act(() =>
        reopened.result.current.logWater(-reopened.result.current.servingMl)
      );
      expect(reopened.result.current.ml).toBe(1000);
      expect(pendingWater("u1").map((entry) => entry.delta)).toEqual([
        375, -375,
      ]);
      reopened.unmount();
    } finally {
      offline.mockRestore();
    }
    await flushWater("u1");
    expect(readDoc(PATH)).toMatchObject({ ml: 1000 });
  });

  it("keeps the previous amount when the drink cannot be stored", async () => {
    seedFirestore({ [PATH]: { ml: 1000, targetMl: 2000 } });
    writeJson(scopedKey("tropos-water-serving", "u1"), 750);
    const view = renderHook(() => useWaterLog());
    await waitFor(() => expect(view.result.current.ml).toBe(1000));
    const blockedStorage = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("Storage full", "QuotaExceededError");
      });
    try {
      act(() => expect(view.result.current.logWater(375)).toBe(false));
      view.rerender();
      expect(view.result.current.ml).toBe(1000);
      expect(view.result.current.servingMl).toBe(750);
      expect(pendingWater("u1")).toEqual([]);
    } finally {
      blockedStorage.mockRestore();
    }
  });
});

describe("signed out", () => {
  it("reports zero and stops loading", async () => {
    mockUser = null;
    const { result } = renderHook(() => useWaterLog());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ml).toBe(0);
  });
});

describe("navigation and account boundaries", () => {
  it("a tap survives immediate unmount", async () => {
    const view = renderHook(() => useWaterLog());
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    act(() => view.result.current.logWater(500));
    view.unmount();
    await flushWater("u1");
    expect(readDoc(PATH)?.ml).toBe(500);
  });
  it("keeps offline entries on their original day after midnight", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-05T23:59:00"));
    const view = renderHook(() => useWaterLog());
    await flushSnapshots();
    act(() => view.result.current.logWater(500));
    vi.setSystemTime(new Date("2026-09-06T00:01:00"));
    act(() => window.dispatchEvent(new Event("focus")));
    await flushSnapshots();
    expect(view.result.current.ml).toBe(0);
    expect(pendingWater("u1")[0].date).toBe("2026-09-05");
    act(() => view.result.current.logWater(250));
    expect(view.result.current.ml).toBe(250);
    vi.restoreAllMocks();
  });
  it("takes a drink back from the day it was drunk, just past midnight", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-05T23:59:00"));
    const view = renderHook(() => useWaterLog());
    await flushSnapshots();
    act(() => view.result.current.logWater(500));
    const drink = view.result.current.drinks[0];
    // Midnight passes before the hook's day moves on: the list still
    // shows the 5th's drinks.
    vi.setSystemTime(new Date("2026-09-06T00:00:30"));
    act(() => {
      view.result.current.removeDrink(drink.id);
    });
    const undo = pendingWater("u1").find((a) => a.undoOf === drink.id);
    expect(undo?.date).toBe("2026-09-05");
    vi.restoreAllMocks();
  });

  it("does not display another account's optimistic entries or serving preference", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const view = renderHook(() => useWaterLog());
    await flushSnapshots();
    act(() => {
      view.result.current.logWater(500);
    });
    mockUser = { uid: "u2" };
    view.rerender();
    await flushSnapshots();
    expect(view.result.current.ml).toBe(0);
    expect(view.result.current.servingMl).toBe(250);
    vi.restoreAllMocks();
  });
});

describe("sync status", () => {
  /* The reported defect: every tap made the water tile grow by a status
     line and a 44px Retry button until the write landed, and the
     items-stretch tile grid resized the weight tile with it. syncStatus is
     read while the queue is genuinely non-empty — the pendingWater
     assertion above it proves the flush has not landed yet, which is the
     window the old copy rendered in. Asserting only after the flush would
     pass with the bug still present. */
  it("says nothing while an ordinary add is still in flight", async () => {
    const result = await mountSettled();
    act(() => result.current.logWater(250));

    expect(pendingWater("u1")).toHaveLength(1);
    expect(result.current.ml).toBe(250);
    expect(result.current.syncStatus).toBe("");

    await waitFor(() => expect(pendingWater("u1")).toHaveLength(0));
    expect(result.current.syncStatus).toBe("");
  });

  it("says an offline entry is held on the device", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const result = await mountSettled();
    act(() => result.current.logWater(250));

    expect(pendingWater("u1")).toHaveLength(1);
    await waitFor(() =>
      expect(result.current.syncStatus).toContain("Saved on this device")
    );
    vi.restoreAllMocks();
  });
});

it("retry restores a failed live read", async () => {
  seedFirestore({ [PATH]: { ml: 750 } });
  failNextFirestore("onSnapshot");
  const { result } = renderHook(() => useWaterLog());
  await waitFor(() =>
    expect(result.current.syncStatus).toContain("Couldn’t sync")
  );
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.ml).toBe(750));
  expect(result.current.syncStatus).toBe("");
});

/* The Food diary's water row (Mob2, call 2): water for the day on
   screen, past days included, into that day's own document. */
describe("a named day", () => {
  const PAST = localDateString(
    new Date(new Date().setDate(new Date().getDate() - 3))
  );
  const PAST_PATH = `users/u1/waterLog/${PAST}`;

  it("reads and adds to that day, leaving today alone", async () => {
    seedFirestore({
      [PAST_PATH]: { ml: 500, targetMl: 2500 },
      [PATH]: { ml: 1000, targetMl: 2000 },
    });
    const { result } = renderHook(() => useWaterLog(PAST));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ml).toBe(500);

    act(() => result.current.logWater(250));
    expect(result.current.ml).toBe(750);
    await act(async () => {
      await flushWater("u1");
    });
    // That day's target stays the one it was counted against.
    expect(readDoc(PAST_PATH)).toMatchObject({ ml: 750, targetMl: 2500 });
    expect(readDoc(PATH)).toMatchObject({ ml: 1000 });
  });

  it("takes back a drink on that day", async () => {
    const { result } = renderHook(() => useWaterLog(PAST));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.logWater(500));
    await act(async () => {
      await flushWater("u1");
    });
    const [drink] = result.current.drinks;
    act(() => result.current.removeDrink(drink.id));
    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(PAST_PATH)).toMatchObject({ ml: 0 });
    expect(readDoc(PATH)).toBeUndefined();
  });

  it("gives a day with no water yet the current target", async () => {
    const { result } = renderHook(() => useWaterLog(PAST));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.logWater(250));
    await act(async () => {
      await flushWater("u1");
    });
    expect(readDoc(PAST_PATH)).toMatchObject({ ml: 250, targetMl: 2000 });
  });

  it("shares one live Firestore listener across concurrent consumers of the same day", async () => {
    seedFirestore({ [PATH]: { ml: 500, targetMl: 2000 } });
    const first = renderHook(() => useWaterLog());
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    expect(activeSharedWaterStreamCount()).toBe(1);

    const second = renderHook(() => useWaterLog());
    expect(second.result.current.loading).toBe(false);
    expect(second.result.current.ml).toBe(500);
    expect(activeSharedWaterStreamCount()).toBe(1);

    first.unmount();
    expect(activeSharedWaterStreamCount()).toBe(1);
    second.unmount();
    // Kept a while for the next look at Home, then gone with the account.
    expect(activeSharedWaterStreamCount()).toBe(1);
    dropLingeringStreams(null);
    expect(activeSharedWaterStreamCount()).toBe(0);
  });
});
