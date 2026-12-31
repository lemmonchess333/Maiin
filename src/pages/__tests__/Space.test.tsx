/**
 * `/space/:spaceId` — the members' page, after the coach posts were retired.
 *
 * What these pin, against the Firestore fake:
 *   - the old weekly coach posts stay hidden (they are still in Firestore);
 *   - a pinned Tropos Team note sits above "From members", not in it;
 *   - membership is one small control: Join, or Joined with a confirmed
 *     Leave, and each writes or deletes the member document;
 *   - an empty space offers the member their last session, and the
 *     composer opens with it attached;
 *   - Share hands the Space's link to the share sheet, or copies it;
 *   - the week's figures show once enough members trained, and the
 *     Sessions view lists the members' public sessions (Run27 call 11).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import {
  MemoryRouter,
  Routes,
  Route,
  useLocation,
  useNavigate,
} from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const restriction = vi.hoisted(() => ({ isRestricted: false, loading: false }));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => restriction,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
const h = vi.hoisted(() => ({
  sessions: [] as unknown[],
  raceGoal: null as Record<string, unknown> | null,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "viewer" },
    profile: { displayName: "Sam", uid: "viewer", raceGoal: h.raceGoal },
  }),
  useUid: () => "viewer",
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({
    blocked: new Set(),
    ready: true,
    addBlocked: vi.fn(),
  }),
}));
// Run27 call 11: a session's card has its own suite; here it only says
// whose session rendered.
vi.mock("@/components/social/ActivityCard", () => ({
  default: ({ feedItem }: { feedItem: { authorName: string } }) => (
    <article data-testid="session-card">{feedItem.authorName}</article>
  ),
}));
vi.mock("@/features/spaces/useRecentSessions", () => ({
  useRecentSessions: () => h.sessions,
}));
vi.mock("@/features/spaces/useSpacePostLikes", () => ({
  useSpacePostLikes: () => ({ liked: new Set(), deltas: {}, toggle: vi.fn() }),
}));
// The card and the composer have their own suites; here they only need to
// say which post rendered and how the composer was opened.
vi.mock("@/features/spaces/SpacePostCard", () => ({
  default: ({
    post,
    postId,
    onEdited,
    onStale,
  }: {
    post: { authorName: string; body: string; editedAt?: unknown };
    postId: string;
    onEdited: (postId: string, now: { body: string; edited: boolean }) => void;
    onStale: () => void;
  }) => (
    <article
      data-testid="space-post"
      data-edited={post.editedAt ? "true" : undefined}
      onDoubleClick={() =>
        onEdited(postId, { body: "New words.", edited: true })
      }
      onContextMenu={onStale}
    >
      {post.authorName}: {post.body}
    </article>
  ),
}));
vi.mock("@/features/spaces/SpacePostComposer", () => ({
  default: ({
    open,
    attachLatest,
  }: {
    open: boolean;
    attachLatest: boolean;
  }) =>
    open ? (
      <div data-testid="composer" data-attach-latest={String(attachLatest)} />
    ) : null,
}));

import Space from "../Space";
import { Timestamp } from "firebase/firestore";
import {
  deferReads,
  failNextFirestore,
  flushSnapshots,
  pendingReads,
  readDoc,
  rejectRead,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { __resetRememberedHeightsForTests } from "@/hooks/useRememberedHeight";
import { toast } from "@/lib/toast";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { spaceDef } from "@/features/spaces/spaceDefs";
import { raceEventDates } from "@/features/spaces/raceDates";

const SPACE = "spaces/womens-running";
const MEMBER_DOC = `${SPACE}/members/viewer`;
const NOW = new Date(2026, 8, 23, 12, 0);
/** A race's first day as the code holds it, at midnight. */
function raceSpace(id: string): Date {
  const event = spaceDef(id)?.event;
  if (!event) throw new Error(`no race ${id}`);
  return parseLocalDate(raceEventDates(event)[0]);
}
const at = (d: Date) => Timestamp.fromDate(d);

