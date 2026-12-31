/**
 * /user/:uid — a person's profile.
 *
 * Firestore runs on the one fake (ADR-0009). The fake applies no rules, so
 * the part that rules decide (a non-follower may not ask for followers-only
 * posts) is pinned twice elsewhere: the refusal in firestore.rules.test.ts
 * ("profile:" cases) and the page's query plan by `profilePostVisibilities`
 * below. Session cards are stubbed to print what the page handed them.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import type { FeedItem } from "@/hooks/useSocialFeed";

const H = vi.hoisted(() => ({
  viewer: "viewer" as string | null,
  followers: {} as Record<string, number>,
  // What the Follow button said before the tap.
  followedFrom: "not-following",
  countsFail: false,
  // The counts' read waits on this, so a test can look at the page before
  // it lands.
  countsGate: Promise.resolve() as Promise<void>,
  blocked: [] as string[],
  // Who has blocked the viewer, delivered live; `deliver` sends another.
  blockedBy: [] as string[],
  deliver: (_ids: string[]) => {},
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ useUid: () => H.viewer }));
vi.mock("@/lib/socialApi", () => ({
  getFollowCounts: async (uid: string) => {
    await H.countsGate;
    if (H.countsFail) throw new Error("unavailable");
    return { followers: H.followers[uid] ?? 0, following: 0 };
  },
  batchGetKudos: async () => ({}),
  blockUser: vi.fn(),
  unblockUser: vi.fn(async () => {}),
  getBlockedUsers: async () => H.blocked,
  subscribeBlockedBy: (_uid: string, onChange: (ids: string[]) => void) => {
    H.deliver = onChange;
    onChange(H.blockedBy);
    return () => {};
  },
  hasFollowRequestFrom: async () => false,
  acceptFollowRequest: vi.fn(),
  declineFollowRequest: vi.fn(),
}));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));
vi.mock("@/components/social/FollowButton", () => ({
  default: ({
    onFollowChange,
  }: {
    onFollowChange?: (now: string, before: string) => void;
  }) => (
    <button
      type="button"
      onClick={() => onFollowChange?.("following", H.followedFrom)}
    >
      Follow
    </button>
  ),
}));
// The chip's own display gate (a race space, its day not passed) is
// pinned in TrainingForChip.test.tsx; here it says which race it was given.
/* The whole collection has its own tests; here it is a marker. */
vi.mock("@/features/streaks/BadgeGrid", () => ({
  BadgeGrid: () => <div data-testid="badge-collection" />,
}));
vi.mock("@/features/spaces/TrainingForChip", () => ({
  default: ({ spaceId }: { spaceId: string }) => (
    <span data-testid="training-for">{spaceId}</span>
  ),
}));
vi.mock("@/components/social/ActivityCard", () => ({
  default: ({ feedItem }: { feedItem: FeedItem }) => (
    <article aria-label={`Post ${feedItem.id}`}>
      {`pace=${String(feedItem.activity?.avgPace ?? "")} prs=${String(
        feedItem.activity?.prCount ?? ""
      )}`}
    </article>
  ),
}));

