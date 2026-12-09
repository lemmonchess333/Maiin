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

describe("ActivityCard — the first props", () => {
  it("asks for the first props on someone else's session", () => {
    renderCard(item("author", 0));
    expect(screen.getByText(FIRST)).toBeInTheDocument();
  });

  it("says nothing of it on the reader's own session", () => {
    renderCard(item("viewer", 0));
    expect(screen.queryByText(FIRST)).toBeNull();
  });

  it("says nothing of it once there are props", () => {
    renderCard(item("author", 3));
    expect(screen.queryByText(FIRST)).toBeNull();
  });

  it("gives props with a centered flame burst when the card body is double-tapped", () => {
    renderCard(item("author", 0));
    expect(screen.queryByTestId("props-double-tap-burst")).toBeNull();
    // Double-tap on the non-interactive prompt/card area
    fireEvent.doubleClick(screen.getByText(FIRST));
    expect(giveHighFiveMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("props-double-tap-burst")).toBeInTheDocument();
  });

  it("supports iOS touch pointer double-tap and deduplicates synthetic dblclick", () => {
    renderCard(item("author", 0));
    const target = screen.getByText(FIRST);
    // Two quick primary touch taps within DOUBLE_TAP_MS and DOUBLE_TAP_PX
    fireEvent.pointerDown(target, { pointerType: "touch", isPrimary: true, pointerId: 1, clientX: 80, clientY: 120 });
    fireEvent.pointerUp(target, { pointerType: "touch", isPrimary: true, pointerId: 1, clientX: 81, clientY: 121 });
    expect(giveHighFiveMock).not.toHaveBeenCalled();

    fireEvent.pointerDown(target, { pointerType: "touch", isPrimary: true, pointerId: 2, clientX: 82, clientY: 120 });
    fireEvent.pointerUp(target, { pointerType: "touch", isPrimary: true, pointerId: 2, clientX: 82, clientY: 121 });
    expect(giveHighFiveMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("props-double-tap-burst")).toBeInTheDocument();

    // A trailing synthetic dblclick (Android Chrome) must not double-trigger
    fireEvent.doubleClick(target);
    expect(giveHighFiveMock).toHaveBeenCalledTimes(1);
  });
});
