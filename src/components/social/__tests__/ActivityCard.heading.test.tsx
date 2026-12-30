/**
 * A post is an article headed by its author's name, so VoiceOver can go
 * from post to post by headings instead of through every control of each.
 */
import { expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ActivityCard from "../ActivityCard";
import type { FeedItem } from "../../../hooks/useSocialFeed";

vi.mock("../../../lib/auth", () => ({
  useAuth: () => ({ user: { uid: "viewer" }, profile: null }),
  useUid: () => "viewer",
}));
vi.mock("../../../lib/socialApi", () => ({
  giveHighFive: vi.fn(),
  getKudosList: vi.fn(async () => []),
  blockUser: vi.fn(),
}));
vi.mock("../../../hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: false, loading: false }),
}));
vi.mock("../../../hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ addBlocked: vi.fn(), blocked: new Set() }),
}));

const post = (id: string, authorName: string, type: "run" | "workout") =>
  ({
    id,
    activityId: id,
    authorId: `${id}-author`,
    authorName,
    type,
    summary: "Loop",
    createdAt: { toDate: () => new Date() },
    kudosCount: 0,
    activity: { authorId: `${id}-author`, authorName, type },
  }) as FeedItem;

it("is an article headed by its author", () => {
  render(
    <MemoryRouter>
      <ActivityCard feedItem={post("a", "Maya Chen", "run")} />
      <ActivityCard feedItem={post("b", "Tom Reid", "workout")} />
    </MemoryRouter>
  );
  expect(
    screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
  ).toEqual(["Maya Chen", "Tom Reid"]);
  const maya = screen.getByRole("article", { name: "Maya Chen" });
  // The heading is still the way to the author's page.
  expect(within(maya).getByRole("heading").closest("a")).toHaveAttribute(
    "href",
    "/user/a-author"
  );
});

it("sits a step lower under a section's own heading", () => {
  render(
    <MemoryRouter>
      <ActivityCard feedItem={post("a", "Maya Chen", "run")} headingLevel={3} />
    </MemoryRouter>
  );
  expect(
    screen.getByRole("heading", { level: 3, name: "Maya Chen" })
  ).toBeInTheDocument();
});