import UserProfile from "../UserProfile";
import {
  ownEarnedMap,
  profilePostVisibilities,
} from "@/hooks/useUserProfileData";
import {
  deferReads,
  failNextFirestore,
  flushSnapshots,
  pendingReads,
  rejectRead,
  releaseAllReads,
  releaseRead,
  resetFirestore,
  resumeReads,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { startOfLocalWeek } from "@/lib/dateHelpers";
import { group } from "@/test/localeGrouping";

/** A minute into this week, and a day before it: derived from the clock
 *  so the unit-future and timezone runs see the same split. */
const THIS_WEEK = () => startOfLocalWeek(new Date()).getTime() + 60_000;
const LAST_WEEK = () => startOfLocalWeek(new Date()).getTime() - 86_400_000;

function post(
  id: string,
  authorId: string,
  fields: Record<string, unknown>
): Record<string, Record<string, unknown>> {
  return {
    [`activities/${id}`]: {
      authorId,
      authorName: authorId,
      type: "run",
      visibility: "public",
      createdAt: THIS_WEEK(),
      ...fields,
    },
  };
}

/** The "N followers · N following" line, read whole: its numbers sit in
 *  their own spans, so no single text node holds the sentence. */
function countsLine() {
  return screen.findByText(
    (_, el) =>
      el?.tagName === "P" &&
      /^\d+ followers? · \d+ following$/.test(el.textContent ?? "")
  );
}

/** What stands over one of the week's three labels. */
function figure(label: string) {
  return screen.getByText(label).previousElementSibling?.textContent;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/user/:uid" element={<UserProfile />} />
      </Routes>
      <Link to="/user/bob">Open Bob</Link>
    </MemoryRouter>
  );
}

beforeEach(() => {
  resetFirestore();
  H.viewer = "viewer";
  H.followers = {};
  H.followedFrom = "not-following";
  H.countsFail = false;
  H.countsGate = Promise.resolve();
  H.blocked = [];
  H.blockedBy = [];
});
afterEach(() => {
  resumeReads();
  releaseAllReads();
  cleanup();
});

