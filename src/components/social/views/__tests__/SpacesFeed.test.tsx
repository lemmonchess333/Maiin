/**
 * The Feed's Spaces, each state as it is drawn: what is read
 * (`useSpacesFeed`) through to the words on the card, on the one Firestore
 * fake (ADR-0009). Spaces, members, rows, weeks and posts are seeded as the
 * server writes them. Only the composer, the composer's own sessions and
 * the pictures are stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/socialApi", async (original) => ({
  ...(await original<typeof import("@/lib/socialApi")>()),
  setSpacePostLike: async () => true,
}));
vi.mock("@/lib/errorReporting", () => ({ captureError: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  useUid: () => "me",
  useAuth: () => ({
    user: { uid: "me", emailVerified: true },
    profile: { displayName: "Sam Lee", preferredDistanceUnit: "km" },
  }),
}));
const lists = vi.hoisted(() => ({
  blocked: new Set<string>(),
  hidden: new Set<string>(),
  ready: true,
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({
    blocked: lists.blocked,
    ready: true,
    addBlocked: vi.fn(),
  }),
}));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: false, loading: false }),
}));
const sessionsRead = vi.hoisted(() => vi.fn(() => []));
vi.mock("@/features/spaces/useRecentSessions", () => ({
  useRecentSessions: sessionsRead,
}));
vi.mock("@/lib/accountCall", async (original) => ({
  ...(await original<typeof import("@/lib/accountCall")>()),
  isAccount: (uid: string) => uid === "me",
}));
vi.mock("@/features/spaces/SpacePostComposer", () => ({
  default: ({
    spaceId,
    destinations,
    onOpenChange,
    onPosted,
  }: {
    spaceId: string;
    destinations?: string[];
    onOpenChange: (open: boolean) => void;
    onPosted?: () => void;
  }) => (
    <div role="dialog" aria-label={`Composer for ${spaceId}`}>
      {destinations?.join(", ")}
      <button
        onClick={() => {
          onOpenChange(false);
          onPosted?.();
        }}
      >
        Posted
      </button>
    </div>
  ),
}));

import { Timestamp } from "firebase/firestore";
import { spaceDef } from "@/features/spaces/spaceDefs";
import { useSpacesFeed } from "@/features/spaces/useSpacesFeed";
import {
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { __resetFeedSnapshotsForTests } from "@/lib/feedSnapshots";
import {
  deferReads,
  failNextFirestore,
  readDoc,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
} from "@/test/firestoreHarness";
import SpacesFeed from "../SpacesFeed";

const TOP_LINE =
  "Open groups for what you train for. See who’s training, share a session or ask a question.";

const member = (space: string) => ({
  [`spaces/${space}/members/me`]: { uid: "me", joinedAt: Timestamp.now() },
});
const hoursAgo = (h: number) => Timestamp.fromMillis(Date.now() - h * 3.6e6);
const post = (
  space: string,
  id: string,
  body: string,
  h: number,
  more: Record<string, unknown> = {}
) => ({
  [`spaces/${space}/posts/${id}`]: {
    authorId: "priya",
    authorName: "Priya Nair",
    body,
    likeCount: 0,
    commentCount: 0,
    createdAt: hoursAgo(h),
    ...more,
  },
});
/** `name`'s public session in `space`, `at` minutes past midnight today. */
const trained = (
  space: string,
  name: string,
  at: number,
  type: "run" | "workout" = "run"
) => {
  const id = `${name}-${at}`;
  const authorId = name.toLowerCase().split(" ")[0];
  const createdAt = Timestamp.fromMillis(
    parseLocalDate(localDateString()).getTime() + at * 60_000
  );
  return {
    [`activities/${id}`]: {
      authorId,
      authorName: name,
      type,
      visibility: "public",
      createdAt,
    },
    [`spaces/${space}/sessions/${id}`]: { activityId: id, authorId, createdAt },
  };
};

