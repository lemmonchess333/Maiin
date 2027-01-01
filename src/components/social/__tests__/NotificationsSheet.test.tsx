import { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import NotificationsSheet from "../NotificationsSheet";
import type { NotificationItem } from "@/hooks/useNotifications";
import { haptic } from "@/lib/haptic";
import { restoreRealTimers } from "@/test/fakeTimers";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual =
    await vi.importActual<typeof import("react-router-dom")>(
      "react-router-dom"
    );
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

/* What a row is about, and the faces, are the hook's own suite's. */
const read = vi.hoisted(() => ({
  about: {} as Record<string, object | undefined>,
}));
vi.mock("@/hooks/useInboxDetails", () => ({
  useInboxDetails: () => ({
    about: (n: { id: string }) => (n.id in read.about ? read.about[n.id] : {}),
    photo: () => undefined,
  }),
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ youBlocked: new Set(), blocked: new Set() }),
}));

type Sheet = Parameters<typeof NotificationsSheet>[0];
type Requests = Sheet["followRequests"];

/* The requests still waiting, as the Social page reads them. */
const requests = {
  waiting: [] as Requests["requests"],
  status: "ready" as Requests["status"],
  reload: vi.fn(),
  answer: vi.fn(async (_uid: string, _accept: boolean) => true),
};
const waitingFor = (uid: string, displayName: string) => ({
  uid,
  displayName,
  requestedAt: null,
});

/** The sheet as the Social page holds it: a request goes once it is done. */
function Inbox(
  props: Omit<Sheet, "followRequests" | "onSeeRequests" | "newSince"> &
    Partial<Sheet>
) {
  const [list, setList] = useState(requests.waiting);
  return (
    <MemoryRouter>
      <NotificationsSheet
        newSince={Number.MAX_SAFE_INTEGER}
        onSeeRequests={() => {}}
        followRequests={{
          requests: list,
          status: requests.status,
          reload: requests.reload,
          answer: requests.answer,
          dismiss: (uid) => setList((was) => was.filter((r) => r.uid !== uid)),
          accept: async () => true,
          decline: async () => true,
        }}
        {...props}
      />
    </MemoryRouter>
  );
}

beforeEach(() => {
  read.about = {};
  requests.waiting = [];
  requests.status = "ready";
  requests.reload.mockClear();
  requests.answer.mockReset().mockResolvedValue(true);
});

/** The row that says this: its name and its sentence, whole. */
const row = (says: string) =>
  screen.getByRole("button", {
    name: (heard) => heard.replace(/\s+/g, " ").trim().startsWith(says),
  });

function item(
  overrides: Partial<NotificationItem> & { id: string }
): NotificationItem {
  return {
    type: "kudos",
    fromUserId: "u-actor",
    fromName: "Alex",
    message: "Alex gave you props",
    createdAt: new Date(),
    ...overrides,
  };
}

function renderSheet(items: NotificationItem[], loading = false) {
  const onOpenChange = vi.fn();
  render(
    <Inbox
      open={true}
      onOpenChange={onOpenChange}
      items={items}
      loading={loading}
    />
  );
  return { onOpenChange };
}