describe("someone else's profile", () => {
  it("names them from their public profile, with counts in words that fit", async () => {
    H.followers = { alice: 1 };
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    renderAt("/user/alice");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Alice" })
    ).toBeInTheDocument();
    expect(await countsLine()).toHaveTextContent("1 follower · 0 following");
  });

  it("opens on this week's shared sessions, under labels that say what they are", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice", currentStreak: 4 },
      ...post("r1", "alice", { distance: 5000 }),
      ...post("w1", "alice", { type: "workout", totalVolume: 6420 }),
      ...post("old", "alice", { distance: 10000, createdAt: LAST_WEEK() }),
    });
    renderAt("/user/alice");
    // Anchor on the figures landing before reading them.
    expect(await screen.findByText("sessions")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Shared training" })
    ).toBeInTheDocument();
    expect(figure("sessions")).toBe("2");
    expect(figure("km run")).toBe("5.0");
    expect(figure("kg lifted")).toBe(group(6420));
    // Streaks stay private on Home, never shown as public pressure on profiles.
    expect(screen.queryByText(/-day streak/)).toBeNull();
    // Last week's run is listed but not counted.
    expect(screen.getAllByRole("article")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Week before" }));
    expect(figure("session")).toBe("1");
    expect(figure("km run")).toBe("10.0");
  });

  it("says so when nothing was shared this week", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      ...post("old", "alice", { createdAt: LAST_WEEK() }),
    });
    renderAt("/user/alice");
    expect(
      await screen.findByText("No sessions shared this week")
    ).toBeInTheDocument();
  });

  it("lists sessions as the feed's cards, carrying the post's own fields", async () => {
    // The old page hand-built "8.2 km · 318" (pace in raw seconds) and read
    // a field no post has, so every lift said "0 PRs".
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      ...post("r1", "alice", { distance: 8240, avgPace: 318 }),
      ...post("w1", "alice", { type: "workout", prCount: 2 }),
    });
    renderAt("/user/alice");
    expect(
      await screen.findByRole("article", { name: "Post r1" })
    ).toHaveTextContent("pace=318");
    expect(screen.getByRole("article", { name: "Post w1" })).toHaveTextContent(
      "prs=2"
    );
  });

  it("shows their newest badges as badges, four at most", async () => {
    seedFirestore({
      "users/alice/public/profile": {
        displayName: "Alice",
        badgeSummary: {
          earnedMap: {
            first_step: "2026-01-01",
            first_5k: "2026-02-01",
            "10k_club": "2026-03-01",
            first_pr: "2026-04-01",
            week_warrior: "2026-05-01",
          },
        },
      },
    });
    renderAt("/user/alice");
    const list = await screen.findByRole("list", { name: "Recent badges" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent)
    ).toEqual(["7 days in a row", "First PR", "First 10K", "First 5K"]);
    // The old page printed each badge's icon NAME ("trophy", "flame").
    expect(screen.queryByText(/^(trophy|target|flame|footprints)$/)).toBeNull();
  });

  it("following them moves the count at once", async () => {
    H.followers = { alice: 1 };
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    renderAt("/user/alice");
    expect(await countsLine()).toHaveTextContent("1 follower · 0 following");
    fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    expect(await countsLine()).toHaveTextContent("2 followers · 0 following");
  });

  it("counts you once when they had accepted your request already", async () => {
    // Accepted before the page opened, so the count it read has you in it;
    // someone else has followed since, which shows it is read again.
    H.followers = { alice: 13 };
    H.followedFrom = "requested";
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    renderAt("/user/alice");
    expect(await countsLine()).toHaveTextContent("13 followers");
    H.followers = { alice: 20 };
    fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    await waitFor(async () =>
      expect(await countsLine()).toHaveTextContent("20 followers")
    );
  });

  it("shows the race they chose to show on their profile, and none otherwise", async () => {
    // RaceIdentityToggle writes trainingForSpaceId onto the public profile.
    seedFirestore({
      "users/alice/public/profile": {
        displayName: "Alice",
        trainingForSpaceId: "london-marathon",
      },
      "users/bob/public/profile": {
        displayName: "Bob",
        trainingForSpaceId: null,
      },
    });
    renderAt("/user/alice");
    const chip = await screen.findByTestId("training-for");
    expect(chip).toHaveTextContent("london-marathon");
    // Under the header row, across the page, not in the name's column
    // beside the avatar: a third of a 320px screen at large text, where
    // the race's name broke inside its words.
    const nameColumn = screen.getByRole("heading", {
      level: 1,
      name: "Alice",
    }).parentElement!.parentElement!;
    expect(nameColumn.contains(chip)).toBe(false);
    expect(nameColumn.parentElement!.contains(chip)).toBe(false);
    fireEvent.click(screen.getByRole("link", { name: "Open Bob" }));
    await screen.findByRole("heading", { level: 1, name: "Bob" });
    expect(screen.queryByTestId("training-for")).toBeNull();
  });

  it("asks for followers-only posts in a query of their own", () => {
    // One query for both kinds is refused whole for a non-follower (the
    // "profile:" rules tests): it left every profile opened from Explore
    // saying it had nothing shared.
    expect(
      profilePostVisibilities(false).every((v) => typeof v === "string")
    ).toBe(true);
    expect(profilePostVisibilities(false)).toEqual(["public", "followers"]);
  });
});

describe("a profile that isn't there", () => {
  it("says it isn't available instead of spinning forever", async () => {
    renderAt("/user/ghost");
    expect(
      await screen.findByText("This profile isn’t available")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go back" })).toBeInTheDocument();
    expect(
      screen.queryByRole("status", { name: "Loading profile" })
    ).toBeNull();
  });

  it("a failed read offers a retry, not a verdict", async () => {
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    failNextFirestore("getDoc", {
      path: "users/alice/public/profile",
      code: "unavailable",
    });
    renderAt("/user/alice");
    expect(
      await screen.findByText("Couldn’t load this profile")
    ).toBeInTheDocument();
    expect(unfiredFailures()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Alice" })
    ).toBeInTheDocument();
  });
});

describe("a read that failed is not an empty profile", () => {
  it("says the counts couldn’t load, rather than 0 followers", async () => {
    H.countsFail = true;
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    renderAt("/user/alice");
    expect(
      await screen.findByText("Couldn’t load follower counts.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/followers?$/)).toBeNull();
  });

  it("says the sessions couldn’t load, rather than none shared, and tries again", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      ...post("r1", "alice", { distance: 5000 }),
    });
    failNextFirestore("getDocs", { path: "activities" });
    renderAt("/user/alice");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t load sessions"
    );
    expect(unfiredFailures()).toEqual([]);
    expect(screen.getByText("Couldn’t load these weeks.")).toBeInTheDocument();
    expect(screen.queryByText("No shared sessions yet")).toBeNull();
    expect(screen.queryByText("Nothing yet.")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("article", { name: "Post r1" })
    ).toBeInTheDocument();
  });

  it("says your badges couldn’t load on your own profile", async () => {
    H.viewer = "alice";
    seedFirestore({
      "users/alice": { displayName: "Alice" },
      "users/alice/public/profile": { displayName: "Alice" },
    });
    failNextFirestore("getDoc", { path: "users/alice/streaks/data" });
    renderAt("/user/alice");
    expect(
      await screen.findByText("Couldn’t load badges.")
    ).toBeInTheDocument();
    expect(unfiredFailures()).toEqual([]);
  });
});

