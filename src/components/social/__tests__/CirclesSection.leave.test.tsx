/**
 * The owner's Leave says what happens to the Circle: it passes to the
 * member who joined earliest ("Sam will look after the circle."), with
 * what happens if they can't take it on, since the app cannot see who is
 * restricted; and only when nobody else is in it does it say the circle
 * ends. Nothing is sent until the owner confirms. A member who is not the
 * owner leaves in one tap, as before.
 */
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { loadWordFilter } from "@/lib/wordFilter";
import type { CircleSummary } from "@/features/goalSpace/useGoalSpaces";

vi.mock("react-router-dom", async () => {
  const actual =
    await vi.importActual<typeof import("react-router-dom")>(
      "react-router-dom"
    );
  return { ...actual, useNavigate: () => vi.fn() };
});
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: toastMock }));
const restricted = vi.hoisted(() => ({ value: false }));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({
    isRestricted: restricted.value,
    loading: false,
  }),
}));
const mockUseGoalSpaces = vi.fn();
vi.mock("@/features/goalSpace/useGoalSpaces", () => ({
  useGoalSpaces: (uid: string | undefined) => mockUseGoalSpaces(uid),
}));
vi.mock("@/components/social/CircleWeeklyFocusSheet", () => ({
  default: () => <div data-testid="focus-sheet" />,
}));

import CirclesSection from "../CirclesSection";

function summary({
  active = true,
  ownerId = "me",
}: { active?: boolean; ownerId?: string } = {}): CircleSummary {
  return {
    space: {
      id: "c1",
      type: "race",
      title: "Spring half",
      visibility: "invite_only",
      ownerId,
      memberCount: 2,
      maxMembers: 8,
      targetDate: null,
      active,
      createdAt: 1,
    },
    inviteCode: null,
    inviteCodeExpiresAt: null,
  };
}

function member(uid: string, displayName: string, joinedAt: number) {
  return {
    uid,
    displayName,
    photoURL: null,
    role: uid === "me" ? "owner" : "member",
    joinedAt,
  };
}

// Stored in no particular order: Sam joined before Maya.
const MEMBERS = [
  member("me", "Me", 1),
  member("maya", "Maya", 30),
  member("sam", "Sam", 20),
];

function hookValue(overrides: Record<string, unknown> = {}) {
  return {
    loading: false,
    circles: [summary()],
    loadFailed: false,
    reload: vi.fn(),
    createCircle: vi.fn(),
    renewInviteCode: vi.fn(),
    renameCircle: vi.fn(async () => ({ ok: true, title: "Autumn 10K" })),
    joinCircle: vi.fn(),
    leaveCircle: vi.fn(async () => true),
    loadDetail: vi.fn(async () => ({
      members: MEMBERS,
      events: [],
      meetups: [],
    })),
    publishEvent: vi.fn(),
    setWeeklyFocus: vi.fn(),
    backCheckIn: vi.fn(),
    resolveTarget: vi.fn(),
    planMeetup: vi.fn(),
    setMeetupGoing: vi.fn(),
    cancelMeetup: vi.fn(),
    ...overrides,
  };
}

function renderSection() {
  render(
    <MemoryRouter>
      <CirclesSection uid="me" />
    </MemoryRouter>
  );
}

async function openSheet(name: RegExp = /Spring half/) {
  fireEvent.click(screen.getByRole("button", { name }));
  const sheet = within(await screen.findByRole("dialog"));
  await sheet.findByText("Recent");
  return sheet;
}

beforeAll(async () => {
  await loadWordFilter();
});
/* These tests open vaul Drawers: drain Radix's deferred close handling
   before the file ends (CirclesSection.invite.test.tsx says why). */
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
beforeEach(() => {
  vi.clearAllMocks();
  restricted.value = false;
});

describe("leaving a Circle you own", () => {
  it("says who will look after it, and leaves only once you confirm", async () => {
    const value = hookValue();
    mockUseGoalSpaces.mockReturnValue(value);
    renderSection();
    const sheet = await openSheet();
    fireEvent.click(sheet.getByRole("button", { name: "Leave circle" }));
    const confirm = within(sheet.getByRole("group", { name: "Leave circle" }));
    expect(
      confirm.getByText("Sam will look after the circle.")
    ).toBeInTheDocument();
    expect(
      confirm.getByText(
        "If they can’t take it on, it goes to whoever joined next."
      )
    ).toBeInTheDocument();
    expect(sheet.queryByText(/ends/)).toBeNull();
    expect(value.leaveCircle).not.toHaveBeenCalled();
    fireEvent.click(confirm.getByRole("button", { name: "Leave circle" }));
    await waitFor(() => expect(value.leaveCircle).toHaveBeenCalledWith("c1"));
    expect(toastMock.success).toHaveBeenCalledWith("You left the circle.");
  });

  it("says the circle ends if the one other member can't take it on", async () => {
    mockUseGoalSpaces.mockReturnValue(
      hookValue({
        loadDetail: vi.fn(async () => ({
          members: [member("me", "Me", 1), member("maya", "Maya", 2)],
          events: [],
          meetups: [],
        })),
      })
    );
    renderSection();
    const sheet = await openSheet();
    fireEvent.click(sheet.getByRole("button", { name: "Leave circle" }));
    const confirm = within(sheet.getByRole("group", { name: "Leave circle" }));
    expect(
      confirm.getByText("Maya will look after the circle.")
    ).toBeInTheDocument();
    expect(
      confirm.getByText("If they can’t take it on, the circle ends.")
    ).toBeInTheDocument();
  });

  it("says it ends only when nobody else is in it", async () => {
    const value = hookValue({
      loadDetail: vi.fn(async () => ({
        members: [member("me", "Me", 1)],
        events: [],
        meetups: [],
      })),
    });
    mockUseGoalSpaces.mockReturnValue(value);
    renderSection();
    const sheet = await openSheet();
    fireEvent.click(sheet.getByRole("button", { name: "Leave circle" }));
    const confirm = within(sheet.getByRole("group", { name: "Leave circle" }));
    expect(
      confirm.getByText(
        "No one else is in the circle, so it ends when you leave."
      )
    ).toBeInTheDocument();
    expect(confirm.queryByText(/look after/)).toBeNull();
  });

  it("Cancel keeps you in and sends nothing", async () => {
    const value = hookValue();
    mockUseGoalSpaces.mockReturnValue(value);
    renderSection();
    const sheet = await openSheet();
    fireEvent.click(sheet.getByRole("button", { name: "Leave circle" }));
    fireEvent.click(sheet.getByRole("button", { name: "Cancel" }));
    expect(sheet.queryByRole("group", { name: "Leave circle" })).toBeNull();
    expect(value.leaveCircle).not.toHaveBeenCalled();
  });
});

describe("leaving a Circle someone else owns", () => {
  it("leaves in one tap, with nothing to say about who looks after it", async () => {
    const value = hookValue({ circles: [summary({ ownerId: "sam" })] });
    mockUseGoalSpaces.mockReturnValue(value);
    renderSection();
    const sheet = await openSheet();
    fireEvent.click(sheet.getByRole("button", { name: "Leave circle" }));
    await waitFor(() => expect(value.leaveCircle).toHaveBeenCalledWith("c1"));
    expect(screen.queryByText(/look after/)).toBeNull();
  });
});
