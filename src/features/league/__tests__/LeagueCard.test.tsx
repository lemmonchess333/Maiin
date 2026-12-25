/**
 * The weekly league's card on Social (Soc15 call 3), in each of its four
 * states, from what the server wrote: not joined (what joining shows and
 * to whom, and Join), locked ("4 so far", and no count under three), waiting for Monday, and in a
 * group (tier, place, points, sessions against the plan, "Ends Sunday").
 * Joining goes through the callable; a restricted account is told why it
 * cannot. Firestore runs on the one fake (ADR-0009); dates come from the
 * clock.
 *
 * The card is drawn from a person's first day (App1 Q6): until groups are
 * made it offers Join and says what the league starts at and, from three,
 * how many are in so far, with no number before the server has counted
 * anyone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const H = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>,
  restricted: false,
  call: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_f: unknown, name: string) => (data: unknown) =>
    H.call(name, data),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile: H.profile, refreshProfile: H.refresh }),
  useUid: () => "me",
}));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: H.restricted }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import { Timestamp } from "firebase/firestore";
import { __resetRememberedHeightsForTests } from "@/hooks/useRememberedHeight";
import LeagueCard from "../LeagueCard";
import LeagueCardSkeleton from "../LeagueCardSkeleton";
import { JOIN_ACTION, LEAGUE_CARD_HEIGHT } from "../leagueCardBoxes";
import {
  deferReads,
  failNextFirestore,
  flushSnapshots,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { localWeekKey } from "@/lib/dateHelpers";
import { endsLine } from "../league";

const WEEK = localWeekKey(new Date());
const at = (minutes: number) =>
  Timestamp.fromMillis(Date.now() - minutes * 60_000);

function renderCard() {
  return render(
    <MemoryRouter>
      <LeagueCard uid="me" />
    </MemoryRouter>
  );
}

/** The not-joined card, once the league's figure has been read: its words
 *  and Join are on screen before that, so a test of what the figure adds
 *  or leaves out waits for the read itself. */
async function joinCardRead() {
  const card = await screen.findByRole("region", { name: "Weekly leagues" });
  await waitFor(() => expect(card).not.toHaveAttribute("aria-busy"));
  return card;
}

beforeEach(() => {
  resetFirestore();
  H.profile = { uid: "me" };
  H.restricted = false;
  H.call.mockReset().mockResolvedValue({ data: { join: true, joined: 4 } });
  H.refresh.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  __resetRememberedHeightsForTests();
  localStorage.clear();
});

