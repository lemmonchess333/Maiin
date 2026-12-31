/**
 * The weekly challenge card's leaders (Trim1 call 3(a)).
 *
 * Until 12 November 2026 the rows under the card were the friends board:
 * the people you follow who had chosen Show my week. The board went, and
 * the rows are the weekly challenge's own board, as every other challenge
 * shows its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Timestamp } from "firebase/firestore";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "me" }, profile: { displayName: "Mel" } }),
  useUid: () => "me",
}));
const lifts = vi.hoisted(() => ({ count: 1 }));
vi.mock("../myWeekLifts", () => ({
  countMyWeekLifts: async () => lifts.count,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
/* The avatars read block state; the rows' words are what is under test. */
vi.mock("@/components/Avatar", () => ({ default: () => <span /> }));
vi.mock("@/components/social/BlockAwareAvatar", () => ({
  default: () => <span />,
}));

import { __resetRememberedHeightsForTests } from "@/hooks/useRememberedHeight";
import WeeklyChallengeCard from "../WeeklyChallengeCard";
import { WEEKLY_CARD_HEIGHT } from "../WeekTop";
import type { Challenge, ChallengeParticipant } from "../useChallenges";

const joinedAt = Timestamp.fromDate(new Date("2026-09-07T08:00:00Z"));
const weekly = {
  id: "weekly-2026-09-07",
  name: "Weekly Warrior",
  description: "Train twice this week",
  type: "weekly",
  metric: "workout_count",
  tiers: { bronze: 2, silver: 4, gold: 6 },
  startDate: Timestamp.fromDate(new Date("2026-09-07T00:00:00Z")),
  endDate: Timestamp.fromDate(new Date("2026-09-14T00:00:00Z")),
  participantCount: 5,
} as unknown as Challenge;

const entry = (
  uid: string,
  displayName: string,
  currentValue: number,
  rank: number
): ChallengeParticipant => ({
  uid,
  displayName,
  currentValue,
  rank,
  tierAchieved: null,
  joinedAt,
});
/** Ranked as `useChallenges` hands it over. */
const BOARD = [
  entry("a", "Ana", 5, 1),
  entry("b", "Ben", 4, 2),
  entry("me", "Mel", 1, 3),
  entry("d", "Dee", 1, 3),
  entry("e", "Eli", 0, 5),
];
const mine = (currentValue: number): ChallengeParticipant =>
  entry("me", "Mel", currentValue, 3);

function card(props: Partial<Parameters<typeof WeeklyChallengeCard>[0]> = {}) {
  return render(
    <MemoryRouter>
      <WeeklyChallengeCard
        weekly={weekly}
        joined
        progress={mine(1)}
        leaderboard={BOARD}
        hasChallenges
        onJoin={async () => {}}
        onLeave={async () => {}}
        {...props}
      />
    </MemoryRouter>
  );
}
const leaders = () => screen.queryByRole("list", { name: "Leading this week" });
/** The card's height as the phone keeps it for the account, at this
 *  screen (jsdom lays nothing out, so no card has one of its own). */
const rememberCardAt = (height: number) =>
  localStorage.setItem(
    `tropos.height.${WEEKLY_CARD_HEIGHT}:me`,
    JSON.stringify({ height, width: window.innerWidth, text: 16 })
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-11T12:00:00Z"));
  lifts.count = 1;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  __resetRememberedHeightsForTests();
  localStorage.clear();
});