const openTogether = vi.fn();
function Tab() {
  const spaces = useSpacesFeed({
    active: true,
    listsReady: lists.ready,
    blocked: lists.blocked,
    hidden: lists.hidden,
  });
  return (
    <>
      <button onClick={() => void spaces.refresh()}>Pull down</button>
      <SpacesFeed uid="me" spaces={spaces} openTogether={openTogether} />
    </>
  );
}
const tab = () => (
  <MemoryRouter>
    <Tab />
  </MemoryRouter>
);
const card = async (name = "Runners") =>
  within(await screen.findByRole("region", { name }));
const regions = () =>
  screen.getAllByRole("region").map((r) => r.getAttribute("aria-label") ?? "");
const todayWords = (name = "Runners") =>
  within(screen.getByRole("region", { name })).queryByText(/today$/);

beforeEach(() => {
  resetFirestore();
  __resetFeedSnapshotsForTests();
  localStorage.clear();
  lists.blocked = new Set();
  lists.hidden = new Set();
  lists.ready = true;
  openTogether.mockReset();
  sessionsRead.mockClear();
});
afterEach(() => {
  cleanup();
  resumeReads();
  releaseAllReads();
  expect(unfiredFailures()).toEqual([]);
});

describe("a Space's card", () => {
  it("names the Space and what it is for, with its newest post and the ways on", async () => {
    seedFirestore({
      ...member("runners"),
      ...post("runners", "p1", "Hill repeats tomorrow.", 6, {
        likeCount: 1,
        activity: {
          type: "workout",
          totalVolume: 920,
          exerciseCount: 4,
          muscleGroups: ["knee_dominant"],
        },
      }),
    });
    render(tab());
    expect(screen.getByText(TOP_LINE)).toBeInTheDocument();
    const runners = await card();
    expect(
      runners.getByRole("heading", { name: "Runners", level: 2 })
    ).toBeInTheDocument();
    expect(runners.getByText(spaceDef("runners")!.tagline)).toBeInTheDocument();
    expect(
      runners.getByRole("heading", { name: "Priya Nair", level: 3 })
    ).toBeInTheDocument();
    expect(
      runners.getByRole("link", { name: "Hill repeats tomorrow." })
    ).toHaveAttribute("href", "/space/runners/post/p1");
    expect(runners.getByText("920").parentElement).toHaveTextContent(
      "920 kg lifted"
    );
    expect(runners.getByText("4 exercises")).toBeInTheDocument();
    expect(
      runners.getByRole("button", { name: "1 props, give props" })
    ).toBeInTheDocument();
    expect(runners.getByRole("button", { name: "Reply" })).toBeInTheDocument();
    expect(runners.getByRole("link", { name: "Open Runners" })).toHaveAttribute(
      "href",
      "/space/runners"
    );
    // One post, so there is nothing under the cards but Spaces to join.
    expect(screen.queryByText("More from your Spaces")).toBeNull();
  });

  it("keeps a post's menu: report and block for others', edit and delete for your own", async () => {
    seedFirestore({
      ...member("runners"),
      ...member("lifters"),
      ...post("runners", "p1", "Hill repeats tomorrow.", 6),
      ...post("lifters", "mine", "Deadlifts felt good.", 2, {
        authorId: "me",
        authorName: "Sam Lee",
      }),
    });
    render(tab());
    const runners = await card();
    fireEvent.click(runners.getByRole("button", { name: "Post options" }));
    expect(
      runners.getByRole("menuitem", { name: "Report post" })
    ).toBeInTheDocument();
    expect(
      runners.getByRole("menuitem", { name: "Block user" })
    ).toBeInTheDocument();
    const lifters = await card("Lifters");
    fireEvent.click(lifters.getByRole("button", { name: "Post options" }));
    expect(
      lifters.getByRole("menuitem", { name: "Edit post" })
    ).toBeInTheDocument();
    fireEvent.click(lifters.getByRole("menuitem", { name: "Delete post" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    // Gone from its card, which then says the Space has none.
    expect(await lifters.findByText(/^No posts yet\./)).toBeInTheDocument();
    expect(readDoc("spaces/lifters/posts/mine")).toBeUndefined();
  });

  it("puts the Space someone posted in last first, and the posts left over under the Spaces to join", async () => {
    seedFirestore({
      ...member("runners"),
      ...member("lifters"),
      ...post("lifters", "l2", "Bench day.", 1),
      ...post("runners", "r1", "Long run done.", 3),
      ...post("lifters", "l1", "Squats yesterday.", 20),
    });
    render(tab());
    await card();
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
    ).toEqual(["Lifters", "Runners", "Join another", "More from your Spaces"]);
    const more = within(
      screen.getByRole("region", { name: "More from your Spaces" })
    );
    expect(more.getByText("Squats yesterday.")).toBeInTheDocument();
    expect(
      more.getByRole("link", { name: "Open post in Lifters" })
    ).toHaveAttribute("href", "/space/lifters/post/l1");
    expect(more.queryByText("Bench day.")).toBeNull();
  });

  it("with no post yet says so, and still offers to write one", async () => {
    seedFirestore(member("runners"));
    render(tab());
    const runners = await card();
    expect(
      runners.getByText("No posts yet. Share a session or ask a question.")
    ).toBeInTheDocument();
    expect(sessionsRead).not.toHaveBeenCalled();
    fireEvent.click(
      runners.getByRole("button", { name: "Write a post in Runners" })
    );
    expect(
      screen.getByRole("dialog", { name: "Composer for runners" })
    ).toBeInTheDocument();

    seedFirestore(post("runners", "new", "First post here.", 0));
    fireEvent.click(screen.getByRole("button", { name: "Posted" }));
    expect(await runners.findByText("First post here.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("writes in the card's Space, with every other joined Space to choose", async () => {
    seedFirestore({ ...member("runners"), ...member("lifters") });
    render(tab());
    const lifters = await card("Lifters");
    fireEvent.click(
      lifters.getByRole("button", { name: "Write a post in Lifters" })
    );
    expect(sessionsRead).toHaveBeenCalled();
    const sheet = screen.getByRole("dialog", { name: "Composer for lifters" });
    expect(sheet).toHaveTextContent(/runners/);
    expect(sheet).toHaveTextContent(/lifters/);
  });
});

describe("who trained today, in words", () => {
  const people = async (...names: string[]) => {
    seedFirestore({
      ...member("runners"),
      ...Object.assign(
        {},
        ...names.map((n, i) => trained("runners", n, names.length - i))
      ),
    });
    render(tab());
    await card();
    return todayWords()?.textContent;
  };

  it.each([
    [["Maya Chen"], "Maya ran today"],
    [["Maya Chen", "Tom Hill"], "Maya and Tom ran today"],
    [["Maya", "Tom", "Jess"], "Maya, Tom and Jess ran today"],
    [["Maya", "Tom", "Jess", "Dan"], "Maya, Tom and others ran today"],
    [["Maya", "Tom", "Jess", "Dan", "Kofi"], "Maya, Tom and 3 more ran today"],
    [
      ["Maya", "Tom", "Jess", "Dan", "Kofi", "Priya"],
      "Maya, Tom and others trained today",
    ],
  ])("%j: %s", async (names, words) => {
    expect(await people(...names)).toBe(words);
  });

  it("says trained for a run and a lift, and lifted for lifts", async () => {
    seedFirestore({
      ...member("runners"),
      ...member("lifters"),
      ...trained("runners", "Maya", 2),
      ...trained("runners", "Tom", 1, "workout"),
      ...trained("lifters", "Jess", 1, "workout"),
    });
    render(tab());
    await card();
    expect(todayWords()).toHaveTextContent("Maya and Tom trained today");
    expect(todayWords("Lifters")).toHaveTextContent("Jess lifted today");
  });

  it("with nobody, has no line, and the week stands alone", async () => {
    seedFirestore({
      ...member("runners"),
      [`spaces/runners/weeks/${localWeekKey()}`]: {
        members: 38,
        sessions: 127,
        meters: 412_000,
      },
    });
    render(tab());
    const runners = await card();
    expect(todayWords()).toBeNull();
    expect(
      runners.getByText("38 members trained this week: 127 sessions, 412 km")
    ).toBeInTheDocument();
  });

  it("leaves out someone blocked and a session the reader hid", async () => {
    lists.blocked = new Set(["maya"]);
    lists.hidden = new Set(["Tom-2"]);
    expect(await people("Maya", "Tom", "Jess")).toBe("Jess ran today");
  });
});

describe("the Spaces to join", () => {
  it("offers the ones not joined, each opening its Space, and the rest on Together", async () => {
    seedFirestore(member("runners"));
    render(tab());
    await card();
    const join = within(screen.getByRole("region", { name: "Join another" }));
    expect(join.getByRole("link", { name: /^Lifters/ })).toHaveAttribute(
      "href",
      "/space/lifters"
    );
    expect(join.queryByRole("link", { name: /^Runners/ })).toBeNull();
    fireEvent.click(join.getByRole("button", { name: "Browse all" }));
    expect(openTogether).toHaveBeenCalled();
  });

  it("in no Space, the line and the Spaces to join are the whole tab", async () => {
    seedFirestore({
      ...post("runners", "p1", "Members only see this on their Feed.", 1),
    });
    render(tab());
    const join = within(
      await screen.findByRole("region", { name: "Join a Space" })
    );
    expect(screen.getByText(TOP_LINE)).toBeInTheDocument();
    expect(regions()).toEqual(["Join a Space"]);
    expect(
      within(join.getByRole("link", { name: /^Lifters/ })).getByText(/./, {
        selector: "p.text-micro",
      })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Members only see/)).toBeNull();
  });
});

describe("loading, failing and people blocked", () => {
  const placeholder = () =>
    screen.queryByLabelText("Loading posts from your Spaces");

  it("holds the cards' shape until everything on them is read, then shows them whole", async () => {
    seedFirestore({
      ...member("runners"),
      ...post("runners", "p1", "Hill repeats tomorrow.", 6),
      ...trained("runners", "Maya", 1),
    });
    deferReads();
    render(tab());
    expect(screen.getByText(TOP_LINE)).toBeInTheDocument();
    expect(placeholder()).toBeInTheDocument();
    resumeReads();
    releaseAllReads();
    const runners = await card();
    expect(placeholder()).toBeNull();
    expect(runners.getByText("Hill repeats tomorrow.")).toBeInTheDocument();
    expect(todayWords()).toHaveTextContent("Maya ran today");
  });

  it("nothing is drawn or read before the blocks are known", () => {
    lists.ready = false;
    seedFirestore({
      ...member("runners"),
      ...post("runners", "p1", "Hill repeats tomorrow.", 6),
    });
    render(tab());
    expect(placeholder()).toBeInTheDocument();
    expect(screen.queryByText("Hill repeats tomorrow.")).toBeNull();
  });

  it("with none of the posts read, says so and reads them again", async () => {
    seedFirestore({
      ...member("runners"),
      ...post("runners", "p1", "Hill repeats tomorrow.", 6),
    });
    failNextFirestore("getDocs", { path: "spaces/runners/posts" });
    render(tab());
    expect(
      await screen.findByText("Couldn’t load posts from your Spaces")
    ).toBeInTheDocument();
    expect(screen.queryByText(/No posts yet/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByText("Hill repeats tomorrow.")
    ).toBeInTheDocument();
  });

  it("offline on a phone that never read the Space, says so rather than that it is empty", async () => {
    seedFirestore(member("runners"));
    setSnapshotMetadata("spaces/runners/posts", { fromCache: true });
    render(tab());
    expect(
      await screen.findByText("Couldn’t load posts from your Spaces")
    ).toBeInTheDocument();
    expect(screen.queryByText(/No posts yet/)).toBeNull();
  });

  it("one Space's posts failing says so on its card alone", async () => {
    seedFirestore({
      ...member("runners"),
      ...member("lifters"),
      ...post("runners", "p1", "Hill repeats tomorrow.", 6),
      ...post("lifters", "p1", "Bench day.", 1),
    });
    failNextFirestore("getDocs", { path: "spaces/lifters/posts" });
    render(tab());
    const lifters = await card("Lifters");
    expect(lifters.getByText("Couldn’t load posts.")).toBeInTheDocument();
    expect(
      (await card()).getByText("Hill repeats tomorrow.")
    ).toBeInTheDocument();
    fireEvent.click(lifters.getByRole("button", { name: "Try again" }));
    expect(await lifters.findByText("Bench day.")).toBeInTheDocument();
  });

  it("keeps the cards when a refresh fails", async () => {
    seedFirestore({
      ...member("runners"),
      ...post("runners", "p1", "Hill repeats tomorrow.", 6),
    });
    render(tab());
    await card();
    failNextFirestore("getDocs", { path: "spaces/runners/posts" });
    fireEvent.click(screen.getByRole("button", { name: "Pull down" }));
    await waitFor(() => expect(unfiredFailures()).toEqual([]));
    expect(screen.getByText("Hill repeats tomorrow.")).toBeInTheDocument();
    expect(screen.queryByText(/Couldn’t load/)).toBeNull();
  });

  it("counts the reader's props once after a refresh that already has them", async () => {
    const withProps = (likeCount: number) =>
      post("runners", "p1", "Hill repeats tomorrow.", 6, { likeCount });
    seedFirestore({ ...member("runners"), ...withProps(1) });
    render(tab());
    const runners = await card();
    fireEvent.click(
      runners.getByRole("button", { name: "1 props, give props" })
    );
    const given = { name: /^2 props/ };
    expect(await runners.findByRole("button", given)).toBeInTheDocument();
    seedFirestore({
      ...withProps(2),
      ...post("runners", "p2", "Who is at parkrun?", 1),
    });
    fireEvent.click(screen.getByRole("button", { name: "Pull down" }));
    expect(await runners.findByText("Who is at parkrun?")).toBeInTheDocument();
    const more = within(
      screen.getByRole("region", { name: "More from your Spaces" })
    );
    expect(more.getByRole("button", given)).toBeInTheDocument();
    seedFirestore({
      ...withProps(2),
      ...post("runners", "p2", "Who is at parkrun?", 1, { likeCount: 5 }),
    });
    fireEvent.click(runners.getByRole("button", { name: "Give props" }));
    expect(
      await runners.findByRole("button", { name: /^1 props/ })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pull down" }));
    expect(
      await runners.findByRole("button", { name: /^5 props/ })
    ).toBeInTheDocument();
  });

  it("someone blocked loses their post, and the next one takes its place", async () => {
    seedFirestore({
      ...member("runners"),
      ...post("runners", "p2", "Buy my plan.", 1, {
        authorId: "carl",
        authorName: "Carl",
      }),
      ...post("runners", "p1", "Hill repeats tomorrow.", 6),
    });
    const { rerender } = render(tab());
    const runners = await card();
    expect(runners.getByText("Buy my plan.")).toBeInTheDocument();
    lists.blocked = new Set(["carl"]);
    rerender(tab());
    expect(runners.queryByText("Buy my plan.")).toBeNull();
    expect(runners.getByText("Hill repeats tomorrow.")).toBeInTheDocument();
  });

  it("a full page with nobody left to show does not claim the Space is empty", async () => {
    lists.blocked = new Set(["carl"]);
    seedFirestore({
      ...member("runners"),
      ...Object.assign(
        {},
        ...Array.from({ length: 10 }, (_, i) =>
          post("runners", `p${i}`, "Buy my plan.", i, { authorId: "carl" })
        )
      ),
    });
    render(tab());
    const runners = await card();
    expect(runners.getByText("No recent posts to show.")).toBeInTheDocument();
  });
});
