/**
 * What this device hears about a follow: "they accepted your request", an
 * invited friend joining, a block. Each makes the Follow control ask again,
 * or it goes on saying Requested (or Following) until the app restarts. And
 * what nothing says: a Follow button asks again each time it opens.
 * Firestore runs on the one fake (ADR-0009), so the real tray, the real
 * block list and the real follow record meet here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "me" } },
  functions: {},
}));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: false, loading: false }),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "me" } }),
  useUid: () => "me",
}));

import { deleteDoc, doc, Timestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import FollowButton from "@/components/social/FollowButton";
import { useBlockedUsers } from "../useBlockedUsers";
import { __resetFollowStatesForTests, useFollowState } from "../useFollowState";
import { useNotifications } from "../useNotifications";
import {
  flushSnapshots,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";

const REQUEST = "followRequests/maya/users/me";
const FOLLOW = "following/me/users/maya";
const at = (minutesAgo: number) =>
  Timestamp.fromMillis(Date.now() - minutesAgo * 60_000);

beforeEach(() => {
  resetFirestore();
  __resetFollowStatesForTests();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetFirestore();
});

async function land(tree: Record<string, Record<string, unknown>>) {
  await act(async () => {
    seedFirestore(tree);
    await flushSnapshots();
  });
}

describe("the Follow control hears", () => {
  it.each(["follow_accepted", "invite_joined"])(
    "a %s notice, and says Following",
    async (type) => {
      seedFirestore({ [REQUEST]: { requestedAt: at(5) } });
      renderHook(() => useNotifications());
      const follow = renderHook(() => useFollowState("maya"));
      await waitFor(() => expect(follow.result.current.requested).toBe(true));

      seedFirestore({ [FOLLOW]: { followedAt: at(0) } });
      await land({
        "notifications/me/items/n1": {
          type,
          fromUserId: "maya",
          createdAt: at(0),
        },
      });
      await waitFor(() => expect(follow.result.current.following).toBe(true));
    }
  );

  it("nothing in a notice about something else", async () => {
    seedFirestore({ [REQUEST]: { requestedAt: at(5) } });
    renderHook(() => useNotifications());
    const follow = renderHook(() => useFollowState("maya"));
    await waitFor(() => expect(follow.result.current.requested).toBe(true));
    seedFirestore({ [FOLLOW]: { followedAt: at(0) } });
    await land({
      "notifications/me/items/n1": {
        type: "kudos",
        fromUserId: "maya",
        createdAt: at(0),
      },
    });
    expect(follow.result.current.requested).toBe(true);
  });

  it("that they blocked this person: the follow went with it", async () => {
    seedFirestore({ [FOLLOW]: { followedAt: at(5) } });
    renderHook(() => useBlockedUsers());
    const follow = renderHook(() => useFollowState("maya"));
    await waitFor(() => expect(follow.result.current.following).toBe(true));

    await loseFollow();
    await land({ "blockedBy/me/users/maya": { blockedAt: at(0) } });
    await waitFor(() => expect(follow.result.current.following).toBe(false));
  });

  it("this person's own block, so Unblock starts from not following", async () => {
    seedFirestore({ [FOLLOW]: { followedAt: at(5) } });
    const blocks = renderHook(() => useBlockedUsers());
    const follow = renderHook(() => useFollowState("maya"));
    await waitFor(() => expect(follow.result.current.following).toBe(true));

    await loseFollow();
    act(() => blocks.result.current.addBlocked("maya"));
    await waitFor(() => expect(follow.result.current.following).toBe(false));
  });
});

describe("a profile opened again after they accepted", () => {
  it("says Following, not Requested, with no notice to tell it", async () => {
    seedFirestore({ [REQUEST]: { requestedAt: at(5) } });
    const first = render(<FollowButton targetUid="maya" />);
    expect(await screen.findByText("Requested")).toBeInTheDocument();
    first.unmount();

    seedFirestore({ [FOLLOW]: { followedAt: at(0) } });
    const later = Date.now() + 60_000;
    vi.spyOn(Date, "now").mockImplementation(() => later);
    render(<FollowButton targetUid="maya" />);
    expect(await screen.findByText("Following")).toBeInTheDocument();
    expect(screen.queryByText("Requested")).toBeNull();
  });
});

/** What a block does to the follow on the server. */
const loseFollow = () => deleteDoc(doc(db, FOLLOW));
