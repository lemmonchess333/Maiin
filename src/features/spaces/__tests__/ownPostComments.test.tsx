/**
 * Whoever wrote a Space post can delete anyone's comment on it, from every
 * place the post is opened: its Space, its own page and Feed › Spaces. The
 * comment sheet is the real one, since what each place has to do is tell it
 * who wrote the post.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "me", emailVerified: true },
    profile: { displayName: "Sam", uid: "me" },
  }),
  useUid: () => "me",
}));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: false, loading: false }),
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({
    blocked: new Set(),
    ready: true,
    addBlocked: vi.fn(),
  }),
}));
vi.mock("@/features/spaces/useRecentSessions", () => ({
  useRecentSessions: () => [],
}));
vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
}));
// The card has its own suite; here it only opens the comments.
vi.mock("@/features/spaces/SpacePostCard", () => ({
  default: ({ onOpenComments }: { onOpenComments?: () => void }) => (
    <button type="button" onClick={onOpenComments}>
      Open comments
    </button>
  ),
}));

import Space from "@/pages/Space";
import SpacePost from "@/pages/SpacePost";
import SpaceFeedPost from "@/components/social/views/SpaceFeedPost";
import type { SpacePostDoc } from "../spaceTypes";
import { Timestamp } from "firebase/firestore";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";

const SPACE = "womens-running";
const PATH = `spaces/${SPACE}/posts/p1`;
const now = () => Timestamp.fromDate(new Date());
const post = (authorId: string) => ({
  authorId,
  authorName: "Whoever",
  body: "First 10K done this morning.",
  likeCount: 0,
  commentCount: 1,
  createdAt: now(),
});

const PLACES: [string, string, (authorId: string) => ReactNode][] = [
  ["its Space", `/space/${SPACE}`, () => null],
  ["its own page", `/space/${SPACE}/post/p1`, () => null],
  [
    "Feed › Spaces",
    "/feed",
    (authorId) => (
      <SpaceFeedPost
        spaceId={SPACE}
        spaceName="Women's Running"
        postId="p1"
        post={post(authorId) as unknown as SpacePostDoc}
        uid="me"
        readCount={1}
        onRemoved={vi.fn()}
        onEdited={vi.fn()}
        onStale={vi.fn()}
      />
    ),
  ],
];

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
});
afterEach(cleanup);

describe.each(PLACES)("a post opened from %s", (_place, url, feed) => {
  async function openOptions(authorId: string) {
    seedFirestore({
      [`spaces/${SPACE}/members/me`]: { uid: "me", joinedAt: now() },
      [PATH]: post(authorId),
      [`${PATH}/comments/c1`]: {
        authorId: "priya",
        authorName: "Priya",
        text: "Something rude",
        createdAt: now(),
      },
    });
    render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/space/:spaceId" element={<Space />} />
          <Route path="/space/:spaceId/post/:postId" element={<SpacePost />} />
          <Route path="/feed" element={feed(authorId)} />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Open comments" })
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: "More options for Priya’s comment",
      })
    );
    // Anchor: the options are on screen.
    await screen.findByRole("button", { name: "Report comment" });
  }

  it("offers Delete on someone's comment when the post is yours", async () => {
    await openOptions("me");
    expect(
      screen.getByRole("button", { name: "Delete comment" })
    ).toBeInTheDocument();
  });

  it("offers no Delete when the post is someone else's", async () => {
    await openOptions("dana");
    expect(screen.queryByRole("button", { name: "Delete comment" })).toBeNull();
  });
});