describe("someone you blocked", () => {
  it("offers Unblock, not a Follow the rules would refuse", async () => {
    // A viewer of its own: the block list is cached per signed-in uid.
    H.viewer = "blocker";
    H.blocked = ["alice"];
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    renderAt("/user/alice");
    const unblock = await screen.findByRole("button", { name: "Unblock" });
    expect(screen.queryByRole("button", { name: "Follow" })).toBeNull();
    fireEvent.click(unblock);
    expect(
      await screen.findByRole("button", { name: "Follow" })
    ).toBeInTheDocument();
  });

  it("shows whom you blocked and nothing they shared, until you unblock", async () => {
    H.viewer = "blocker-hides";
    H.blocked = ["alice"];
    seedFirestore({
      "users/alice/public/profile": {
        displayName: "Alice",
        trainingForSpaceId: "london-marathon",
        badgeSummary: { earnedMap: { first_5k: "2026-02-01" } },
      },
      ...post("a1", "alice", {}),
    });
    renderAt("/user/alice");
    // POSITIVE anchor: their name and the way back.
    expect(
      await screen.findByRole("heading", { level: 1, name: "Alice" })
    ).toBeInTheDocument();
    expect(screen.getByText("You blocked Alice")).toBeInTheDocument();
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.queryByRole("list", { name: "Recent badges" })).toBeNull();
    expect(screen.queryByTestId("training-for")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Unblock" }));
    expect(
      await screen.findByRole("article", { name: "Post a1" })
    ).toBeInTheDocument();
    expect(screen.queryByText("You blocked Alice")).toBeNull();
  });
});

/* Polish3 call 1: blocking hides each person from the other. The page of
   someone who blocked you says what a deleted account's says, and shows
   nothing of theirs. */