describe("WeeklyChallengeCard — the challenge's own leaders", () => {
  it("lists the challenge's top three, with the person's own row as You", () => {
    card();
    const rows = within(leaders() as HTMLElement).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Ana");
    expect(rows[0]).toHaveTextContent("5 lifts");
    expect(rows[1]).toHaveTextContent("Ben");
    // Their own row says You, and one lift is singular.
    expect(rows[2]).toHaveTextContent("You");
    expect(rows[2]).toHaveTextContent("1 lift");
    expect(rows[2]).not.toHaveTextContent("1 lifts");
    expect(screen.queryByText("Dee")).toBeNull();
  });

  it("says nothing about people you follow", () => {
    card();
    expect(screen.queryByText("People you follow")).toBeNull();
    expect(screen.queryByText(/you follow/i)).toBeNull();
  });

  it("someone who has not joined is shown no leaders", () => {
    card({ joined: false, progress: undefined });
    expect(
      screen.getByRole("button", { name: "Join challenge" })
    ).toBeInTheDocument();
    expect(leaders()).toBeNull();
    expect(screen.queryByText("Ana")).toBeNull();
  });

  it("joined with nothing counted yet, the card is the action alone", () => {
    lifts.count = 0;
    card({ progress: mine(0) });
    expect(leaders()).toBeNull();
    expect(
      screen.getByRole("button", { name: /Start your next lift/ })
    ).toBeInTheDocument();
  });

  it("nobody with nothing counted is listed as a leader", () => {
    card({ leaderboard: [entry("me", "Mel", 1, 1), entry("e", "Eli", 0, 2)] });
    const rows = within(leaders() as HTMLElement).getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(screen.queryByText("Eli")).toBeNull();
  });

  it("a participant stored with no name reads Athlete", () => {
    card({
      leaderboard: [
        { ...entry("x", "", 3, 1), displayName: undefined },
        entry("me", "Mel", 1, 2),
      ],
    });
    expect(
      within(leaders() as HTMLElement).getByText("Athlete")
    ).toBeInTheDocument();
  });

  /* "No active challenges" only on the server's word: a failed read, or
     nothing cached and no server reached, says that instead. */
  it("says the challenges could not be read when the list is unconfirmed", () => {
    card({
      weekly: undefined,
      joined: false,
      hasChallenges: false,
      listUnconfirmed: true,
    });
    expect(
      screen.getByText("Couldn’t load this week’s challenges")
    ).toBeInTheDocument();
    expect(screen.queryByText("No active challenges")).toBeNull();
  });

  it("says they show once back online, when offline", () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      card({
        weekly: undefined,
        joined: false,
        hasChallenges: false,
        listUnconfirmed: true,
      });
      expect(
        screen.getByText("Challenges show when you’re back online")
      ).toBeInTheDocument();
    } finally {
      onLine.mockRestore();
    }
  });

  it("with no challenge live it is one line, with nothing to tap", () => {
    card({ weekly: undefined, joined: false, hasChallenges: false });
    expect(screen.getByText("No active challenges")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/Follow people/)).toBeNull();
  });
});

/* App1 Q6: the card is offered from a person's first day, however few
   have joined, and says who is in it under its name. */
describe("WeeklyChallengeCard — who has joined", () => {
  const band = () =>
    document.querySelector("[data-challenge-medal-band]") as HTMLElement;

  it("says it is filling up under 3, with Join still offered", () => {
    card({
      weekly: { ...weekly, participantCount: 0 } as Challenge,
      joined: false,
      progress: undefined,
      leaderboard: [],
    });
    expect(within(band()).getByText("Filling up")).toBeInTheDocument();
    expect(band().textContent).not.toMatch(/joined/);
    expect(
      screen.getByRole("button", { name: /^Join (weekly )?challenge$/ })
    ).toBeInTheDocument();
  });

  it("says so to someone in it too, with no count of two", () => {
    card({ weekly: { ...weekly, participantCount: 2 } as Challenge });
    expect(within(band()).getByText("Filling up")).toBeInTheDocument();
    expect(band().textContent).not.toMatch(/2 joined/);
  });

  it("counts them from 3", () => {
    card({ weekly: { ...weekly, participantCount: 3 } as Challenge });
    expect(band().textContent).toContain("3 joined");
    expect(within(band()).queryByText("Filling up")).toBeNull();
  });

  /* A count still being read, or one that is not a number, says nothing,
     and the band draws no line for it: its name is the last thing in it,
     with no empty spaced line under it. */
  it.each([
    ["not yet read", undefined],
    ["not a number", "12"],
  ])("draws no line under the name while the count is %s", (_, count) => {
    card({
      weekly: { ...weekly, participantCount: count } as unknown as Challenge,
    });
    const name = within(band()).getByText(weekly.name);
    expect(name.nextElementSibling).toBeNull();
    expect(within(band()).queryByText("Filling up")).toBeNull();
    expect(band().textContent).not.toMatch(/joined/);
  });
});

/* The owner put this card back as it was before the light pass (25 December
   2026): one card holding the medal, a line, the count and the way in. On
   24 December it stood on the page with its goal drawn in segments, and
   lost the card that said it was one thing. */
describe("WeeklyChallengeCard: one card", () => {
  const body = () =>
    document.querySelector("[data-challenge-medal-band]")!
      .nextElementSibling as HTMLElement;

  it("holds the medal, a line under it, the count and the way in", async () => {
    card({ joined: false, progress: undefined });
    const band = document.querySelector("[data-challenge-medal-band]")!;
    expect(band.parentElement).toHaveClass("bg-card", "rounded-2xl");
    expect(band).toHaveClass("border-b");
    expect(body().children).toHaveLength(2);
    const count = await within(body()).findByText(
      `1 of ${weekly.tiers.bronze} lifts this week.`
    );
    expect(body().firstElementChild).toContainElement(count);
  });

  it("shows all medal thresholds without inventing earned progress", () => {
    card({ joined: false, progress: undefined });
    expect(screen.getByText("Bronze · 2")).toBeInTheDocument();
    expect(screen.getByText("Silver · 4")).toBeInTheDocument();
    expect(screen.getByText("Gold · 6")).toBeInTheDocument();
  });

  it("keeps Join challenge filled rather than a secondary button", () => {
    card({ joined: false, progress: undefined });
    expect(screen.getByRole("button", { name: "Join challenge" })).toHaveClass("bg-foreground", "text-background");
  });
});