const COACH = {
  authorId: "tropos-coach",
  authorName: "Tropos Coach",
  title: "What's your week one win?",
  body: "New week, clean slate.",
  official: true,
  likeCount: 0,
  commentCount: 0,
  createdAt: at(new Date(2026, 8, 21, 6)),
};
const TEAM_NOTE = {
  authorId: "ops-uid",
  authorName: "Tropos Team",
  body: "Say hi and share what you're training for.",
  official: true,
  pinned: true,
  likeCount: 0,
  commentCount: 0,
  createdAt: at(new Date(2026, 7, 1, 9)),
};
const PRIYA = {
  authorId: "priya-uid",
  authorName: "Priya S.",
  body: "First 10K done this morning.",
  likeCount: 3,
  commentCount: 1,
  createdAt: at(new Date(2026, 8, 23, 8)),
};

function renderSpace() {
  return render(
    <MemoryRouter initialEntries={["/space/womens-running"]}>
      <Routes>
        <Route path="/space/:spaceId" element={<Space />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  resetFirestore();
  // The hero remembers its height by Space; each test starts with none.
  __resetRememberedHeightsForTests();
  localStorage.clear();
  h.sessions = [];
  h.raceGoal = null;
});

afterEach(() => {
  cleanup();
  expect(unfiredFailures()).toEqual([]);
  vi.useRealTimers();
});

it("requires London's assigned day and sends that day to the training editor", async () => {
  function TrainingDestination() {
    const location = useLocation();
    return <output data-testid="training-query">{location.search}</output>;
  }
  render(
    <MemoryRouter initialEntries={["/space/london-marathon"]}>
      <Routes>
        <Route path="/space/:spaceId" element={<Space />} />
        <Route path="/settings/run-plan" element={<TrainingDestination />} />
      </Routes>
    </MemoryRouter>
  );
  const train = await screen.findByRole("button", {
    name: "Train for this race",
  });
  expect(screen.getByText("24–25 April 2027")).toBeInTheDocument();
  expect(train).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Your assigned race day"), {
    target: { value: "2027-04-25" },
  });
  expect(screen.getByTestId("race-days-to-go")).toHaveTextContent(
    "214 days to go"
  );
  fireEvent.change(screen.getByLabelText("Your assigned race day"), {
    target: { value: "2027-04-24" },
  });
  expect(screen.getByTestId("race-days-to-go")).toHaveTextContent(
    "213 days to go"
  );
  expect(train).toBeEnabled();
  expect(document.querySelector(".race-ticket-stub")).toBeNull();
  const cover = document.querySelector(".photo-hero--short");
  expect(cover).toHaveTextContent("Marathon · London");
  expect(cover).not.toHaveTextContent(/24–25 Apr/);
  expect(screen.getByTestId("race-days-to-go").parentElement).toHaveTextContent(
    "24–25 April 2027"
  );
  fireEvent.click(screen.getByRole("radio", { name: "Discussion" }));
  expect(await screen.findByRole("radio", { name: "Posts" })).toHaveAttribute(
    "aria-checked",
    "true"
  );
  expect(train).not.toBeVisible();
  fireEvent.click(screen.getByRole("radio", { name: "Race day" }));
  expect(screen.getByLabelText("Your assigned race day")).toHaveValue(
    "2027-04-24"
  );
  fireEvent.click(train);
  expect(await screen.findByTestId("training-query")).toHaveTextContent(
    "date=2027-04-24"
  );
});

describe("race circle hand-off for a two-day race", () => {
  function CircleDestination() {
    const query = new URLSearchParams(useLocation().search);
    return <output>{query.get("circleDate")}</output>;
  }

  function renderLondon(savedDay?: string) {
    if (savedDay) {
      h.raceGoal = {
        distance: "marathon",
        targetDate: savedDay,
        eventSpaceId: "london-marathon",
      };
    }
    render(
      <MemoryRouter initialEntries={["/space/london-marathon"]}>
        <Routes>
          <Route path="/space/:spaceId" element={<Space />} />
          <Route path="/social" element={<CircleDestination />} />
        </Routes>
      </MemoryRouter>
    );
  }

  const create = { name: "Start a race circle" };

  it.each([
    ["chosen", "2027-04-24"],
    ["chosen", "2027-04-25"],
    ["saved", "2027-04-24"],
    ["saved", "2027-04-25"],
  ])("sends the %s day %s to the circle", async (source, day) => {
    renderLondon(source === "saved" ? day : undefined);
    const button = await screen.findByRole("button", create);
    if (source === "chosen") {
      fireEvent.change(screen.getByLabelText("Your assigned race day"), {
        target: { value: day },
      });
    }
    fireEvent.click(button);
    expect(await screen.findByRole("status")).toHaveTextContent(day);
  });

  it("uses the remaining day for an unassigned runner on Sunday", async () => {
    vi.setSystemTime(new Date(2027, 3, 25, 7));
    renderLondon();
    fireEvent.click(await screen.findByRole("button", create));
    expect(await screen.findByRole("status")).toHaveTextContent("2027-04-25");
  });

  it("does not move Saturday's runner to Sunday after their own race", async () => {
    vi.setSystemTime(new Date(2027, 3, 25, 7));
    renderLondon("2027-04-24");
    expect(await screen.findByText("Your race day has passed")).toBeVisible();
    expect(screen.queryByRole("button", create)).not.toBeInTheDocument();
  });
});