describe("someone who blocked you", () => {
  const BLOCKERS_PROFILE = {
    "users/alice/public/profile": {
      displayName: "Alice",
      photoURL: "https://lh3.googleusercontent.com/alice.jpg",
      trainingForSpaceId: "london-marathon",
      badgeSummary: { earnedMap: { first_5k: "2026-02-01" } },
    },
    ...post("a1", "alice", {}),
  };

  const expectNothingOfTheirs = () => {
    expect(screen.queryByText("Alice")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.queryByRole("list", { name: "Recent badges" })).toBeNull();
    expect(screen.queryByTestId("training-for")).toBeNull();
    expect(screen.queryByRole("button", { name: "Follow" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Unblock" })).toBeNull();
  };

  it("reads as not available, in a deleted account's words", async () => {
    H.viewer = "blocked-viewer";
    H.blockedBy = ["alice"];
    seedFirestore(BLOCKERS_PROFILE);
    renderAt("/user/alice");
    expect(
      await screen.findByText("This profile isn’t available")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The account may have been deleted, or the link is out of date."
      )
    ).toBeInTheDocument();
    expectNothingOfTheirs();
  });

  it("reads as not available when you blocked each other", async () => {
    H.viewer = "mutual-viewer";
    H.blocked = ["alice"];
    H.blockedBy = ["alice"];
    seedFirestore(BLOCKERS_PROFILE);
    renderAt("/user/alice");
    expect(
      await screen.findByText("This profile isn’t available")
    ).toBeInTheDocument();
    expectNothingOfTheirs();
  });

  it("goes the moment their block arrives, with the page open", async () => {
    H.viewer = "blocked-later";
    seedFirestore(BLOCKERS_PROFILE);
    renderAt("/user/alice");
    expect(
      await screen.findByRole("article", { name: "Post a1" })
    ).toBeInTheDocument();

    act(() => H.deliver(["alice"]));
    expect(
      await screen.findByText("This profile isn’t available")
    ).toBeInTheDocument();
    expectNothingOfTheirs();
  });

  it("reads as not available when the rules refuse it, not as a connection to retry", async () => {
    // The server's copy of the block can trail it by a moment; the rules
    // refuse the profile at once.
    H.viewer = "refused-viewer";
    seedFirestore(BLOCKERS_PROFILE);
    failNextFirestore("getDoc", {
      path: "users/alice/public/profile",
      code: "permission-denied",
    });
    renderAt("/user/alice");
    expect(
      await screen.findByText("This profile isn’t available")
    ).toBeInTheDocument();
    expect(unfiredFailures()).toEqual([]);
    expect(screen.queryByText("Couldn’t load this profile")).toBeNull();
    expect(screen.queryByText("Alice")).toBeNull();
  });
});

describe("moving from one profile to the next", () => {
  it("never shows the last person while the next one loads", async () => {
    H.followers = { alice: 3 };
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      "users/bob/public/profile": { displayName: "Bob" },
      ...post("a1", "alice", {}),
    });
    renderAt("/user/alice");
    // POSITIVE anchor: the first profile is fully on screen.
    expect(await countsLine()).toHaveTextContent("3 followers");
    expect(
      await screen.findByRole("article", { name: "Post a1" })
    ).toBeInTheDocument();

    deferReads();
    fireEvent.click(screen.getByRole("link", { name: "Open Bob" }));
    expect(screen.queryByRole("heading", { name: "Alice" })).toBeNull();
    expect(screen.queryByText(/3 followers/)).toBeNull();
    expect(screen.queryByRole("article")).toBeNull();

    resumeReads();
    releaseAllReads();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Bob" })
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText("Nothing yet.")).toBeInTheDocument()
    );
  });
});

/* The twelve weeks were drawn from the twenty newest posts, so someone who
   shares five sessions a week had eight empty weeks on their profile. */
