/**
 * The weigh-ins a screen draws, and what it is told when they could not be
 * read: "Couldn’t load your weigh-ins" on Progress is drawn from `failed`,
 * and an empty list with `failed` false asks for a first weigh-in.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ useUid: () => "u1" }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { useBodyweightTrend } from "../useBodyweightTrend";
import { dropLingeringStreams } from "@/lib/sharedStreamRegistry";
import {
  failNextFirestore,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";

const LOGS = "users/u1/bodyweightLogs";

beforeEach(() => {
  dropLingeringStreams(null);
  resetFirestore();
  seedFirestore({
    [`${LOGS}/2026-07-14`]: { date: "2026-07-14", weight: 80 },
  });
});

describe("useBodyweightTrend", () => {
  it("says the read failed, and reads the weigh-ins when asked again", async () => {
    failNextFirestore("getDocs", { path: LOGS });
    const { result } = renderHook(() => useBodyweightTrend());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.failed).toBe(true);

    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    expect(result.current.failed).toBe(false);
  });

  it("keeps the weigh-ins on screen when a later read fails", async () => {
    const { result } = renderHook(() => useBodyweightTrend());
    await waitFor(() => expect(result.current.entries).toHaveLength(1));

    failNextFirestore("getDocs", { path: LOGS });
    await act(async () => {
      result.current.refresh();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current.entries).toHaveLength(1);
    expect(result.current.failed).toBe(false);
  });
});