describe("Space page", () => {
  // Run26 (2): an ultra listed by its kilometres trains for the plan's
  // ultra nearest them, 100 km a 100K (was: no plan for any ultra).
  it("shows an ultra's distance and organiser, and offers its 100K plan", async () => {
    function TrainingDestination() {
      const location = useLocation();
      return <output data-testid="training-query">{location.search}</output>;
    }
    render(
      <MemoryRouter initialEntries={["/space/race-to-the-stones-100k"]}>
        <Routes>
          <Route path="/space/:spaceId" element={<Space />} />
          <Route path="/settings/run-plan" element={<TrainingDestination />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText(/km ultra/)).toHaveTextContent(
      "100 km ultra"
    );
    // A race with an entry link links out once, as the entry button.
    const enter = screen.getByRole("link", { name: /^Enter this race/ });
    expect(enter).toHaveAttribute(
      "href",
      "https://www.thresholdtrailseries.com/race-to-the-stones/"
    );
    expect(enter).toHaveAttribute("target", "_blank");
    expect(
      screen.queryByRole("link", { name: "Visit official website" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Tropos has no plan for this distance/)
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Train for this race" })
    );
    expect(await screen.findByTestId("training-query")).toHaveTextContent(
      "distance=100k"
    );
  });
  it("hides the retired coach posts and puts the pinned team note above the members", async () => {
    seedFirestore({
      [MEMBER_DOC]: { uid: "viewer", joinedAt: at(new Date(2026, 8, 1)) },
      [`${SPACE}/posts/coach-2026-09-21`]: COACH,
      [`${SPACE}/posts/team-intro`]: TEAM_NOTE,
      [`${SPACE}/posts/p1`]: PRIYA,
    });
    renderSpace();

    const heading = await screen.findByRole("heading", {
      name: "From members",
    });
    await screen.findByText(/Priya S\./);
    const posts = screen.getAllByTestId("space-post");
    expect(posts.map((p) => p.textContent)).toEqual([
      `Tropos Team: ${TEAM_NOTE.body}`,
      `Priya S.: ${PRIYA.body}`,
    ]);
    expect(screen.queryByText(/Tropos Coach/)).toBeNull();
    // The team note precedes the members' heading; Priya's post follows it.
    expect(
      heading.compareDocumentPosition(posts[0]) &
        Node.DOCUMENT_POSITION_PRECEDING
    ).toBeTruthy();
    expect(
      heading.compareDocumentPosition(posts[1]) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // This week's count leaves out the coach post and last month's note.
    expect(screen.getByText(/this week/).textContent).toBe("1 post this week");
  });

  it("a member leaves only after confirming", async () => {
    seedFirestore({
      [MEMBER_DOC]: { uid: "viewer", joinedAt: at(new Date(2026, 8, 1)) },
      [`${SPACE}/posts/p1`]: PRIYA,
    });
    renderSpace();

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Joined. Leave Women's Running",
      })
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByText("Leave Women's Running?")
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(readDoc(MEMBER_DOC)).toBeDefined();

    fireEvent.click(
      screen.getByRole("button", { name: "Joined. Leave Women's Running" })
    );
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Leave",
      })
    );
    await screen.findByRole("button", { name: "Join" });
    await waitFor(() => expect(readDoc(MEMBER_DOC)).toBeUndefined());
    // With posts showing, the members' heading offers "Write a post" only
    // to members.
    expect(screen.queryByRole("button", { name: "Write a post" })).toBeNull();
  });

  it("an empty space asks a visitor to join, then offers the new member their last session", async () => {
    h.sessions = [{ kind: "run", run: { id: "r1" } }];
    seedFirestore({ [`${SPACE}/posts/coach-2026-09-21`]: COACH });
    renderSpace();

    await screen.findByText("No posts from members yet");
    expect(screen.getByText("Join to post here.")).toBeInTheDocument();
    // One Join on the page, the hero's.
    expect(screen.getAllByRole("button", { name: /^Join/ })).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Share your last session" })
    ).toBeNull();
    expect(screen.getByText("New space")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Share your last session" })
    );
    await waitFor(() => expect(readDoc(MEMBER_DOC)).toBeDefined());
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-attach-latest",
      "true"
    );
  });

  it("shows an edit at once, and reads the posts again when one had changed elsewhere", async () => {
    seedFirestore({
      [`${SPACE}/posts/p1`]: { ...PRIYA, body: "First." },
      [`${SPACE}/posts/p2`]: { ...PRIYA, body: "Another." },
    });
    renderSpace();
    const card = (await screen.findByText(/First\./)) as HTMLElement;
    fireEvent.doubleClick(card);
    expect(card).toHaveTextContent("New words.");
    expect(card).toHaveAttribute("data-edited", "true");
    expect(screen.getByText(/Another\./)).not.toHaveAttribute("data-edited");

    seedFirestore({
      [`${SPACE}/posts/p1`]: { ...PRIYA, body: "From the iPad." },
    });
    fireEvent.contextMenu(card);
    expect(await screen.findByText(/From the iPad\./)).toBe(card);
  });

  it("says the posts couldn’t load, rather than that there are none, and tries again", async () => {
    failNextFirestore("getDocs", { path: `${SPACE}/posts` });
    seedFirestore({ [`${SPACE}/posts/coach-2026-09-21`]: COACH });
    renderSpace();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t load posts"
    );
    expect(unfiredFailures()).toEqual([]);
    expect(screen.queryByText("No posts from members yet")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    // The retry reads again; the space really has no member posts.
    await screen.findByText("No posts from members yet");
    expect(screen.queryByText("Couldn’t load posts")).toBeNull();
  });

  it("an empty answer from this phone's cache is not an empty space", async () => {
    setSnapshotMetadata(`${SPACE}/posts`, { fromCache: true });
    renderSpace();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t load posts"
    );
  });

  describe("more than a page of posts", () => {
    /* Space.tsx reads 50 posts a page. 51 member posts this week, a
       minute apart: post 1 is the newest, post 51 the oldest, which the
       first page leaves out. */
    const POSTS_PAGE_SIZE = 50;
    function seedPosts(n: number) {
      const tree: Record<string, Record<string, unknown>> = {};
      for (let i = 1; i <= n; i++) {
        tree[`${SPACE}/posts/p${i}`] = {
          ...PRIYA,
          body: `Post ${i}`,
          createdAt: at(new Date(NOW.getTime() - i * 60_000)),
        };
      }
      seedFirestore(tree);
    }

    it("reads one page, then the next from where it stopped", async () => {
      seedPosts(POSTS_PAGE_SIZE + 1);
      renderSpace();
      await screen.findByText(/Post 1$/);
      expect(screen.getAllByTestId("space-post")).toHaveLength(POSTS_PAGE_SIZE);
      expect(screen.queryByText(/Post 51$/)).toBeNull();
      // More wait and the oldest loaded is from this week: "50+".
      expect(screen.getByText(/this week/).textContent).toBe(
        `${POSTS_PAGE_SIZE}+ posts this week`
      );

      fireEvent.click(screen.getByRole("button", { name: "Load more posts" }));
      await screen.findByText(/Post 51$/);
      expect(screen.getAllByTestId("space-post")).toHaveLength(
        POSTS_PAGE_SIZE + 1
      );
      // The second page was short: nothing more to load, and the count is
      // the whole week.
      expect(
        screen.queryByRole("button", { name: "Load more posts" })
      ).toBeNull();
      expect(screen.getByText(/this week/).textContent).toBe(
        `${POSTS_PAGE_SIZE + 1} posts this week`
      );
    });

    it("offers no Load more when one page holds every post", async () => {
      seedPosts(3);
      renderSpace();
      await screen.findByText(/Post 3$/);
      expect(
        screen.queryByRole("button", { name: "Load more posts" })
      ).toBeNull();
    });

    it("a failed Load more keeps the posts shown and the button to try again", async () => {
      seedPosts(POSTS_PAGE_SIZE + 1);
      renderSpace();
      await screen.findByText(/Post 1$/);
      failNextFirestore("getDocs", { path: `${SPACE}/posts` });
      fireEvent.click(screen.getByRole("button", { name: "Load more posts" }));
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          "Couldn’t load more posts. Try again."
        )
      );
      expect(screen.getAllByTestId("space-post")).toHaveLength(POSTS_PAGE_SIZE);
      fireEvent.click(
        await screen.findByRole("button", { name: "Load more posts" })
      );
      await screen.findByText(/Post 51$/);
    });
  });

  it("with no session to share, the empty state opens a plain post", async () => {
    seedFirestore({
      [MEMBER_DOC]: { uid: "viewer", joinedAt: at(new Date(2026, 8, 1)) },
    });
    renderSpace();

    fireEvent.click(
      await screen.findByRole("button", { name: "Write a post" })
    );
    expect(screen.getByTestId("composer")).toHaveAttribute(
      "data-attach-latest",
      "false"
    );
  });
});

