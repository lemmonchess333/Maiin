/**
 * A Circle's owner can take someone out of it (the server always could,
 * and no screen offered it), a Circle that could not be read says so
 * instead of showing nobody in it and a Leave that ends it, and someone who
 * has been taken out is told that.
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
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { localWeekKey } from "@/lib/dateHelpers";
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
  default: ({ open }: { open: boolean }) =>
    open ? <div data-testid="focus-sheet" /> : null,
}));

import CirclesSection from "../CirclesSection";

function summary({
  active = true,
  ownerId = "me",
  inviteCode = null,
}: {
  active?: boolean;
  ownerId?: string;
  inviteCode?: string | null;
} = {}): CircleSummary {
  return {
    space: {
      id: "c1",
      type: "race",
      title: "Spring half",
      visibility: "invite_only",
      ownerId,
      memberCount: 3,
      maxMembers: 8,
      targetDate: null,
      active,
      createdAt: 1,
    },
    inviteCode,
    inviteCodeExpiresAt: inviteCode ? Date.now() + 86_400_000 : null,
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

// First to join first, as the hook hands them over.
const MEMBERS = [
  member("me", "Me", 1),
  member("sam", "Sam", 20),
  member("maya", "Maya", 30),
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
    removeMember: vi.fn(async () => ({
      ok: true,
      circle: summary({ inviteCode: "NEW2CODE" }),
    })),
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

function renderSection(
  blocks: {
    blockedUsers?: ReadonlySet<string>;
  } = {}
) {
  render(
    <MemoryRouter>
      <CirclesSection uid="me" {...blocks} />
    </MemoryRouter>
  );
}

async function openSheet() {
  fireEvent.click(screen.getByRole("button", { name: /Spring half/ }));
  const sheet = within(await screen.findByRole("dialog"));
  await sheet.findByText("Recent");
  return sheet;
}

type Sheet = Awaited<ReturnType<typeof openSheet>>;
/** What the sheet's Copy invite code puts on the clipboard. */
async function copiedCode(sheet: Sheet): Promise<string> {
  const writeText = vi.fn(async (_text: string) => {});
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  fireEvent.click(sheet.getByRole("button", { name: "Copy invite code" }));
  await waitFor(() => expect(writeText).toHaveBeenCalled());
  return writeText.mock.calls[0][0];
}

/** The people the sheet offers to remove. */
function offered(sheet: Sheet): string[] {
  fireEvent.click(sheet.getByRole("button", { name: "Remove someone" }));
  return within(sheet.getByRole("group", { name: "Remove someone" }))
    .getAllByRole("listitem")
    .map((row) => row.textContent?.replace(/Remove$/, "") ?? "");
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

describe("removing someone from a Circle you own", () => {
  it("lists everyone but the owner, and says what it does before it does it", async () => {
    const value = hookValue({
      circles: [summary({ inviteCode: "OLD1CODE" })],
    });
    mockUseGoalSpaces.mockReturnValue(value);
    renderSection();
    const sheet = await openSheet();
    expect(await copiedCode(sheet)).toBe("OLD1-CODE");
    expect(offered(sheet)).toEqual(["SSam", "MMaya"]);
    fireEvent.click(sheet.getByRole("button", { name: "Remove Sam" }));
    const confirm = within(sheet.getByRole("group", { name: "Remove Sam" }));
    expect(
      confirm.getByText(
        "They lose access to its members, check-ins and meet-ups. The invite code changes, so the old one won’t let them back in."
      )
    ).toBeInTheDocument();
    expect(value.removeMember).not.toHaveBeenCalled();

    fireEvent.click(confirm.getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(value.removeMember).toHaveBeenCalledWith("c1", "sam")
    );
    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith("Removed Sam.")
    );
    // The sheet has the new code and not the old, and Sam is gone from it.
    expect(await copiedCode(sheet)).toBe("NEW2-CODE");
    expect(offered(sheet)).toEqual(["MMaya"]);
  });

  it("stops offering the old code when the new one can’t be read", async () => {
    mockUseGoalSpaces.mockReturnValue(
      hookValue({
        circles: [summary({ inviteCode: "OLD1CODE" })],
        removeMember: vi.fn(async () => ({ ok: true, circle: null })),
      })
    );
    renderSection();
    const sheet = await openSheet();
    offered(sheet);
    fireEvent.click(sheet.getByRole("button", { name: "Remove Sam" }));
    fireEvent.click(sheet.getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith("Removed Sam.")
    );
    expect(
      sheet.queryByRole("button", { name: "Copy invite code" })
    ).toBeNull();
  });

  it("keeps them in, and the question open, when it fails", async () => {
    mockUseGoalSpaces.mockReturnValue(
      hookValue({ removeMember: vi.fn(async () => ({ ok: false })) })
    );
    renderSection();
    const sheet = await openSheet();
    offered(sheet);
    fireEvent.click(sheet.getByRole("button", { name: "Remove Sam" }));
    fireEvent.click(sheet.getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "Couldn’t remove them. Try again."
      )
    );
    expect(
      sheet.getByRole("group", { name: "Remove Sam" })
    ).toBeInTheDocument();
  });

  it("offers someone either side of a block, who the rest of the sheet leaves out", async () => {
    mockUseGoalSpaces.mockReturnValue(hookValue());
    // Whoever did the blocking: the set the sheet is given holds both.
    renderSection({ blockedUsers: new Set(["sam"]) });
    const sheet = await openSheet();
    const faces = within(sheet.getByRole("list", { name: "Members" }));
    expect(faces.queryByText("Sam")).toBeNull();
    expect(faces.getByText("Maya")).toBeInTheDocument();
    expect(offered(sheet)).toEqual(["SSam", "MMaya"]);
    expect(sheet.queryByText(/block/i)).toBeNull();
  });

  it("takes focus along with each step, and back to the row", async () => {
    mockUseGoalSpaces.mockReturnValue(hookValue());
    renderSection();
    const sheet = await openSheet();
    const press = (name: string) =>
      fireEvent.click(sheet.getByRole("button", { name }));
    const list = () => sheet.getByRole("heading", { name: "Remove someone" });
    const row = () => sheet.getByRole("button", { name: "Remove someone" });
    // Opening the sheet does not send focus down to it.
    expect(row()).not.toHaveFocus();

    press("Remove someone");
    expect(list()).toHaveFocus();
    press("Remove Sam");
    expect(
      sheet.getByRole("heading", { name: "Remove Sam from the circle?" })
    ).toHaveFocus();
    press("Cancel");
    expect(list()).toHaveFocus();
    press("Cancel");
    expect(row()).toHaveFocus();

    press("Remove someone");
    press("Remove Sam");
    press("Remove");
    await waitFor(() => expect(row()).toHaveFocus());
  });

  it("says nothing of a code for a Circle that has ended", async () => {
    mockUseGoalSpaces.mockReturnValue(
      hookValue({ circles: [summary({ active: false })] })
    );
    renderSection();
    fireEvent.click(screen.getByRole("button", { name: /ended/i }));
    const sheet = await openSheet();
    offered(sheet);
    fireEvent.click(sheet.getByRole("button", { name: "Remove Sam" }));
    expect(
      sheet.getByText(
        "They lose access to its members, check-ins and meet-ups."
      )
    ).toBeInTheDocument();
  });

  it("is the owner’s alone", async () => {
    mockUseGoalSpaces.mockReturnValue(
      hookValue({ circles: [summary({ ownerId: "sam" })] })
    );
    renderSection();
    const sheet = await openSheet();
    expect(
      sheet.getByRole("button", { name: "Leave circle" })
    ).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Remove someone" })).toBeNull();
  });
});

