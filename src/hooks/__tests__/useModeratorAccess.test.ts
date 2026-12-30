/**
 * useModeratorAccess — who sees the moderation page and the row to it. A
 * record the server wrote opens it with no new build, and its going closes
 * it; a phone that cannot ask says so rather than calling someone no
 * moderator.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { deleteDoc, doc } from "firebase/firestore";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/errorReporting", () => ({ captureError: vi.fn() }));
vi.mock("@/lib/adminAuth", () => ({
  isAdminUid: (uid: string | null) => uid === "owner",
}));

import { canModerate, useModeratorAccess } from "../useModeratorAccess";
import { db } from "@/lib/firebase";
import {
  delayListeners,
  failNextFirestore,
  flushSnapshots,
  readLog,
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
} from "@/test/firestoreHarness";

const path = "users/me/_engine/moderator";
const RECORD = { role: "moderator", addedBy: "owner" };
const access = (uid: string | null) =>
  renderHook(({ uid }) => useModeratorAccess(uid), { initialProps: { uid } });

beforeEach(() => resetFirestore());

describe("useModeratorAccess", () => {
  it("knows the owner without a read, and nobody signed out", () => {
    expect(access("owner").result.current).toBe("owner");
    expect(access(null).result.current).toBe("none");
    expect(readLog()).toEqual([]);
  });

  it("follows the owner adding someone and removing them", async () => {
    delayListeners();
    const { result } = access("me");
    expect(result.current).toBe("checking");
    await waitFor(() => expect(result.current).toBe("none"));

    seedFirestore({ [path]: RECORD });
    await flushSnapshots();
    expect(result.current).toBe("moderator");

    await deleteDoc(doc(db, path));
    await flushSnapshots();
    expect(result.current).toBe("removed");
  });

  it("goes by the role, not by there being a record", async () => {
    seedFirestore({ [path]: { role: "something-else" } });
    const { result } = access("me");
    await waitFor(() => expect(result.current).toBe("none"));
  });

  it("calls nobody no moderator on the phone's own word", async () => {
    setSnapshotMetadata(path, { fromCache: true });
    const { result } = access("me");
    await waitFor(() => expect(result.current).toBe("unread"));
    setSnapshotMetadata(path, { fromCache: false });
    await flushSnapshots();
    expect(result.current).toBe("none");
  });

  it("says it couldn't be read when the read fails", async () => {
    failNextFirestore("onSnapshot", { path, code: "unavailable" });
    const { result } = access("me");
    await waitFor(() => expect(result.current).toBe("unread"));
  });

  it("holds nothing over to the next account on the phone", async () => {
    delayListeners();
    seedFirestore({ [path]: RECORD });
    const { result, rerender } = access("me");
    await waitFor(() => expect(result.current).toBe("moderator"));
    rerender({ uid: "someone" });
    expect(result.current).toBe("checking");
    await waitFor(() => expect(result.current).toBe("none"));
  });

  it("opens the page for the owner and a moderator alone", () => {
    expect(
      (
        ["checking", "owner", "moderator", "removed", "none", "unread"] as const
      ).filter(canModerate)
    ).toEqual(["owner", "moderator"]);
  });
});