describe("the twelve weeks are read by date, not by count", () => {
  const DAY = 86_400_000;
  /** One public run a day, `days` of them, ending the day before this week. */
  const daily = (days: number, fields: Record<string, unknown> = {}) =>
    Object.assign(
      {},
      ...Array.from({ length: days }, (_, i) =>
        post(`d${i}`, "alice", {
          distance: 5000,
          createdAt: new Date(LAST_WEEK() - i * DAY),
          ...fields,
        })
      )
    ) as Record<string, Record<string, unknown>>;
  const activeDays = () =>
    Number(
      /^(\d+) days? with/.exec(
        screen
          .getByRole("img", { name: /with a shared session/ })
          .getAttribute("aria-label")!
      )?.[1]
    );

  it("draws all of them for someone who shares every day", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      ...daily(100),
    });
    renderAt("/user/alice");
    await screen.findByRole("img", { name: /with a shared session/ });
    // Eleven whole weeks: this one has nothing yet, and what is older
    // than the first is not drawn.
    expect(activeDays()).toBe(77);
    // The list under them is still the newest twenty.
    expect(screen.getAllByRole("article")).toHaveLength(20);
  });

  it("and for someone whose followers-only posts fill their list first", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      ...daily(40, { visibility: "followers" }),
      ...post("far", "alice", {
        distance: 5000,
        createdAt: new Date(LAST_WEEK() - 60 * DAY),
      }),
    });
    renderAt("/user/alice");
    await screen.findByRole("img", { name: /with a shared session/ });
    expect(activeDays()).toBe(41);
  });

  it("reads nothing further when the newest twenty reach back far enough", async () => {
    const reads: string[] = [];
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      ...daily(12),
    });
    deferReads();
    renderAt("/user/alice");
    for (let turn = 0; turn < 40; turn++) {
      const pending = pendingReads();
      if (pending.length > 0) {
        reads.push(pending[0]);
        releaseRead(0);
      }
      await flushSnapshots();
    }
    expect(
      screen.getByRole("img", { name: /with a shared session/ })
    ).toBeInTheDocument();
    // The public posts, and the followers-only ones.
    expect(reads.filter((path) => path === "activities")).toHaveLength(2);
  });

  it("says the weeks couldn’t load, rather than draw some of them as empty", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      ...daily(40),
    });
    deferReads();
    renderAt("/user/alice");
    let posts = 0;
    for (let turn = 0; turn < 60; turn++) {
      const pending = pendingReads();
      // The third read of posts is the one past the newest twenty.
      if (pending[0] === "activities" && ++posts === 3) rejectRead(0);
      else if (pending.length > 0) releaseRead(0);
      await flushSnapshots();
    }
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t load these weeks."
    );
    // The newest sessions came, and stay.
    expect(screen.getAllByRole("article")).toHaveLength(20);
    expect(screen.queryByText("sessions")).toBeNull();
    resumeReads();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("img", { name: /with a shared session/ });
    expect(activeDays()).toBe(40);
  });
});

/* The page said "Nothing yet." over "Nothing shared yet" (audit, 23
   December 2026). The weeks say it; under them, what will come here. */
describe("a profile with nothing shared", () => {
  it("says so once on your own, with the way to begin", async () => {
    H.viewer = "alice";
    seedFirestore({
      "users/alice": { displayName: "Alice" },
      "users/alice/public/profile": { displayName: "Alice" },
    });
    renderAt("/user/alice");
    expect(
      await screen.findByText("Share a session and it shows here")
    ).toBeInTheDocument();
    expect(screen.getAllByText(/^nothing|yet/i)).toHaveLength(1);
    expect(
      screen.getByRole("link", { name: "Start a workout" })
    ).toHaveAttribute("href", "/program");
  });

  it("says so once on someone else's", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
    });
    renderAt("/user/alice");
    expect(
      await screen.findByText("When Alice shares a session, it shows here")
    ).toBeInTheDocument();
    expect(screen.getAllByText(/^nothing|yet/i)).toHaveLength(1);
  });
});

