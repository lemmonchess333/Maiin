/**
 * Which tab Social opens on: Together, on every visit, whoever the viewer
 * follows (owner, 29 November 2026, reversing Mob2 call 6, which opened
 * on Feed once the viewer followed anyone). Only ?tab=feed opens Feed.
 * Firestore is the one fake (ADR-0009), with follows seeded as the app
 * writes them; the two tab views only say whether they are showing.
 */
import { vi, describe, expect, it, afterEach, beforeEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  act,
  fireEvent,
} from "@testing-library/react";
import {
  MemoryRouter,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "viewer" } },
}));
vi.mock("@/lib/auth", () => ({ useUid: () => "viewer" }));
vi.mock("@/hooks/useHiddenActivities", () => ({
  useHiddenActivities: () => ({ hidden: new Set(), ready: true }),
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ blocked: new Set(), ready: true }),
}));
vi.mock("@/hooks/useNotifications", () => ({
  useNotifications: () => ({
    items: [],
    unreadCount: 0,
    loading: false,
    error: null,
    retry: vi.fn(),
    markAllSeen: vi.fn(),
  }),
}));
vi.mock("@/components/social/NotificationsSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/social/views/CommunityView", () => ({
  default: ({ active }: { active: boolean }) =>
    active ? <p>Together showing</p> : null,
}));
/** The source the Feed was given, render by render: "none" while the
 *  page has not chosen one yet. */
const feed = vi.hoisted(() => ({ sources: [] as string[] }));
vi.mock("@/components/social/views/FeedView", () => ({
  default: ({
    active,
    feedSubTab,
    sourcePending,
  }: {
    active: boolean;
    feedSubTab: string;
    sourcePending?: boolean;
  }) => {
    if (!active) return null;
    feed.sources.push(sourcePending ? "none" : feedSubTab);
    return <p>Feed showing</p>;
  },
}));
vi.mock("@/features/spaces/SpacesDirectory", () => ({
  default: ({
    searchOnly,
    query,
    onQueryChange,
  }: {
    searchOnly?: boolean;
    query?: string;
    onQueryChange?: (query: string) => void;
  }) =>
    searchOnly ? (
      <input
        aria-label="Search spaces"
        value={query}
        onChange={(e) => onQueryChange?.(e.target.value)}
      />
    ) : null,
}));
vi.mock("@/components/social/views/PeopleView", () => ({
  default: () => null,
}));
vi.mock("@/lib/socialAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import Social from "@/pages/Social";
import { Timestamp } from "firebase/firestore";
import {
  failNextFirestore,
  flushSnapshots,
  resetFirestore,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { doc } from "firebase/firestore";
import { setDocGuarded } from "@/lib/firestoreWrite";

const follow = (target: string) => ({
  [`following/viewer/users/${target}`]: { followedAt: Timestamp.now() },
});

function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}

function open(url = "/social") {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Social />
      <Where />
    </MemoryRouter>
  );
}

afterEach(cleanup);
beforeEach(() => {
  resetFirestore();
  feed.sources = [];
});

it("opens on Together for someone who follows anyone", async () => {
  seedFirestore(follow("friend"));
  open();
  expect(await screen.findByText("Together showing")).toBeInTheDocument();
  await act(async () => {
    await flushSnapshots();
  });
  expect(screen.getByText("Together showing")).toBeInTheDocument();
  expect(screen.queryByText("Feed showing")).toBeNull();
  expect(screen.getByRole("radio", { name: "Together" })).toBeChecked();
});

/* The recording (t=49.3) opened on an empty page with neither tab
   chosen while the follow count was read. Together is there from the
   first frame. */
it("shows Together from its first frame, before the follows are read", () => {
  seedFirestore(follow("friend"));
  open();
  expect(screen.getByText("Together showing")).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Together" })).toBeChecked();
});

it("opens on Together for someone who follows nobody yet", async () => {
  open();
  expect(await screen.findByText("Together showing")).toBeInTheDocument();
  expect(screen.queryByText("Feed showing")).toBeNull();
});

it("opens on Together when the follow count cannot be read", async () => {
  failNextFirestore("onSnapshot", { code: "unavailable" });
  seedFirestore(follow("friend"));
  open();
  expect(await screen.findByText("Together showing")).toBeInTheDocument();
  expect(unfiredFailures()).toEqual([]);
});