it("sends a runner to the organiser's entry page, outside the app, beside the website (Reg1)", async () => {
  render(
    <MemoryRouter initialEntries={["/space/london-marathon"]}>
      <Routes>
        <Route path="/space/:spaceId" element={<Space />} />
      </Routes>
    </MemoryRouter>
  );
  const enter = await screen.findByRole("link", {
    name: "Enter this race on the organiser’s website, outside Tropos",
  });
  expect(enter).toHaveTextContent("Enter this race");
  expect(enter).toHaveAttribute(
    "href",
    "https://www.londonmarathonevents.co.uk/ballot"
  );
  expect(enter).toHaveAttribute("target", "_blank");
  expect(enter).toHaveAttribute("rel", "noopener noreferrer");
  expect(screen.getByText("Entry is by ballot.")).toBeInTheDocument();
  // One link out per race (owner 2026-11-23): the entry button stands in
  // for the official site, even when the two are different pages.
  expect(
    screen.queryByRole("link", { name: "Visit official website" })
  ).not.toBeInTheDocument();
});

it("offers no entry button for a race with no entry link", async () => {
  render(
    <MemoryRouter initialEntries={["/space/new-york-city-marathon"]}>
      <Routes>
        <Route path="/space/:spaceId" element={<Space />} />
      </Routes>
    </MemoryRouter>
  );
  expect(
    await screen.findByRole("link", { name: "Visit official website" })
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: /^Enter this race/ })
  ).not.toBeInTheDocument();
});