describe("NotificationsSheet", () => {
  beforeEach(() => {
    navigateMock.mockClear();
  });

  it("renders each notification's message", () => {
    renderSheet([
      item({ id: "a", message: "Alex gave you props" }),
      item({
        id: "b",
        type: "comment",
        message: "Sam commented on your activity",
      }),
    ]);
    expect(row("Alex gave you props")).toBeInTheDocument();
    expect(row("Sam commented on your activity")).toBeInTheDocument();
  });

  it("falls back to type-derived copy when message is missing", () => {
    renderSheet([
      item({ id: "f", type: "follow", message: undefined, fromName: "Robin" }),
    ]);
    expect(row("Robin started following you")).toBeInTheDocument();
  });

  it("a follow request opens the asker's profile, where it is answered", () => {
    renderSheet([
      item({
        id: "r",
        type: "follow_request",
        fromUserId: "u-robin",
        message: undefined,
        fromName: "Robin",
      }),
    ]);
    fireEvent.click(row("Robin asked to follow you"));
    expect(navigateMock).toHaveBeenCalledWith("/user/u-robin");
  });

  it("CIRCLE-ACTIVITY-NOTIFICATIONS: renders named copy for the four Circle event types", () => {
    renderSheet([
      item({
        id: "m",
        type: "circle_cheer",
        message: undefined,
        fromName: "Mia",
      }),
      item({
        id: "n",
        type: "circle_needs_support",
        message: undefined,
        fromName: "Nas",
      }),
      item({
        id: "j",
        type: "circle_joined",
        message: undefined,
        fromName: "Jo",
      }),
      item({
        id: "r",
        type: "circle_routine_shared",
        message: undefined,
        fromName: "Ravi",
      }),
    ]);
    expect(row("Mia cheered you on")).toBeInTheDocument();
    expect(row("Nas wants a push this week")).toBeInTheDocument();
    expect(row("Jo joined your circle")).toBeInTheDocument();
    expect(row("Ravi shared a routine")).toBeInTheDocument();
  });

  it("someone who joined opens their profile; a cheer and an ask open the Circles", () => {
    const from = { message: undefined, fromName: "Mia", fromUserId: "u-mia" };
    const { onOpenChange } = renderSheet([
      item({ id: "j", type: "circle_joined", ...from }),
      item({ id: "c", type: "circle_cheer", ...from }),
      item({ id: "n", type: "circle_needs_support", ...from }),
    ]);
    fireEvent.click(row("Mia joined your circle"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/user/u-mia");
    for (const name of ["Mia cheered you on", "Mia wants a push this week"]) {
      navigateMock.mockClear();
      fireEvent.click(row(name));
      expect(navigateMock).toHaveBeenCalledWith("/social?tab=together");
    }
  });

  it("a league result says how the week went and opens the league, naming nobody", () => {
    const { onOpenChange } = renderSheet([
      item({
        id: "league-week",
        type: "league_result",
        fromUserId: "",
        fromName: undefined,
        message: "You moved up to Silver",
      }),
    ]);
    fireEvent.click(row("You moved up to Silver"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/league");
  });

  it("a Circle handed on says it is yours now and opens Together, naming nobody", () => {
    const { onOpenChange } = renderSheet([
      item({
        id: "circle_handed_on_c1",
        type: "circle_handed_on",
        fromUserId: "",
        fromName: undefined,
        message: undefined,
      }),
    ]);
    fireEvent.click(row("Your circle’s owner left, so you look after it now"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/social?tab=together");
  });

  it("a session kept private past the day's most opens itself, naming nobody", () => {
    const { onOpenChange } = renderSheet([
      item({
        id: "post_kept_private",
        type: "post_kept_private",
        fromUserId: "",
        fromName: undefined,
        activityId: "act-31",
        message:
          "You’ve shared 30 sessions in 24 hours, the most allowed. The rest stay private to you",
      }),
    ]);
    fireEvent.click(row("You’ve shared 30 sessions in 24 hours"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/activity/act-31");
  });

  it("what a moderator decided is said in full, names nobody and opens Support & legal", () => {
    const message =
      "We took down your comment “the words”. It broke our rules on harassment. Think we got this wrong? Email support@troposfit.com within 30 days and we’ll look again.";
    const { onOpenChange } = renderSheet([
      item({
        id: "moderation-1",
        type: "moderation_decision",
        fromUserId: "",
        fromName: undefined,
        message,
      }),
    ]);
    fireEvent.click(row(message));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/settings/support-legal");
  });

  it("the answer to a report names nobody and opens nothing", () => {
    const message =
      "Thanks for reporting a comment. We looked at it and took it down.";
    const { onOpenChange } = renderSheet([
      item({
        id: "report-1",
        type: "report_outcome",
        fromUserId: "",
        fromName: undefined,
        message,
      }),
    ]);
    fireEvent.click(row(message));
    expect(row(message)).toBeDisabled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("an accepted follow request names who said yes and opens their profile", () => {
    renderSheet([
      item({
        id: "y",
        type: "follow_accepted",
        fromUserId: "u-robin",
        message: undefined,
        fromName: "Robin",
      }),
    ]);
    fireEvent.click(row("Robin accepted your follow request"));
    expect(navigateMock).toHaveBeenCalledWith("/user/u-robin");
  });

  it("props open the post, carrying the actor for a post that is gone", () => {
    const { onOpenChange } = renderSheet([
      item({ id: "k", activityId: "act-1", message: "Alex gave you props" }),
    ]);
    fireEvent.click(row("Alex gave you props"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/activity/act-1", {
      state: { fallbackUserId: "u-actor" },
    });
  });

  it("a comment opens the post with its comments open", () => {
    renderSheet([
      item({
        id: "c",
        type: "comment",
        activityId: "act-2",
        fromUserId: "u-sam",
        message: "Sam commented on your activity",
      }),
    ]);
    fireEvent.click(row("Sam commented on your activity"));
    expect(navigateMock).toHaveBeenCalledWith("/activity/act-2?comments=1", {
      state: { fallbackUserId: "u-sam" },
    });
  });

  it("props without a post id still open the actor's profile", () => {
    const { onOpenChange } = renderSheet([
      item({ id: "a", fromUserId: "u-actor", message: "Alex gave you props" }),
    ]);
    fireEvent.click(row("Alex gave you props"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/user/u-actor");
  });

  it("shows the empty state when there are no notifications", () => {
    renderSheet([]);
    expect(screen.getByText("Nothing new yet")).toBeInTheDocument();
    // In the app's own words (props, not kudos), and only what notifies
    // by default: new followers are off until the person turns them on.
    expect(
      screen.getByText(
        "Props and comments on your sessions, and news from your circles and spaces, show up here."
      )
    ).toBeInTheDocument();
  });

  it("shows a loading state instead of the empty state while loading", () => {
    renderSheet([], true);
    expect(screen.queryByText("Nothing new yet")).not.toBeInTheDocument();
    expect(
      screen.getByRole("status", { name: "Loading notifications" })
    ).toBeInTheDocument();
  });
});

describe("NotificationsSheet — NOTIFICATION-TRUST-01 error state", () => {
  it("renders a truthful unavailable state + Try again, not the empty state", () => {
    const onRetry = vi.fn();
    render(
      <Inbox
        open
        onOpenChange={vi.fn()}
        items={[]}
        loading={false}
        error
        onRetry={onRetry}
      />
    );
    expect(screen.getByText("Couldn’t load these")).toBeInTheDocument();
    expect(screen.queryByText("Nothing new yet")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("NotificationsSheet — space-post engagement rows (SOC-P2g)", () => {
  beforeEach(() => navigateMock.mockClear());

  it("props on a space post open the post, and the Space if it is gone", () => {
    const { onOpenChange } = renderSheet([
      item({
        id: "sl1",
        type: "space_post_like",
        spaceId: "runners",
        postId: "p-1",
        message: "Alex gave your space post props",
      }),
    ]);
    fireEvent.click(row("Alex gave your space post props"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/space/runners/post/p-1", {
      state: { fallbackToSpace: true },
    });
  });

  it("props wear the same hand on a session and on a Space post", () => {
    renderSheet([
      item({ id: "k1", type: "kudos", message: "Alex gave you props" }),
      item({
        id: "sl2",
        type: "space_post_like",
        message: "Alex gave your space post props",
      }),
    ]);
    expect(document.querySelectorAll('[data-icon="PropsIcon"]')).toHaveLength(
      2
    );
  });

  it("a comment on a space post opens the post with its comments open", () => {
    renderSheet([
      item({
        id: "sc1",
        type: "space_post_comment",
        spaceId: "lifters",
        postId: "p-2",
        message: "Sam commented on your space post",
      }),
    ]);
    fireEvent.click(row("Sam commented on your space post"));
    expect(navigateMock).toHaveBeenCalledWith(
      "/space/lifters/post/p-2?comments=1",
      { state: { fallbackToSpace: true } }
    );
  });

  it("a post id is spelled safely into the path", () => {
    renderSheet([
      item({
        id: "sl3",
        type: "space_post_like",
        spaceId: "runners",
        postId: "a/b?c",
        message: "Props on a strange id",
      }),
    ]);
    fireEvent.click(row("Props on a strange id"));
    expect(navigateMock).toHaveBeenCalledWith("/space/runners/post/a%2Fb%3Fc", {
      state: { fallbackToSpace: true },
    });
  });

  it("a space row stored without its post opens the SPACE", () => {
    renderSheet([
      item({
        id: "sc2",
        type: "space_post_comment",
        spaceId: "lifters",
        message: "Sam commented on your space post",
      }),
    ]);
    fireEvent.click(row("Sam commented on your space post"));
    expect(navigateMock).toHaveBeenCalledWith("/space/lifters");
  });

  it("falls back to the actor when a space row is missing spaceId", () => {
    renderSheet([
      item({
        id: "sl2",
        type: "space_post_like",
        postId: "p-1",
        message: "Props!",
      }),
    ]);
    fireEvent.click(row("Props!"));
    expect(navigateMock).toHaveBeenCalledWith("/user/u-actor");
  });
});

describe("NotificationsSheet — people waiting for an answer", () => {
  const ask = (more: Partial<NotificationItem> = {}) =>
    item({
      id: "r",
      type: "follow_request",
      fromUserId: "u-robin",
      message: undefined,
      fromName: "Robin",
      ...more,
    });
  const accept = (name = "Robin") =>
    screen.queryByRole("button", { name: `Accept ${name}` });
  const press = async (label: string) => {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: label }));
    });
  };
  const pass = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    navigateMock.mockClear();
    vi.mocked(haptic).mockClear();
    requests.waiting = [waitingFor("u-robin", "Robin")];
  });
  afterEach(async () => {
    await restoreRealTimers();
  });

  it("puts them first, as people and not as news", () => {
    renderSheet([ask(), item({ id: "k" })]);
    const card = screen.getByRole("region", { name: "Waiting for you" });
    expect(within(card).getByText("Robin")).toBeInTheDocument();
    expect(within(card).getByText("1 request")).toBeInTheDocument();
    expect(accept()).toBeInTheDocument();
    // Said once: not in the list under them too.
    expect(screen.queryByText(/asked to follow you/)).toBeNull();
    const today = screen.getByRole("region", { name: "Today" });
    expect(
      card.compareDocumentPosition(today) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("shows a request with no news of it left: an old one is not lost", () => {
    renderSheet([]);
    expect(accept()).toBeInTheDocument();
    expect(screen.queryByText("Nothing new yet")).toBeNull();
  });

  it("says a request came from the person's invite", () => {
    // Joining from the invite of someone who approves followers asks to
    // follow them (Soc15 call 4, STATUS 2026-11-05).
    renderSheet([ask({ fromInvite: true })]);
    expect(
      screen.getByText("Joined from your invite and wants to follow you")
    ).toBeInTheDocument();
  });

  it("opens the asker's profile from their name", () => {
    renderSheet([ask()]);
    fireEvent.click(screen.getByText("Wants to follow you"));
    expect(navigateMock).toHaveBeenCalledWith("/user/u-robin");
  });

  it("Accept ticks only once it is saved, with one haptic, then the card goes", async () => {
    let saved!: (ok: boolean) => void;
    requests.answer.mockReturnValue(new Promise((done) => (saved = done)));
    renderSheet([ask()]);
    await press("Accept Robin");
    expect(requests.answer).toHaveBeenCalledExactlyOnceWith("u-robin", true);
    expect(screen.queryByText("Follows you now")).toBeNull();
    // A second tap while it is sent sends nothing.
    await press("Accept Robin");
    expect(requests.answer).toHaveBeenCalledOnce();
    expect(haptic).not.toHaveBeenCalled();

    await act(async () => saved(true));
    expect(screen.getByText("Follows you now")).toBeInTheDocument();
    expect(screen.getByTestId("request-saved")).toBeInTheDocument();
    expect(screen.queryByText("1 request")).toBeNull();
    expect(haptic).toHaveBeenCalledExactlyOnceWith("success");

    expect(screen.getByRole("status")).toHaveTextContent(
      "Robin follows you now"
    );

    await pass(1100);
    expect(screen.getByText("Follows you now")).toBeInTheDocument();
    // Its time is up, and then it closes.
    await pass(200);
    await pass(1000);
    expect(screen.queryByText("Follows you now")).toBeNull();
    expect(
      screen.queryByRole("region", { name: "Waiting for you" })
    ).toBeNull();
    // Nor does the news that they asked turn up as it goes.
    expect(screen.queryByText(/asked to follow you/)).toBeNull();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("Decline closes the card once it is saved", async () => {
    renderSheet([ask()]);
    await press("Decline Robin");
    expect(requests.answer).toHaveBeenCalledExactlyOnceWith("u-robin", false);
    await pass(1000);
    expect(accept()).toBeNull();
    expect(screen.queryByText("Follows you now")).toBeNull();
  });

  it("an answer that was not saved says so on the card, and can be tried again", async () => {
    requests.answer.mockResolvedValueOnce(false);
    renderSheet([ask()]);
    await press("Accept Robin");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That didn’t save. Try again."
    );
    expect(screen.queryByText("Follows you now")).toBeNull();
    expect(haptic).toHaveBeenCalledExactlyOnceWith("error");
    await press("Accept Robin");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Follows you now")).toBeInTheDocument();
  });

  it("shows two, then the way to the rest", async () => {
    requests.waiting = ["Ana", "Ben", "Cai", "Dee"].map((name) =>
      waitingFor(name.toLowerCase(), name)
    );
    const onSeeRequests = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <Inbox
        open
        onOpenChange={onOpenChange}
        items={[]}
        loading={false}
        onSeeRequests={onSeeRequests}
      />
    );
    expect(accept("Ana")).toBeInTheDocument();
    expect(accept("Ben")).toBeInTheDocument();
    expect(accept("Cai")).toBeNull();
    expect(screen.getByText("4 requests")).toBeInTheDocument();
    // One answered: the next takes its place.
    await press("Decline Ana");
    await pass(1000);
    expect(accept("Cai")).toBeInTheDocument();
    expect(accept("Dee")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "See all 3 requests" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSeeRequests).toHaveBeenCalledOnce();
  });

  it("a request answered elsewhere is news, with nothing to answer", () => {
    requests.waiting = [];
    renderSheet([ask()]);
    fireEvent.click(row("Robin asked to follow you"));
    expect(accept()).toBeNull();
    expect(navigateMock).toHaveBeenCalledWith("/user/u-robin");
  });

  it("requests that could not be read say so, and the news stands", () => {
    requests.waiting = [];
    requests.status = "failed";
    renderSheet([ask()]);
    expect(
      screen.getByText("Couldn’t load your follow requests.")
    ).toBeInTheDocument();
    // Its row still opens their profile, where it can be answered.
    expect(row("Robin asked to follow you")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(requests.reload).toHaveBeenCalledOnce();
  });

  it("waits for the requests it has heard of, but not for long", async () => {
    requests.waiting = [];
    requests.status = "loading";
    renderSheet([ask()]);
    expect(
      screen.getByRole("status", { name: "Loading notifications" })
    ).toBeInTheDocument();
    await pass(1600);
    expect(row("Robin asked to follow you")).toBeInTheDocument();
  });
});

describe("NotificationsSheet — what a row says", () => {
  beforeEach(() => navigateMock.mockClear());

  it("names the run or the workout, and gives a comment in its own words", () => {
    read.about = {
      k: { sport: "run", title: "Evening run" },
      c: { sport: "lift", title: "Push A", comment: "Strong set!" },
    };
    renderSheet([
      item({ id: "k", activityId: "p1" }),
      item({
        id: "c",
        type: "comment",
        activityId: "p2",
        message: "Alex commented on your activity",
      }),
    ]);
    expect(row("Alex gave you props")).toHaveTextContent(
      "Evening run · just now"
    );
    expect(row("Alex commented on your workout")).toHaveTextContent(
      "“Strong set!” · just now"
    );
    // The mark on the face is in the session's colour.
    expect(
      [...document.querySelectorAll("[data-sport]")].map((el) =>
        el.getAttribute("data-sport")
      )
    ).toEqual(["run", "lift"]);
  });

  it("a post that has gone leaves what the server said", () => {
    renderSheet([
      item({
        id: "c",
        type: "comment",
        activityId: "p2",
        message: "Alex commented on your activity",
      }),
    ]);
    expect(row("Alex commented on your activity")).toHaveTextContent(
      /activity\s*just now/
    );
  });

  it("holds a place for what is still being read, and is whole to a reader", () => {
    read.about = { c: undefined };
    renderSheet([
      item({
        id: "c",
        type: "comment",
        activityId: "p2",
        message: "Alex commented on your activity",
      }),
    ]);
    expect(row("Alex commented on your activity")).toBeInTheDocument();
  });

  it("has a face for a person and only an icon for news from nobody", () => {
    renderSheet([
      item({ id: "k" }),
      // A sender's name that slipped through is still never shown.
      item({
        id: "f",
        type: "challenge_milestone",
        fromUserId: "u-sam",
        fromName: "Sam",
        message: undefined,
      }),
    ]);
    expect(screen.getByText("A")).toBeInTheDocument();
    expect(
      screen.getByText("You hit a challenge milestone")
    ).toBeInTheDocument();
    expect(screen.queryByText("S")).toBeNull();
    expect(screen.queryByText(/Sam/)).toBeNull();
  });

  it("parts today from earlier, and marks what came since the last look", () => {
    const now = Date.now();
    render(
      <Inbox
        open
        onOpenChange={() => {}}
        items={[
          item({ id: "a", message: "Alex gave you props" }),
          item({
            id: "b",
            type: "follow",
            message: "Alex started following you",
            createdAt: new Date(now - 3 * 86_400_000),
          }),
        ]}
        loading={false}
        newSince={now - 60_000}
      />
    );
    const today = screen.getByRole("region", { name: "Today" });
    const earlier = screen.getByRole("region", { name: "Earlier" });
    expect(within(today).getByText("New")).toBeInTheDocument();
    expect(within(earlier).queryByText("New")).toBeNull();
    expect(within(earlier).getAllByRole("listitem")).toHaveLength(1);
  });

  it("the gear opens the notification settings", () => {
    const { onOpenChange } = renderSheet([]);
    fireEvent.click(
      screen.getByRole("button", { name: "Notification settings" })
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/settings/notifications");
  });
});