it.each([
  ["/social?tab=together", "Together showing"],
  ["/social?tab=anything-else", "Together showing"],
  ["/social?circleCreate=race&circleTitle=Berlin", "Together showing"],
])(
  "%s opens on Together for someone who follows anyone",
  async (url, showing) => {
    seedFirestore(follow("friend"));
    open(url);
    expect(await screen.findByText(showing)).toBeInTheDocument();
    expect(screen.queryByText("Feed showing")).toBeNull();
  }
);

/* Together's Circles section strips the hand-off's params once it has
   read them (CirclesSection's effect); this does the same on a tap. */
function StripHandOff() {
  const [, setSearchParams] = useSearchParams();
  return (
    <button
      type="button"
      onClick={() => setSearchParams({}, { replace: true })}
    >
      Strip
    </button>
  );
}

it("stays on Together once the Circle hand-off's params are stripped", async () => {
  seedFirestore(follow("friend"));
  render(
    <MemoryRouter
      initialEntries={["/social?circleCreate=race&circleTitle=Berlin"]}
    >
      <Social />
      <StripHandOff />
      <Where />
    </MemoryRouter>
  );
  expect(await screen.findByText("Together showing")).toBeInTheDocument();
  act(() => screen.getByRole("button", { name: "Strip" }).click());
  expect(screen.getByTestId("where")).toHaveTextContent(/^$/);
  expect(screen.getByText("Together showing")).toBeInTheDocument();
  expect(screen.queryByText("Feed showing")).toBeNull();
});

it.each([[false], [true]])(
  "an explicit ?tab=feed opens Feed (follows anyone: %s)",
  async (followsAnyone) => {
    if (followsAnyone) seedFirestore(follow("friend"));
    open("/social?tab=feed");
    expect(await screen.findByText("Feed showing")).toBeInTheDocument();
    expect(screen.queryByText("Together showing")).toBeNull();
  }
);

it("stays on Together when the first follow lands during the visit", async () => {
  open();
  expect(await screen.findByText("Together showing")).toBeInTheDocument();
  await act(async () => {
    await setDocGuarded(
      doc({} as never, "following", "viewer", "users", "friend"),
      {
        followedAt: Timestamp.now(),
      }
    );
    await flushSnapshots();
  });
  expect(screen.getByText("Together showing")).toBeInTheDocument();
  expect(screen.queryByText("Feed showing")).toBeNull();
});

it("animates a switch for 425ms without keeping old posts in the panel", async () => {
  open();
  const first = await screen.findByText("Together showing");
  const panel = first.parentElement!;
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  Object.defineProperty(panel, "animate", {
    value: animate,
    configurable: true,
  });
  act(() => screen.getByRole("radio", { name: "Feed" }).click());
  await screen.findByText("Feed showing");
  expect(animate).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ duration: 425 })
  );
  expect(screen.queryByText("Together showing")).toBeNull();
  act(() => screen.getByRole("radio", { name: "Together" }).click());
  expect(cancel).toHaveBeenCalled();
});

it("choosing Feed says so in the address, and Together from Feed", async () => {
  seedFirestore(follow("friend"));
  open();
  await screen.findByText("Together showing");
  act(() => screen.getByRole("radio", { name: "Feed" }).click());
  expect(await screen.findByText("Feed showing")).toBeInTheDocument();
  expect(screen.getByTestId("where")).toHaveTextContent("?tab=feed");
  act(() => screen.getByRole("radio", { name: "Together" }).click());
  expect(await screen.findByText("Together showing")).toBeInTheDocument();
  expect(screen.getByTestId("where")).toHaveTextContent("?tab=together");
});

/* Layout already reserves --page-bottom-pad for the floating tab bar;
   repeating it on Social's PageShell doubled the bottom whitespace (~270 px). */
it("leaves tab-bar bottom clearance to Layout rather than doubling it", async () => {
  const { container } = render(
    <MemoryRouter initialEntries={["/social"]}>
      <Social />
    </MemoryRouter>
  );
  await screen.findByText("Together showing");
  const root = container.firstElementChild as HTMLElement;
  expect(root).toContainElement(
    screen.getByRole("heading", { name: "Social" })
  );
  expect(root.style.paddingBottom).toBe("");
});

function OpenInvite() {
  const navigate = useNavigate();
  return (
    <button onClick={() => void navigate("/social?tab=find")}>
      Open invite
    </button>
  );
}