/* While the challenges are being read the card holds its own place. A
   block half the card's height, or the line "No active challenges" said
   before the read, moves the league and Circles under it as the page
   fills. jsdom lays nothing out, so what is pinned is that the loading
   shape is drawn in the card's own boxes. */
describe("WeeklyChallengeCard — while the challenges are being read", () => {
  const loadingCard = () => screen.getByTestId("weekly-challenge-loading");

  it("says nothing of the week: no empty line, no Join, no count", () => {
    card({
      loading: true,
      weekly: undefined,
      joined: false,
      progress: undefined,
      hasChallenges: false,
    });
    expect(loadingCard()).toBeInTheDocument();
    expect(screen.queryByText("No active challenges")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(loadingCard().textContent?.trim()).toBe("");
  });

  it("keeps saying nothing once the challenges are held but the read is not done", () => {
    card({ loading: true, joined: false, progress: undefined });
    expect(screen.queryByText(weekly.name)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("is drawn in the boxes of the card someone who has not joined meets", () => {
    const boxes = (root: HTMLElement, band: HTMLElement) => ({
      card: root.className,
      band: band.className,
      bandRow: (band.firstElementChild as HTMLElement).className,
      bandWords: (band.firstElementChild?.lastElementChild as HTMLElement)
        .className,
      body: (root.lastElementChild as HTMLElement).className,
      words: (root.lastElementChild?.firstElementChild as HTMLElement)
        .className,
    });

    const loading = card({ loading: true });
    const held = boxes(
      loadingCard(),
      document.querySelector(
        "[data-challenge-medal-band-loading]"
      ) as HTMLElement
    );
    // The line under the band and the button, and nothing else.
    const body = loadingCard().lastElementChild as HTMLElement;
    expect(body.children).toHaveLength(2);
    const line = body.firstElementChild?.firstElementChild?.firstElementChild as HTMLElement;
    const button = body.lastElementChild as HTMLElement;
    expect(button.className).toContain("min-h-[44px]");
    loading.unmount();

    card({ joined: false, progress: undefined });
    const band = document.querySelector(
      "[data-challenge-medal-band]"
    ) as HTMLElement;
    const root = band.parentElement as HTMLElement;
    expect(held).toEqual(boxes(root, band));
    // The count's line is set in the type its placeholder was.
    const sub = (root.lastElementChild as HTMLElement).querySelector(
      "p"
    ) as HTMLElement;
    expect(sub).toHaveTextContent(/this week\.$/);
    for (const cls of line.className.split(" "))
      expect(sub.className.split(" ")).toContain(cls);
    // Three lines beside the medal: the time left, the name, who is in it.
    const words = band.firstElementChild?.lastElementChild as HTMLElement;
    expect(words.children).toHaveLength(3);
    expect(
      document.querySelector("[data-challenge-medal-band-loading]")
    ).toBeNull();
  });

  it("is the height the card last had for the account", () => {
    rememberCardAt(356);
    card({ loading: true });
    expect(loadingCard().style.height).toBe("356px");
  });

  it("is its own height the first time", () => {
    card({ loading: true });
    expect(loadingCard().style.height).toBe("");
  });
});

/* The challenge's board is read after the card is drawn, and the leaders
   come with it: without their room kept, they land and push the league
   and Circles down. */
describe("WeeklyChallengeCard — while its board is being read", () => {
  const root = () =>
    (document.querySelector("[data-challenge-medal-band]") as HTMLElement)
      .parentElement as HTMLElement;

  it("a card that will show leaders keeps the height it last had", () => {
    rememberCardAt(356);
    card({ boardPending: true, leaderboard: undefined });
    expect(leaders()).toBeNull();
    expect(root().style.minHeight).toBe("356px");
  });

  it("lets go once the board is in", () => {
    rememberCardAt(356);
    card();
    expect(leaders()).not.toBeNull();
    expect(root().style.minHeight).toBe("");
  });

  it("keeps no room for leaders it will not show", () => {
    rememberCardAt(356);
    // Not in the challenge.
    const notJoined = card({
      boardPending: true,
      leaderboard: undefined,
      joined: false,
      progress: undefined,
    });
    expect(root().style.minHeight).toBe("");
    notJoined.unmount();
    // In it, with no lift counted yet.
    card({ boardPending: true, leaderboard: undefined, progress: mine(0) });
    expect(root().style.minHeight).toBe("");
  });

  it("keeps nothing the first time: there is no height to keep", () => {
    card({ boardPending: true, leaderboard: undefined });
    expect(root().style.minHeight).toBe("");
  });
});
