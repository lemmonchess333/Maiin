/**
 * The bell, the inbox and People: what the Social page holds for the inbox.
 * The sheet's own words are its own suite's.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "me" } },
}));
vi.mock("@/lib/auth", () => ({ useUid: () => "me" }));
vi.mock("@/hooks/useHiddenActivities", () => ({
  useHiddenActivities: () => ({ hidden: new Set(), ready: true }),
}));
vi.mock("@/hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({
    blocked: new Set(),
    youBlocked: new Set(),
    ready: true,
  }),
}));
vi.mock("@/components/social/views/CommunityView", () => ({
  default: () => null,
}));
vi.mock("@/components/social/views/FeedView", () => ({ default: () => null }));
vi.mock("@/components/social/views/PeopleView", () => ({
  default: () => <p>Everyone</p>,
}));
vi.mock("@/lib/socialAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import Social from "@/pages/Social";
import { Timestamp } from "firebase/firestore";
import { forgetInboxDetails } from "@/lib/inboxDetails";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";

const ago = (min: number) => Timestamp.fromMillis(Date.now() - min * 60_000);
const props = (from: string, min: number) => ({
  type: "kudos",
  fromUserId: from,
  fromName: from,
  message: `${from} gave you props`,
  createdAt: ago(min),
});

beforeEach(() => {
  resetFirestore();
  forgetInboxDetails();
  localStorage.clear();
});
afterEach(cleanup);

const open = async () => {
  render(
    <MemoryRouter initialEntries={["/social?tab=together"]}>
      <Social />
    </MemoryRouter>
  );
  fireEvent.click(
    await screen.findByRole("button", { name: /^Notifications/ })
  );
  await screen.findByRole("dialog", { name: "Notifications" });
};

it("marks what came since the last visit, clears the bell, and keeps the marks for this one", async () => {
  localStorage.setItem(
    "tropos-notif-last-seen:me",
    new Date(Date.now() - 30 * 60_000).toISOString()
  );
  seedFirestore({
    "notifications/me/items/new": props("Jo", 5),
    "notifications/me/items/old": props("Nina", 40),
  });
  await open();
  const row = async (name: string) =>
    (await screen.findByText(name)).closest("li") as HTMLElement;
  expect(await row("Jo")).toHaveTextContent("New");
  expect(await row("Nina")).not.toHaveTextContent("New");
  // The bell behind it has nothing left to say.
  expect(
    screen.getByRole("button", { name: "Notifications", hidden: true })
  ).toBeInTheDocument();
  // What comes while it is open is new too.
  await act(async () => {
    seedFirestore({ "notifications/me/items/live": props("Dan", 0) });
  });
  expect(await row("Dan")).toHaveTextContent("New");
  expect(await row("Jo")).toHaveTextContent("New");
});

it("asks for the requests themselves, so an old one shows with no news of it", async () => {
  seedFirestore({
    "followRequests/me/users/omar": { requestedAt: ago(60 * 24 * 40) },
    "users/omar/public/profile": { displayName: "Omar Haddad" },
  });
  await open();
  expect(
    await screen.findByRole("button", { name: "Accept Omar Haddad" })
  ).toBeInTheDocument();
  expect(screen.queryByText("Nothing new yet")).toBeNull();
});

it("See all opens People, where the whole list is", async () => {
  seedFirestore(
    Object.fromEntries(
      ["a", "b", "c"].map((id, i) => [
        `followRequests/me/users/${id}`,
        { requestedAt: ago(i + 1) },
      ])
    )
  );
  await open();
  fireEvent.click(
    await screen.findByRole("button", { name: "See all 3 requests" })
  );
  expect(await screen.findByText("Everyone")).toBeInTheDocument();
});