it("reopens Search for a second invite after dismissing the first", async () => {
  render(
    <MemoryRouter initialEntries={["/social?tab=find"]}>
      <Social />
      <OpenInvite />
    </MemoryRouter>
  );
  const close = await screen.findByRole("button", {
    name: "Close people search",
  });
  act(() => close.click());
  expect(
    screen.queryByRole("button", { name: "Close people search" })
  ).toBeNull();
  act(() => screen.getByRole("button", { name: "Open invite" }).click());
  expect(
    await screen.findByRole("button", { name: "Close people search" })
  ).toBeInTheDocument();
});

/* With no source in the address the Feed opens on Following for someone
   who follows anyone and on Explore for someone who does not. Until the
   follow count is read the page gives the Feed no source: opening on
   Explore meanwhile draws Explore and then swaps it for Following, with
   the lines above the feed landing over the posts. */
describe("the Feed's source", () => {
  const settle = () =>
    act(async () => {
      await flushSnapshots();
    });
  /** The sources the Feed was given, in order, each once. */
  const sourcesInOrder = () =>
    feed.sources.filter((source, i) => source !== feed.sources[i - 1]);

  it("is not chosen before the follow count is read, then is Following for someone who follows anyone", async () => {
    seedFirestore(follow("friend"));
    open("/social?tab=feed");
    await screen.findByText("Feed showing");
    await settle();
    expect(sourcesInOrder()).toEqual(["none", "following"]);
    // Never Explore on the way.
    expect(feed.sources).not.toContain("explore");
  });

  it("is Explore for someone who follows nobody, chosen once the count says so", async () => {
    open("/social?tab=feed");
    await screen.findByText("Feed showing");
    await settle();
    expect(sourcesInOrder()).toEqual(["none", "explore"]);
  });

  it("is Explore when the count cannot be read", async () => {
    failNextFirestore("onSnapshot", { code: "unavailable" });
    seedFirestore(follow("friend"));
    open("/social?tab=feed");
    await screen.findByText("Feed showing");
    await settle();
    expect(unfiredFailures()).toEqual([]);
    expect(sourcesInOrder()).toEqual(["none", "explore"]);
  });

  it.each(["following", "explore", "communities"])(
    "waits for nothing when the address names %s",
    async (source) => {
      seedFirestore(follow("friend"));
      open(`/social?tab=feed&feed=${source}`);
      await screen.findByText("Feed showing");
      await settle();
      expect(sourcesInOrder()).toEqual([source]);
    }
  );

  it("waits for nothing on Feed once Together has had the count", async () => {
    seedFirestore(follow("friend"));
    open();
    await screen.findByText("Together showing");
    await settle();
    act(() => screen.getByRole("radio", { name: "Feed" }).click());
    await screen.findByText("Feed showing");
    expect(sourcesInOrder()).toEqual(["following"]);
  });

  it("stays where the visit opened when a first follow lands during it", async () => {
    open("/social?tab=feed");
    await screen.findByText("Feed showing");
    await settle();
    await act(async () => {
      await setDocGuarded(
        doc({} as never, "following", "viewer", "users", "friend"),
        { followedAt: Timestamp.now() }
      );
      await flushSnapshots();
    });
    expect(sourcesInOrder()).toEqual(["none", "explore"]);
  });
});

it("offers Spaces and races through the existing header search", async () => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(screen.getByRole("radio", { name: "Spaces & races" }));
  expect(screen.getByLabelText("Search spaces")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Close search" })
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "People" }));
  expect(screen.queryByLabelText("Search spaces")).toBeNull();
});

it("keeps what was typed for Spaces and races while People is showing", () => {
  open();
  const spaces = () => screen.getByLabelText("Search spaces");
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(screen.getByRole("radio", { name: "Spaces & races" }));
  fireEvent.change(spaces(), { target: { value: "marathon" } });
  fireEvent.click(screen.getByRole("radio", { name: "People" }));
  fireEvent.click(screen.getByRole("radio", { name: "Spaces & races" }));
  expect(spaces()).toHaveValue("marathon");
  // A search opened again starts empty.
  fireEvent.click(screen.getByRole("button", { name: "Close search" }));
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(screen.getByRole("radio", { name: "Spaces & races" }));
  expect(spaces()).toHaveValue("");
});