describe("a Circle its owner has taken the reader out of", () => {
  it("closes, and says they are no longer in it", async () => {
    const loadDetail = vi.fn(async () => "left" as unknown);
    mockUseGoalSpaces.mockReturnValue(hookValue({ loadDetail }));
    renderSection();
    fireEvent.click(screen.getByRole("button", { name: /Spring half/ }));
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "You’re no longer in this circle."
      )
    );
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Couldn’t load this circle")).toBeNull();
    // jsdom runs no closing animation, so the closed sheet stays mounted.
    expect(screen.getByRole("dialog")).toHaveAttribute("data-state", "closed");
  });
});

describe("a Circle that could not be read", () => {
  const openFailed = async () => {
    fireEvent.click(screen.getByRole("button", { name: /Spring half/ }));
    const sheet = within(await screen.findByRole("dialog"));
    await sheet.findByText("Couldn’t load this circle");
    return sheet;
  };

  it("says so, with no Leave that would say nobody else is in it", async () => {
    const loadDetail = vi.fn(async () => null as unknown);
    mockUseGoalSpaces.mockReturnValue(hookValue({ loadDetail }));
    renderSection();
    const sheet = await openFailed();
    expect(sheet.queryByRole("button", { name: "Leave circle" })).toBeNull();
    expect(sheet.queryByText(/No one else is in the circle/)).toBeNull();

    loadDetail.mockResolvedValue({ members: MEMBERS, events: [], meetups: [] });
    fireEvent.click(sheet.getByRole("button", { name: /try again/i }));
    expect(
      await sheet.findByRole("button", { name: "Leave circle" })
    ).toBeInTheDocument();
    expect(sheet.queryByText("Couldn’t load this circle")).toBeNull();
  });

  it("opens the Circle, not the week’s focus, from Check in", async () => {
    // The focus sheet has to know whether this week's is already set.
    const loadDetail = vi.fn(async () => null as unknown);
    mockUseGoalSpaces.mockReturnValue(hookValue({ loadDetail }));
    renderSection();
    await waitFor(() => expect(loadDetail).toHaveBeenCalledTimes(1));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(
      await sheet.findByText("Couldn’t load this circle")
    ).toBeInTheDocument();
    expect(screen.queryByTestId("focus-sheet")).toBeNull();
  });

  it("fills in its row too once it has been opened and read", async () => {
    const loadDetail = vi.fn(async () => null as unknown);
    mockUseGoalSpaces.mockReturnValue(hookValue({ loadDetail }));
    renderSection();
    await waitFor(() => expect(loadDetail).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(
      screen.getByRole("button", { name: "Check in" })
    ).toBeInTheDocument();

    loadDetail.mockResolvedValue({
      members: MEMBERS,
      events: [
        {
          id: "e1",
          uid: "me",
          kind: "weekly_check_in",
          weekKey: localWeekKey(),
          focus: ["two_runs"],
          backedBy: [],
          createdAt: Date.now(),
        },
      ],
      meetups: [],
    });
    await openSheet();
    // The page behind the open sheet is hidden from the reader until it shuts.
    expect(
      await screen.findByRole("button", { name: "Change focus", hidden: true })
    ).toBeInTheDocument();
  });
});