describe("your own profile", () => {
  it("shows what other people see, so no private sessions", async () => {
    H.viewer = "alice";
    seedFirestore({
      "users/alice": { displayName: "Alice A" },
      "users/alice/public/profile": { displayName: "Alice" },
      ...post("pub", "alice", {}),
      ...post("fol", "alice", { visibility: "followers" }),
      ...post("priv", "alice", { visibility: "private" }),
    });
    renderAt("/user/alice");
    // Your own document names you; the public copy can trail it.
    expect(
      await screen.findByRole("heading", { level: 1, name: "Alice A" })
    ).toBeInTheDocument();
    expect(
      screen.queryByText("This is how your profile looks to other people.")
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit profile" })).toHaveAttribute(
      "href",
      "/settings/profile"
    );
    await screen.findByRole("article", { name: "Post pub" });
    expect(
      screen.getByRole("article", { name: "Post fol" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("article", { name: "Post priv" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Follow" })).toBeNull();
  });

  /* Mob2 call 7: your own counts open your lists; anyone else's are
     plain text. */
  it("links your own counts to your followers and following lists", async () => {
    H.viewer = "alice";
    H.followers = { alice: 2 };
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    renderAt("/user/alice");
    expect(await countsLine()).toHaveTextContent("2 followers · 0 following");
    expect(screen.getByRole("link", { name: "2 followers" })).toHaveAttribute(
      "href",
      "/followers"
    );
    expect(screen.getByRole("link", { name: "0 following" })).toHaveAttribute(
      "href",
      "/following"
    );
  });

  it("keeps someone else's counts as plain text", async () => {
    H.followers = { bob: 2 };
    seedFirestore({ "users/bob/public/profile": { displayName: "Bob" } });
    renderAt("/user/bob");
    expect(await countsLine()).toHaveTextContent("2 followers · 0 following");
    expect(screen.queryByRole("link", { name: /followers?$/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /following$/ })).toBeNull();
  });

  /* While the counts are read the line is already drawn, with a place for
     each figure. One 16 px bar where your own 44 px line of links is
     coming lets the header grow when the counts land, and the page under
     it drops. */
  it("draws your own line before the counts land, links and all, with no number in it", async () => {
    H.viewer = "alice";
    H.followers = { alice: 2 };
    let land = () => {};
    H.countsGate = new Promise<void>((resolve) => {
      land = resolve;
    });
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    renderAt("/user/alice");

    const followers = await screen.findByRole("link", { name: "followers" });
    const line = followers.closest("p") as HTMLElement;
    expect(followers).toHaveAttribute("href", "/followers");
    expect(screen.getByRole("link", { name: "following" })).toHaveAttribute(
      "href",
      "/following"
    );
    expect(line).toHaveAttribute("aria-busy", "true");
    expect(line.textContent).not.toMatch(/\d/);
    const held = { line: line.className, link: followers.className };

    land();
    expect(await countsLine()).toHaveTextContent("2 followers · 0 following");
    // The same line and the same links, with their figures filled in.
    const landed = screen.getByRole("link", { name: "2 followers" });
    expect(landed).toBe(followers);
    expect(landed.closest("p")).toBe(line);
    expect({ line: line.className, link: landed.className }).toEqual(held);
    expect(line).not.toHaveAttribute("aria-busy");
  });

  it("draws someone else's line before the counts land, with no number in it", async () => {
    H.followers = { bob: 2 };
    let land = () => {};
    H.countsGate = new Promise<void>((resolve) => {
      land = resolve;
    });
    seedFirestore({ "users/bob/public/profile": { displayName: "Bob" } });
    renderAt("/user/bob");

    const line = await screen.findByText(
      (_, el) =>
        el?.tagName === "P" && /followers · /.test(el.textContent ?? "")
    );
    expect(line).toHaveAttribute("aria-busy", "true");
    expect(line.textContent).not.toMatch(/\d/);
    expect(screen.queryByRole("link", { name: /followers?$/ })).toBeNull();
    const held = line.className;

    land();
    expect(await countsLine()).toBe(line);
    expect(line).toHaveTextContent("2 followers · 0 following");
    expect(line.className).toBe(held);
  });

  it("asks for both kinds at once, which the owner may, and never private", () => {
    expect(profilePostVisibilities(true)).toEqual([["public", "followers"]]);
  });

  it("reads your badge record in the shape the app stores it", () => {
    // A list, as `useStreaks` writes: earned ones with their dates.
    expect(
      ownEarnedMap([
        { id: "first_step", earnedAt: "2026-01-01" },
        { id: "three_day", earnedAt: null },
        null,
        "junk",
        { earnedAt: "2026-02-01" },
      ])
    ).toEqual({ first_step: "2026-01-01" });
    // A map, in case an older record holds one; and nothing at all.
    expect(ownEarnedMap({ first_pr: "2026-03-01" })).toEqual({
      first_pr: "2026-03-01",
    });
    expect(ownEarnedMap(undefined)).toEqual({});
  });

  /* Trim1 call 3(c): the badge collection is on your own profile, behind
     the shelf's "See all". It was a tab under Analytics, and the streak
     sheet and saved links to that tab arrive on `?badges=all`. */
  it("opens your whole badge collection from a link to it", async () => {
    H.viewer = "alice";
    seedFirestore({
      "users/alice": { displayName: "Alice" },
      "users/alice/public/profile": { displayName: "Alice" },
      // As the streaks provider stores it: a list, unearned ones too.
      "users/alice/streaks/data": {
        badges: [
          { id: "first_step", name: "First log", earnedAt: "2026-01-01" },
          { id: "three_day", name: "3 days in a row", earnedAt: null },
        ],
      },
    });
    renderAt("/user/alice?badges=all");
    expect(await screen.findByTestId("badge-collection")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show fewer" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
  });

  it("opens and closes it from See all on a single calm Badges shelf", async () => {
    H.viewer = "alice";
    seedFirestore({
      "users/alice": { displayName: "Alice" },
      "users/alice/public/profile": { displayName: "Alice" },
      // As the streaks provider stores it: a list, unearned ones too.
      "users/alice/streaks/data": {
        badges: [
          { id: "first_step", name: "First log", earnedAt: "2026-01-01" },
          { id: "three_day", name: "3 days in a row", earnedAt: null },
        ],
      },
    });
    renderAt("/user/alice");
    const list = await screen.findByRole("list", { name: "Recent badges" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent)
    ).toEqual(["First log"]);
    // Consolidated onto one milestone shelf — no duplicate Medals cabinet.
    expect(screen.getByRole("heading", { name: "Badges" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Medals" })).toBeNull();
    expect(screen.queryByTestId("badge-collection")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "See all" }));
    expect(await screen.findByTestId("badge-collection")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.queryByTestId("badge-collection")).toBeNull();
    expect(
      screen.getByRole("list", { name: "Recent badges" })
    ).toBeInTheDocument();
  });

  it("never opens the collection on someone else's profile", async () => {
    // It reads the viewer's own streaks and progress.
    seedFirestore({
      "users/bob/public/profile": {
        displayName: "Bob",
        badgeSummary: { earnedMap: { first_step: "2026-01-01" } },
      },
    });
    renderAt("/user/bob?badges=all");
    expect(
      await screen.findByRole("list", { name: "Recent badges" })
    ).toBeInTheDocument();
    expect(screen.queryByTestId("badge-collection")).toBeNull();
    expect(screen.queryByRole("button", { name: "See all" })).toBeNull();
  });

  it("says how the first badge comes once it has read that there are none", async () => {
    // The shelf holds this line back until the read has answered
    // (BadgeShelf.test.tsx); this is the page telling it that it has.
    H.viewer = "alice";
    seedFirestore({
      "users/alice": { displayName: "Alice" },
      "users/alice/public/profile": { displayName: "Alice" },
    });
    renderAt("/user/alice");
    expect(
      await screen.findByText("Log a meal or a workout to earn your first.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "See all" })).toBeInTheDocument();
  });

  it("wraps the hero name column below the avatar at narrow large-text widths", async () => {
    H.viewer = "alice";
    seedFirestore({
      "users/alice": { displayName: "E2E Tester" },
      "users/alice/public/profile": { displayName: "E2E Tester" },
    });
    renderAt("/user/alice");
    const heading = await screen.findByRole("heading", {
      level: 1,
      name: "E2E Tester",
    });
    // The name's own row holds the button beside it, and wraps too.
    expect(heading.parentElement!.className).toContain("flex-wrap");
    const textCol = heading.parentElement!.parentElement!;
    const heroRow = textCol.parentElement!;
    expect(heroRow.className).toContain("flex-wrap");
    expect(textCol.className).toContain("min-w-[min(100%,10rem)]");
  });
});