describe("not joined", () => {
  it("says what a league is, what joining shows and to whom, what it starts at and how many are in so far, and offers Join", async () => {
    seedFirestore({
      "leagueStatus/current": { joined: 4, needed: 10, open: false },
    });
    renderCard();
    await joinCardRead();
    expect(
      screen.getByRole("heading", { name: "Weekly leagues" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Your first name, photo and weekly points show to the people in your group/
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The league starts once 10 people have joined. 4 so far."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("progressbar", { name: "People who have joined" })
    ).toHaveAttribute("aria-valuenow", "4");
    expect(
      screen.getByRole("button", { name: "Join the league" })
    ).toBeInTheDocument();
  });

  it("on a new Tropos, before the server has counted anyone, says what it starts at with no number, and offers Join (App1 Q6)", async () => {
    renderCard();
    expect(
      await screen.findByText("The league starts once 10 people have joined.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/so far/)).toBeNull();
    expect(
      screen.queryByRole("progressbar", { name: "People who have joined" })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Join the league" })
    ).toBeInTheDocument();
  });

  it("names no count and draws no bar under three", async () => {
    seedFirestore({
      "leagueStatus/current": { joined: 2, needed: 10, open: false },
    });
    renderCard();
    expect(
      await screen.findByText("The league starts once 10 people have joined.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("progressbar", { name: "People who have joined" })
    ).toBeNull();
  });

  it("once groups are made, offers Join with nothing about filling up", async () => {
    seedFirestore({
      "leagueStatus/current": {
        joined: 40,
        needed: 10,
        open: true,
        weekKey: WEEK,
      },
    });
    renderCard();
    await joinCardRead();
    expect(
      screen.getByRole("button", { name: "Join the league" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/The league starts/)).toBeNull();
    expect(
      screen.queryByRole("progressbar", { name: "People who have joined" })
    ).toBeNull();
  });

  it("Join calls the server, then reads the profile and the league again", async () => {
    seedFirestore({
      "leagueStatus/current": { joined: 3, needed: 10, open: false },
    });
    renderCard();
    fireEvent.click(
      await screen.findByRole("button", { name: "Join the league" })
    );
    await waitFor(() =>
      expect(H.call).toHaveBeenCalledWith("setLeagueSharing", { join: true })
    );
    await waitFor(() => expect(H.refresh).toHaveBeenCalledTimes(1));
  });

  it("a restricted account is told why, with no Join", async () => {
    H.restricted = true;
    renderCard();
    expect(
      await screen.findByText("Your account is restricted")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Join the league" })
    ).toBeNull();
  });
});

describe("joined", () => {
  beforeEach(() => {
    H.profile = { uid: "me", leagueOptIn: true };
  });

  it("locked: says how many have joined, from the server's figure", async () => {
    seedFirestore({
      "leagueStatus/current": { joined: 3, needed: 10, open: false },
      "leagueMembers/me": { tier: "bronze", groupId: null, weekKey: null },
    });
    renderCard();
    expect(
      await screen.findByText(
        "The league starts once 10 people have joined. 3 so far."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("progressbar", { name: "People who have joined" })
    ).toHaveAttribute("aria-valuenow", "3");
    expect(
      screen.queryByRole("button", { name: "Join the league" })
    ).toBeNull();
    // A league that has not opened is the Weekly league, not one they are in.
    expect(
      screen.getByRole("heading", { name: "Weekly league" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/You.re in the league/)).toBeNull();
  });

  it("locked: names no count and draws no bar under three", async () => {
    seedFirestore({
      "leagueStatus/current": { joined: 1, needed: 10, open: false },
      "leagueMembers/me": { tier: "bronze", groupId: null, weekKey: null },
    });
    renderCard();
    expect(
      await screen.findByText("The league starts once 10 people have joined.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("progressbar", { name: "People who have joined" })
    ).toBeNull();
    expect(screen.queryByText(/so far/)).toBeNull();
  });

  it("waiting: the league is open and their group starts on Monday", async () => {
    seedFirestore({
      "leagueStatus/current": {
        joined: 40,
        needed: 10,
        open: true,
        weekKey: WEEK,
      },
      "leagueMembers/me": { tier: "silver", groupId: null, weekKey: null },
    });
    renderCard();
    expect(
      await screen.findByRole("heading", { name: "Silver league" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("You’re in. Your group starts on Monday.")
    ).toBeInTheDocument();
  });

  it("in a group: tier, place, points, sessions against the plan and the week's end", async () => {
    const seed: Record<string, Record<string, unknown>> = {
      "leagueStatus/current": {
        joined: 40,
        needed: 10,
        open: true,
        weekKey: WEEK,
      },
      "leagueMembers/me": { tier: "gold", groupId: "g1", weekKey: WEEK },
      "leagueGroups/g1/standings/me": {
        uid: "me",
        name: "Me",
        tier: "gold",
        points: 75,
        done: 3,
        planned: 4,
        reachedAt: at(30),
      },
    };
    // Seventeen others: three ahead of me, fourteen behind.
    for (let i = 0; i < 17; i++) {
      seed[`leagueGroups/g1/standings/p${i}`] = {
        uid: `p${i}`,
        name: `P${i}`,
        tier: "gold",
        points: i < 3 ? 100 : 25,
        done: i < 3 ? 4 : 1,
        planned: 4,
        reachedAt: at(60),
      };
    }
    seedFirestore(seed);
    renderCard();
    const card = await screen.findByTestId("league-card");
    expect(card).toHaveAttribute("href", "/league");
    expect(card).toHaveAccessibleName(
      "Gold league: 4th of 18, 75 points, 3 of 4 sessions. " +
        `${endsLine(WEEK)}. See the league`
    );
    expect(card.textContent).toContain("Gold league");
    expect(card.textContent).toContain("4th of 18");
    expect(card.textContent).toContain("3 of 4 sessions");
    expect(card.textContent).toMatch(/Ends (Sunday|tonight)/);
  });
});

/* While the league is being read the card holds its own place. One block
   cannot stand for everyone: the card of someone not joined is about
   90 px taller than a group's, and Circles and Discover move down the
   page when a card lands on a block the wrong height. jsdom lays nothing
   out, so what is pinned is that each placeholder is drawn in the boxes,
   and for someone not joined the words, of the card it stands for. */
describe("while the league is being read", () => {
  afterEach(async () => {
    resumeReads();
    releaseAllReads();
    await flushSnapshots();
  });

  /** What sets a not-joined card's height: its stack, the row its words
   *  share with the badges, and each line of words in its own type. */
  const shape = (root: HTMLElement) => {
    const stack = root.firstElementChild as HTMLElement;
    const row = stack.firstElementChild as HTMLElement;
    return {
      card: root.className,
      stack: stack.className,
      row: row.className,
      badges: (row.children[0] as HTMLElement).className,
      words: (row.children[1] as HTMLElement).className,
      lines: [...root.querySelectorAll("h3, p")].map(
        (el) => `${el.className} | ${el.textContent}`
      ),
    };
  };

  it("someone not joined is shown the words and Join at once, and nothing about what it is waiting for", async () => {
    seedFirestore({
      "leagueStatus/current": { joined: 4, needed: 10, open: false },
    });
    deferReads();
    renderCard();
    const card = screen.getByRole("region", { name: "Weekly leagues" });
    expect(card).toHaveAttribute("aria-busy", "true");
    expect(
      screen.getByRole("heading", { name: "Weekly leagues" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Join the league" })
    ).toBeInTheDocument();
    // Not yet known whether the league is waiting for people, so the card
    // does not say it is.
    expect(screen.queryByText(/The league starts/)).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByTestId("league-card-loading")).toBeNull();

    resumeReads();
    releaseAllReads();
    expect(
      await screen.findByText(
        "The league starts once 10 people have joined. 4 so far."
      )
    ).toBeInTheDocument();
    expect(card).not.toHaveAttribute("aria-busy");
  });

  it("the placeholder for someone not joined says the card's own words, in its own boxes", async () => {
    seedFirestore({
      "leagueStatus/current": {
        joined: 40,
        needed: 10,
        open: true,
        weekKey: WEEK,
      },
    });
    const held = render(<LeagueCardSkeleton optedIn={false} uid="me" />);
    const placeholder = screen.getByTestId("league-card-loading");
    const heldWords = placeholder.textContent;
    const heldShape = shape(placeholder);
    // A block for Join, the button's height.
    expect(
      (placeholder.firstElementChild?.lastElementChild as HTMLElement).className
    ).toContain("min-h-[44px]");
    expect(
      screen.getByRole("heading", { name: "Weekly leagues" })
    ).toBeInTheDocument();
    held.unmount();

    renderCard();
    const card = await joinCardRead();
    // Join is the one thing the card says that its placeholder does not.
    expect(card.textContent).toBe(`${heldWords}Join the league`);
    expect(shape(card)).toEqual(heldShape);
    expect(heldShape.lines).toHaveLength(3);
  });

  it("someone who has joined is held the shape of their group's card", async () => {
    H.profile = { uid: "me", leagueOptIn: true };
    seedFirestore({
      "leagueStatus/current": {
        joined: 40,
        needed: 10,
        open: true,
        weekKey: WEEK,
      },
      "leagueMembers/me": { tier: "gold", groupId: "g1", weekKey: WEEK },
      "leagueGroups/g1/standings/me": {
        uid: "me",
        name: "Me",
        tier: "gold",
        points: 75,
        done: 3,
        planned: 4,
        reachedAt: at(30),
      },
    });
    deferReads();
    renderCard();
    const placeholder = screen.getByTestId("league-card-loading");
    expect(placeholder.textContent?.trim()).toBe("");
    expect(screen.queryByRole("button")).toBeNull();
    const body = placeholder.firstElementChild as HTMLElement;
    const [head, bar, foot] = [...body.children] as HTMLElement[];
    const held = {
      body: body.className,
      head: head.className,
      words: (head.children[1] as HTMLElement).className,
      points: (head.children[2] as HTMLElement).className,
      foot: foot.className,
    };
    expect(body.children).toHaveLength(3);
    expect(head.children).toHaveLength(3);
    expect(bar.className).toContain("h-2");
    // The badge's box: 48 px wide and 9:8 tall, as `TierBadge` draws it.
    expect((head.children[0] as HTMLElement).style.width).toBe("48px");
    expect((head.children[0] as HTMLElement).style.height).toBe("54px");

    resumeReads();
    releaseAllReads();
    const card = await screen.findByTestId("league-card");
    const cardBody = card.firstElementChild as HTMLElement;
    const [cardHead, cardBar, cardFoot] = [
      ...cardBody.children,
    ] as HTMLElement[];
    expect({
      body: cardBody.className,
      head: cardHead.className,
      words: (cardHead.children[1] as HTMLElement).className,
      points: (cardHead.children[2] as HTMLElement).className,
      foot: cardFoot.className,
    }).toEqual(held);
    expect(cardBody.children).toHaveLength(3);
    expect(cardHead.children).toHaveLength(3);
    expect(cardBar.className).toContain("h-2");
    const badge = cardHead.children[0];
    expect(badge.getAttribute("width")).toBe("48");
    expect(badge.getAttribute("height")).toBe("54");
  });
});

/* The two guesses above are not every card: the line about what the
   league is waiting for, its bar, and the card of someone waiting for
   Monday are other heights. The card remembers its own for the account,
   and its placeholder is that tall the next time. jsdom lays nothing out,
   so a remembered height is put where the phone keeps it, and a drawn
   card is given its height by hand. */
describe("the height the card last had", () => {
  const KEPT = `tropos.height.${LEAGUE_CARD_HEIGHT}:me`;
  const rememberCardAt = (height: number) =>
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
  /** Every element drawn from here on is `height` px tall. */
  const layOutAt = (height: number) =>
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get: () => height,
    });
  const GROUP = {
    "leagueStatus/current": {
      joined: 40,
      needed: 10,
      open: true,
      weekKey: WEEK,
    },
    "leagueMembers/me": { tier: "gold", groupId: "g1", weekKey: WEEK },
    "leagueGroups/g1/standings/me": {
      uid: "me",
      name: "Me",
      tier: "gold",
      points: 75,
      done: 3,
      planned: 4,
      reachedAt: at(30),
    },
  };

  afterEach(async () => {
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

  it("holds the card of someone not joined while the league is read, with Join at its foot", async () => {
    rememberCardAt(286);
    seedFirestore({
      "leagueStatus/current": { joined: 4, needed: 10, open: false },
    });
    deferReads();
    renderCard();
    const card = screen.getByRole("region", { name: "Weekly leagues" });
    expect(card.style.minHeight).toBe("286px");
    // Join is the stack's last piece and sits at its foot, so the room
    // the height keeps is above the button.
    const join = screen.getByRole("button", { name: "Join the league" });
    expect(join).toHaveClass(JOIN_ACTION);
    expect(card.firstElementChild?.lastElementChild).toBe(join);

    resumeReads();
    releaseAllReads();
    expect(
      await screen.findByText(
        "The league starts once 10 people have joined. 4 so far."
      )
    ).toBeInTheDocument();
    // Read: the card is its own height again.
    expect(card.style.minHeight).toBe("");
    expect(join.previousElementSibling).toHaveTextContent("The league starts");
  });

  it("holds nothing the first time", () => {
    deferReads();
    renderCard();
    expect(
      screen.getByRole("region", { name: "Weekly leagues" }).style.minHeight
    ).toBe("");
  });

  it("makes the placeholder for someone who has joined exactly that tall", () => {
    H.profile = { uid: "me", leagueOptIn: true };
    rememberCardAt(96);
    seedFirestore(GROUP);
    deferReads();
    renderCard();
    expect(screen.getByTestId("league-card-loading").style.height).toBe("96px");
  });

  it("leaves that placeholder its own height the first time", () => {
    H.profile = { uid: "me", leagueOptIn: true };
    seedFirestore(GROUP);
    deferReads();
    renderCard();
    expect(screen.getByTestId("league-card-loading").style.height).toBe("");
  });

  it("makes the page's placeholder for someone not joined at least that tall", () => {
    rememberCardAt(286);
    render(<LeagueCardSkeleton optedIn={false} uid="me" />);
    const placeholder = screen.getByTestId("league-card-loading");
    expect(placeholder.style.minHeight).toBe("286px");
    expect(
      placeholder.firstElementChild?.lastElementChild as HTMLElement
    ).toHaveClass(JOIN_ACTION);
  });

  it("remembers a group's card as it is drawn", async () => {
    H.profile = { uid: "me", leagueOptIn: true };
    seedFirestore(GROUP);
    layOutAt(138);
    renderCard();
    await screen.findByTestId("league-card");
    expect(keptHeight()).toBe(138);
  });

  it("remembers the card of someone not joined only once the league is read", async () => {
    seedFirestore({
      "leagueStatus/current": { joined: 4, needed: 10, open: false },
    });
    layOutAt(286);
    deferReads();
    renderCard();
    // Short of its waiting line: not a height to hold the next time.
    expect(keptHeight()).toBeNull();

    resumeReads();
    releaseAllReads();
    await joinCardRead();
    await waitFor(() => expect(keptHeight()).toBe(286));
  });

  it("does not remember the line that says the league could not be read", async () => {
    H.profile = { uid: "me", leagueOptIn: true };
    layOutAt(72);
    failNextFirestore("getDoc", { path: "leagueMembers/me" });
    renderCard();
    await screen.findByText("Couldn’t load your league.");
    expect(keptHeight()).toBeNull();
  });
});

describe("a read that fails", () => {
  it("says so, with Try again", async () => {
    H.profile = { uid: "me", leagueOptIn: true };
    failNextFirestore("getDoc", { path: "leagueMembers/me" });
    renderCard();
    expect(
      await screen.findByText("Couldn’t load your league.")
    ).toBeInTheDocument();
    expect(unfiredFailures()).toEqual([]);
    expect(
      screen.getByRole("button", { name: "Try again" })
    ).toBeInTheDocument();
  });
});