// The race's page leads with how long is left (24 December 2026), where it
// was a date to count from.
it("counts the days to a race, and names its day under them", async () => {
  const day = raceSpace("london-marathon");
  const left = new Date(day);
  left.setDate(left.getDate() - 12);
  left.setHours(9);
  vi.setSystemTime(left);
  render(
    <MemoryRouter initialEntries={["/space/london-marathon"]}>
      <Routes>
        <Route path="/space/:spaceId" element={<Space />} />
      </Routes>
    </MemoryRouter>
  );
  expect(await screen.findByTestId("race-days-to-go")).toHaveTextContent(
    "12 days to go"
  );
});

it("shows an expired race as awaiting its next edition without a training action", async () => {
  vi.setSystemTime(new Date("2099-01-01T12:00:00Z"));
  render(
    <MemoryRouter initialEntries={["/space/berlin-marathon"]}>
      <Routes>
        <Route path="/space/:spaceId" element={<Space />} />
      </Routes>
    </MemoryRouter>
  );
  expect(
    await screen.findByText("Next date to be announced")
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Train for this race/i })
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: /Visit official website/i })
  ).toHaveAttribute("href", "https://www.bmw-berlin-marathon.com/en/");
  // No entry button once the date has passed: the next edition's is not
  // known, so "Enter this race" could not be true.
  expect(
    screen.queryByRole("link", { name: /^Enter this race/ })
  ).not.toBeInTheDocument();
});

