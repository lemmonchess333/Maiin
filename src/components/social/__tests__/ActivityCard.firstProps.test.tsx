/**
 * A session nobody has given props to yet says so once, on someone else's
 * card, as the running apps' "Be the first to like this" does: a new post
 * with an empty action row read as ignored. Not on the reader's own card,
 * and gone once there are props.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { FeedItem } from "../../../hooks/useSocialFeed";

const giveHighFiveMock = vi.fn().mockResolvedValue(true);
vi.mock("../../../lib/auth", () => ({
  useAuth: () => ({ user: { uid: "viewer" }, profile: null }),
}));
vi.mock("../../../lib/socialApi", () => ({
  giveHighFive: (...args: unknown[]) => giveHighFiveMock(...args),
  getKudosList: vi.fn(async () => []),
  blockUser: vi.fn(),
}));
vi.mock("../../../hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: false, loading: false }),
}));
vi.mock("../../../hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ addBlocked: vi.fn(), blocked: new Set() }),
}));
vi.mock("../../../hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km",
}));
vi.mock("../../../lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("../Avatar", () => ({ default: () => <div /> }));
vi.mock("../BlockAwareAvatar", () => ({ default: () => <div /> }));

import ActivityCard from "../ActivityCard";

afterEach(() => {
  cleanup();
  giveHighFiveMock.mockClear();
});

function item(authorId: string, kudosCount: number): FeedItem {
  return {
    id: "a1",
    activityId: "a1",
    authorId,
    authorName: "Test Author",
    type: "run",
    summary: "Easy run",
    createdAt: { toDate: () => new Date("2026-08-21T10:00:00Z") },
    kudosCount,
    activity: { authorId, authorName: "Test Author", type: "run" },
  } as unknown as FeedItem;
}

function renderCard(feedItem: FeedItem) {
  render(
    <MemoryRouter>
      <ActivityCard feedItem={feedItem} />
    </MemoryRouter>
  );
}

const FIRST = "Be the first to give props";

describe("ActivityCard — calm 1-tap props without guilt prompts", () => {
  it("never shows the passive guilt prompt on zero-props cards", () => {
    renderCard(item("author", 0));
    expect(screen.queryByText(FIRST)).toBeNull();
  });

  it("props are a raised hand, filled in the text colour once given", () => {
    renderCard(item("author", 0));
    const hand = () =>
      screen
        .getByRole("button", { name: /^(give props|props given)$/i })
        .querySelector('[data-icon="PropsIcon"]')!;
    expect(hand()).toHaveClass("text-muted-foreground");
    expect(hand().querySelector('[fill="currentColor"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /give props/i }));
    expect(hand()).toHaveClass("text-foreground");
    expect(hand().querySelector('[fill="currentColor"]')).not.toBeNull();
    expect(document.querySelectorAll(".reaction-rays > span")).toHaveLength(6);
    // Gold is for a best, so the ring round it is ink too.
    expect(document.querySelector("[data-props-halo]")).toHaveClass(
      "border-foreground"
    );
  });

  it("gives props cleanly with a single tap on the Props button", () => {
    renderCard(item("author", 0));
    const propsBtn = screen.getByRole("button", { name: /give props/i });
    fireEvent.click(propsBtn);
    expect(giveHighFiveMock).toHaveBeenCalledTimes(1);
  });
});