describe("a restricted account (S4e)", () => {
  afterEach(() => {
    restriction.isRestricted = false;
  });

  it("can read a Space, is told why it can't join, and Join writes nothing", async () => {
    restriction.isRestricted = true;
    seedFirestore({ [`${SPACE}/posts/coach-2026-09-21`]: COACH });
    renderSpace();

    expect(
      await screen.findByText("Your account is restricted")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith(
      "Your account is restricted, so you can’t do this for now.",
      expect.anything()
    );
    expect(screen.getByRole("button", { name: "Join" })).toBeInTheDocument();
    expect(readDoc(MEMBER_DOC)).toBeUndefined();
  });
});

describe("race identity (SOC-P2f)", () => {
  const PUBLIC_PROFILE = "users/viewer/public/profile";
  const renderRace = (spaceId: string) =>
    render(
      <MemoryRouter initialEntries={[`/space/${spaceId}`]}>
        <Routes>
          <Route path="/space/:spaceId" element={<Space />} />
        </Routes>
      </MemoryRouter>
    );
  const raceSwitch = () =>
    screen.queryByRole("switch", {
      name: "Show your race on your public profile",
    });

  beforeEach(() => {
    // A goal set from the race catalogue carries its race space's id.
    h.raceGoal = {
      distance: "marathon",
      targetDate: "2027-04-25",
      eventName: "London Marathon",
      eventSpaceId: "london-marathon",
    };
    seedFirestore({ [PUBLIC_PROFILE]: { displayName: "Sam" } });
  });

  it("offers the switch on your race's space and on no other race", async () => {
    renderRace("manchester-marathon");
    // Reading posts is now behind Discussion. Returning to race day
    // must keep identity controls confined to the viewer's own race.
    fireEvent.click(await screen.findByRole("radio", { name: "Discussion" }));
    await screen.findByText("No posts from members yet");
    fireEvent.click(screen.getByRole("radio", { name: "Race day" }));
    expect(
      screen.getByRole("button", { name: "Train for this race" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Show on your profile")).toBeNull();
    expect(raceSwitch()).toBeNull();
    cleanup();

    renderRace("london-marathon");
    expect(await screen.findByText("Show on your profile")).toBeInTheDocument();
    expect(raceSwitch()).toHaveAttribute("aria-checked", "false");
  });

  it("switching it on puts the race on your public profile, and off takes it away", async () => {
    renderRace("london-marathon");
    await screen.findByText("Show on your profile");
    const toggle = raceSwitch()!;

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(readDoc(PUBLIC_PROFILE)?.trainingForSpaceId).toBe(
        "london-marathon"
      )
    );
    expect(toggle).toHaveAttribute("aria-checked", "true");
    // A merge: the rest of the public profile stays.
    expect(readDoc(PUBLIC_PROFILE)?.displayName).toBe("Sam");

    await waitFor(() => expect(toggle).toBeEnabled());
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(readDoc(PUBLIC_PROFILE)?.trainingForSpaceId).toBeNull()
    );
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });
});

describe("Run27 call 11: sharing, the week and the members' sessions", () => {
  afterEach(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
  });

  it("Share hands the Space's link to the share sheet", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: share,
    });
    renderSpace();
    fireEvent.click(
      await screen.findByRole("button", { name: "Share Women's Running" })
    );
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0][0].url).toBe(
      "https://troposfit.com/space/womens-running"
    );
  });

  it("with no share sheet, Share copies the link and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    renderSpace();
    fireEvent.click(
      await screen.findByRole("button", { name: "Share Women's Running" })
    );
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        "https://troposfit.com/space/womens-running"
      )
    );
    expect(toast.success).toHaveBeenCalledWith("Link copied.");
  });

  it("shows the week's figures once enough members trained, naming no one", async () => {
    seedFirestore({
      [`${SPACE}/weeks/${localWeekKey(NOW)}`]: {
        weekKey: localWeekKey(NOW),
        members: 38,
        sessions: 127,
        meters: 412_300,
        updatedAt: at(NOW),
      },
    });
    renderSpace();
    expect(await screen.findByTestId("space-week")).toHaveTextContent(
      "38 members trained this week: 127 sessions, 412 km"
    );
  });

  it("shows nothing for a quiet week", async () => {
    seedFirestore({
      [`${SPACE}/weeks/${localWeekKey(NOW)}`]: {
        weekKey: localWeekKey(NOW),
        quiet: true,
        updatedAt: at(NOW),
      },
      [`${SPACE}/posts/p1`]: PRIYA,
    });
    renderSpace();
    await screen.findByText(/Priya S\./);
    expect(screen.queryByTestId("space-week")).toBeNull();
  });

  it("Sessions lists the members' public sessions and keeps the choice in the address", async () => {
    function Where() {
      return <output data-testid="where">{useLocation().search}</output>;
    }
    seedFirestore({
      [`${SPACE}/posts/p1`]: PRIYA,
      [`${SPACE}/sessions/run1`]: {
        activityId: "run1",
        authorId: "maya-uid",
        createdAt: at(new Date(2026, 8, 23, 7)),
      },
      "activities/run1": {
        authorId: "maya-uid",
        authorName: "Maya",
        type: "run",
        visibility: "public",
        distance: 8000,
        kudosCount: 0,
        commentCount: 0,
        createdAt: at(new Date(2026, 8, 23, 7)),
      },
    });
    render(
      <MemoryRouter initialEntries={["/space/womens-running"]}>
        <Routes>
          <Route
            path="/space/:spaceId"
            element={
              <>
                <Space />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByText(/Priya S\./);
    expect(screen.queryByTestId("session-card")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Sessions" }));
    expect(await screen.findByTestId("session-card")).toHaveTextContent("Maya");
    // The posts make way for the sessions.
    expect(screen.queryByTestId("space-post")).toBeNull();
    expect(screen.getByTestId("where")).toHaveTextContent("view=sessions");
    fireEvent.click(screen.getByRole("radio", { name: "Posts" }));
    expect(await screen.findByTestId("space-post")).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("");
  });
});

/* The Tropos Team's pinned notes come in the posts read and stand above
   "From members". With the heading drawn before that read, a note lands
   over it and pushes it and everything under it down the page. */
describe("while the posts are being read", () => {
  afterEach(async () => {
    cleanup();
    resumeReads();
    releaseAllReads();
    await flushSnapshots();
  });
  const placeholder = () => screen.queryByTestId("space-members-loading");
  const membersHeading = () =>
    screen.queryByRole("heading", { name: "From members" });

  it("holds the members' half as a placeholder, then draws the note and the half together", async () => {
    seedFirestore({
      [MEMBER_DOC]: { uid: "viewer", joinedAt: at(new Date(2026, 8, 1)) },
      [`${SPACE}/posts/team-intro`]: TEAM_NOTE,
      [`${SPACE}/posts/p1`]: PRIYA,
    });
    deferReads();
    renderSpace();
    // The hero is drawn at once: it needs nothing read.
    expect(
      await screen.findByRole("heading", { level: 1, name: "Women's Running" })
    ).toBeInTheDocument();
    expect(placeholder()).toHaveAttribute("aria-label", "Loading posts");
    expect(membersHeading()).toBeNull();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByTestId("space-post")).toBeNull();

    resumeReads();
    releaseAllReads();
    const heading = await screen.findByRole("heading", {
      name: "From members",
    });
    expect(placeholder()).toBeNull();
    const posts = screen.getAllByTestId("space-post");
    expect(posts.map((p) => p.textContent)).toEqual([
      `Tropos Team: ${TEAM_NOTE.body}`,
      `Priya S.: ${PRIYA.body}`,
    ]);
    expect(
      heading.compareDocumentPosition(posts[0]) &
        Node.DOCUMENT_POSITION_PRECEDING
    ).toBeTruthy();
  });

  it("holds it on the Sessions view too", async () => {
    deferReads();
    render(
      <MemoryRouter initialEntries={["/space/womens-running?view=sessions"]}>
        <Routes>
          <Route path="/space/:spaceId" element={<Space />} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByRole("heading", { level: 1, name: "Women's Running" });
    expect(placeholder()).toBeInTheDocument();
    expect(membersHeading()).toBeNull();
  });

  it("a read that fails ends the wait: the half is drawn, saying so", async () => {
    seedFirestore({ [`${SPACE}/posts/team-intro`]: TEAM_NOTE });
    deferReads();
    renderSpace();
    await screen.findByRole("heading", { level: 1, name: "Women's Running" });
    expect(placeholder()).toBeInTheDocument();

    expect(rejectRead(pendingReads().indexOf(`${SPACE}/posts`))).toBe(true);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t load posts"
    );
    expect(placeholder()).toBeNull();
    expect(membersHeading()).toBeInTheDocument();
  });
});

/* The hero's week line and plan-group line are read after the name is
   drawn, and each adds a line under it. The words sit at the hero's foot,
   so a line landing lifts the name. jsdom lays nothing out: a remembered
   height is put where the phone keeps it, and a drawn hero is given its
   height by hand. */
describe("the hero while its lines are being read", () => {
  const KEPT = "tropos.height.space-hero:womens-running:viewer";
  const rememberWordsAt = (height: number) =>
    localStorage.setItem(
      KEPT,
      JSON.stringify({ height, width: window.innerWidth, text: 16 })
    );
  const keptHeight = () => {
    const kept = localStorage.getItem(KEPT);
    return kept === null
      ? null
      : (JSON.parse(kept) as { height: number }).height;
  };
  const realOffsetHeight = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetHeight"
  );
  const layOutAt = (height: number) =>
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get: () => height,
    });
  const WEEK = {
    [`${SPACE}/weeks/${localWeekKey(NOW)}`]: {
      weekKey: localWeekKey(NOW),
      members: 38,
      sessions: 127,
      meters: 412_300,
      updatedAt: at(NOW),
    },
  };
  /** The hero's words, and the row they share with Join. */
  const hero = async () => {
    const words = (
      await screen.findByRole("heading", { level: 1, name: "Women's Running" })
    ).parentElement as HTMLElement;
    return { words, row: words.parentElement as HTMLElement };
  };

  afterEach(async () => {
    cleanup();
    resumeReads();
    releaseAllReads();
    await flushSnapshots();
    if (realOffsetHeight)
      Object.defineProperty(
        HTMLElement.prototype,
        "offsetHeight",
        realOffsetHeight
      );
  });

  it("keeps the words at the height they last had in this Space, with the name at the top", async () => {
    rememberWordsAt(148);
    seedFirestore(WEEK);
    deferReads();
    renderSpace();
    const { words, row } = await hero();
    expect(screen.queryByTestId("space-week")).toBeNull();
    expect(row.style.minHeight).toBe("148px");
    expect(words).toHaveClass("self-start");

    resumeReads();
    releaseAllReads();
    expect(await screen.findByTestId("space-week")).toBeInTheDocument();
    // Read: the words are their own height, at the hero's foot again.
    expect(row.style.minHeight).toBe("");
    expect(words).not.toHaveClass("self-start");
  });

  it("holds nothing the first time in a Space", async () => {
    seedFirestore(WEEK);
    deferReads();
    renderSpace();
    const { words, row } = await hero();
    expect(row.style.minHeight).toBe("");
    expect(words).not.toHaveClass("self-start");
  });

  it("remembers the words once their lines are read, and not before", async () => {
    seedFirestore(WEEK);
    layOutAt(148);
    deferReads();
    renderSpace();
    await hero();
    expect(keptHeight()).toBeNull();

    resumeReads();
    releaseAllReads();
    await screen.findByTestId("space-week");
    await waitFor(() => expect(keptHeight()).toBe(148));
  });

  it("keeps one Space's height from another's", async () => {
    localStorage.setItem(
      "tropos.height.space-hero:london-marathon:viewer",
      JSON.stringify({ height: 148, width: window.innerWidth, text: 16 })
    );
    deferReads();
    renderSpace();
    const { row } = await hero();
    expect(row.style.minHeight).toBe("");
  });
});

describe("Space page — switching spaces", () => {
  it("clears the previous Space's posts immediately when navigating to another Space", async () => {
    seedFirestore({
      [`${SPACE}/posts/p1`]: PRIYA,
      "spaces/london-marathon/posts/lm1": {
        ...PRIYA,
        authorName: "Alex M.",
        body: "Tapering for London.",
      },
    });
    let go: ((path: string) => void) | null = null;
    function Switcher() {
      const navigate = useNavigate();
      go = navigate;
      return null;
    }
    render(
      <MemoryRouter initialEntries={["/space/womens-running"]}>
        <Switcher />
        <Routes>
          <Route path="/space/:spaceId" element={<Space />} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByText(/First 10K done this morning\./);

    deferReads();
    act(() => {
      go?.("/space/london-marathon");
    });
    expect(screen.queryByText(/First 10K done this morning\./)).toBeNull();

    resumeReads();
    releaseAllReads();
    fireEvent.click(await screen.findByRole("radio", { name: "Discussion" }));
    await screen.findByText(/Tapering for London\./);
    expect(screen.queryByText(/First 10K done this morning\./)).toBeNull();
  });
});
