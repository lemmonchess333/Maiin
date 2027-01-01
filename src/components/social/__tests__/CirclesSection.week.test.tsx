/**
 * A Circle's week, on its row and in its sheet: who trained which day, one
 * cheer a person a day, how your own week is going, and your days switched
 * off. Each tap shows at once and comes back off when the server would not
 * have it.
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
import { cheerId } from "@/features/goalSpace/circleWeek";
import type { GoalSpaceMember } from "@/features/goalSpace/goalSpaceTypes";
import type {
  CircleDetail,
  CircleSummary,
} from "@/features/goalSpace/useGoalSpaces";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import { weekDays } from "@/lib/weekRuns";
import { loadWordFilter } from "@/lib/wordFilter";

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
import CirclesSection from "../CirclesSection";

const WEEK = localWeekKey();
const TODAY = weekDays(WEEK).indexOf(localDateString());
/** One session on today's day of the week. */
const today = weekDays(WEEK).map((_, i) => (i === TODAY ? 1 : 0));
const none = today.map(() => 0);
const week = (lifts: number[], runs: number[], planned = 3) => ({
  weekKey: WEEK,
  lifts,
  runs,
  planned,
});
const member = (
  uid: string,
  displayName: string,
  extra: Partial<GoalSpaceMember> = {}
): GoalSpaceMember => ({
  uid,
  displayName,
  photoURL: null,
  role: uid === "maya" ? "owner" : "member",
  joinedAt: 1,
  sharesWeek: true,
  week: week(none, none),
  ...extra,
});
const ME = member("me", "Me");
const MAYA = member("maya", "Maya Chen", { week: week(none, today) });
const SAM = member("sam", "Sam Ortiz", {
  status: { weekKey: WEEK, value: "push", at: Date.now() },
});

const circle = (over: Partial<CircleSummary["space"]> = {}): CircleSummary => ({
  space: {
    id: "c1",
    type: "race",
    title: "Spring half",
    visibility: "invite_only",
    ownerId: "maya",
    memberCount: 3,
    maxMembers: 8,
    targetDate: null,
    active: true,
    createdAt: 1,
    ...over,
  },
  inviteCode: null,
  inviteCodeExpiresAt: null,
});

function setUp(
  detail: Partial<CircleDetail> = {},
  over: Record<string, unknown> = {}
) {
  const value = {
    loading: false,
    circles: [circle()],
    loadFailed: false,
    reload: vi.fn(),
    loadDetail: vi.fn(async () => ({
      members: [ME, MAYA, SAM],
      events: [],
      meetups: [],
      ...detail,
    })),
    refreshWeeks: vi.fn(async () => null),
    cheer: vi.fn(
      async (_id: string, to: string[]): Promise<string[] | null> => to
    ),
    setStatus: vi.fn(async () => true),
    setSharesWeek: vi.fn(async () => true),
    ...over,
  };
  mockUseGoalSpaces.mockReturnValue(value);
  return value;
}

const draw = (blockedUsers?: ReadonlySet<string>) =>
  render(
    <MemoryRouter>
      <CirclesSection uid="me" blockedUsers={blockedUsers} />
    </MemoryRouter>
  );
const row = () =>
  within(screen.getByRole("list", { name: "Your circles" })).getByRole(
    "listitem"
  );
async function openSheet() {
  await waitFor(() => expect(row()).toHaveTextContent(/this week/));
  fireEvent.click(screen.getByRole("button", { name: /^Spring half/ }));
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

describe("a Circle's row", () => {
  it("says who trained today and how the week stands, and cheers everyone it can in one tap", async () => {
    const value = setUp();
    draw();
    await waitFor(() => expect(row()).toHaveTextContent("Maya ran today"));
    expect(row()).toHaveTextContent("1 of 9 this week");

    fireEvent.click(within(row()).getByRole("button", { name: "Cheer" }));
    expect(
      await within(row()).findByRole("button", { name: "Sent" })
    ).toBeInTheDocument();
    expect(value.cheer).toHaveBeenCalledExactlyOnceWith("c1", ["maya", "sam"]);
  });

  it("offers the cheer again for the ones the server would not take", async () => {
    const value = setUp({}, { cheer: vi.fn(async () => null) });
    draw();
    const cheer = await within(row()).findByRole("button", { name: "Cheer" });
    await act(async () => void fireEvent.click(cheer));
    expect(value.cheer).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledWith(
      "Couldn’t send it. Try again."
    );
    expect(
      within(row()).getByRole("button", { name: "Cheer" })
    ).toBeInTheDocument();
  });

  it("has no cheer for a restricted account to send", async () => {
    restricted.value = true;
    const value = setUp();
    draw();
    const cheer = await within(row()).findByRole("button", { name: "Cheer" });
    fireEvent.click(cheer);
    expect(value.cheer).not.toHaveBeenCalled();
  });

  it("leaves someone across a block out of the line and every figure", async () => {
    setUp();
    draw(new Set(["maya"]));
    await waitFor(() => expect(row()).toHaveTextContent("Sam wants a push"));
    expect(row()).toHaveTextContent("0 of 6 this week");
  });
});

describe("the sheet", () => {
  it("shows each member's days in words, and who looks after the circle", async () => {
    setUp();
    draw();
    const sheet = await openSheet();
    const people = within(sheet.getByRole("list", { name: "Members" }));
    expect(people.getAllByRole("listitem").map((li) => li.textContent)).toEqual(
      [
        expect.stringContaining("You3 planned"),
        expect.stringContaining("Maya ChenRan today"),
        expect.stringContaining("Sam OrtizWants a push"),
      ]
    );
    expect(people.getByRole("img", { name: /^Ran \w+day$/ })).toBeVisible();
    expect(
      sheet.getByText("Maya Chen looks after this circle")
    ).toBeInTheDocument();
  });

  it("cheers one person once, and says so in Recent", async () => {
    const value = setUp();
    draw();
    const sheet = await openSheet();
    fireEvent.click(sheet.getByRole("button", { name: "Cheer Maya Chen on" }));
    const given = await sheet.findByRole("button", {
      name: "Cheered Maya Chen on",
    });
    expect(given).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(given);
    expect(value.cheer).toHaveBeenCalledExactlyOnceWith("c1", ["maya"]);
    expect(sheet.getByText(/^cheered Maya on/)).toBeInTheDocument();
    // Sam's is still there to give.
    expect(
      sheet.getByRole("button", { name: "Cheer Sam Ortiz on" })
    ).toBeInTheDocument();
  });

  it("opens on today's cheers already given", async () => {
    setUp({
      events: [
        {
          id: cheerId("maya", localDateString()),
          uid: "maya",
          kind: "cheered",
          text: null,
          weekKey: null,
          supporterIds: ["me"],
          createdAt: Date.now(),
        },
      ],
    });
    draw();
    const sheet = await openSheet();
    expect(
      sheet.getByRole("button", { name: "Cheered Maya Chen on" })
    ).toBeInTheDocument();
  });

  it("sets how your week is going, and a second tap takes it back", async () => {
    const value = setUp();
    draw();
    const sheet = await openSheet();
    const push = sheet.getByRole("button", { name: "Want a push" });
    await act(async () => void fireEvent.click(push));
    expect(push).toHaveAttribute("aria-pressed", "true");
    const you = within(sheet.getByRole("list", { name: "Members" }))
      .getByText("You")
      .closest("li")!;
    expect(you).toHaveTextContent("Want a push");
    await act(async () => void fireEvent.click(push));
    expect(push).toHaveAttribute("aria-pressed", "false");
    expect(value.setStatus.mock.calls).toEqual([
      ["c1", "push"],
      ["c1", null],
    ]);
  });

  it("puts the status back when it could not be saved", async () => {
    setUp({}, { setStatus: vi.fn(async () => false) });
    draw();
    const sheet = await openSheet();
    const easy = sheet.getByRole("button", { name: "Easy week" });
    await act(async () => void fireEvent.click(easy));
    expect(easy).toHaveAttribute("aria-pressed", "false");
    expect(toastMock.error).toHaveBeenCalledWith(
      "Couldn’t save that. Try again."
    );
  });

  it("switches your days off, and back on when it could not be saved", async () => {
    const setSharesWeek = vi.fn(async () => true);
    setUp({}, { setSharesWeek });
    draw();
    const sheet = await openSheet();
    const days = sheet.getByRole("switch", { name: /Show my training days/ });
    expect(days).toBeChecked();
    await act(async () => void fireEvent.click(days));
    expect(days).not.toBeChecked();
    expect(setSharesWeek).toHaveBeenCalledExactlyOnceWith("c1", false);
    expect(sheet.getByText("Days not shown")).toBeInTheDocument();

    setSharesWeek.mockResolvedValueOnce(false);
    await act(async () => void fireEvent.click(days));
    expect(days).not.toBeChecked();
    expect(toastMock.error).toHaveBeenCalled();
  });

  it("sends two quick taps on your days in the order they were made", async () => {
    const answers: ((ok: boolean) => void)[] = [];
    const setSharesWeek = vi.fn(
      () => new Promise<boolean>((resolve) => void answers.push(resolve))
    );
    setUp({}, { setSharesWeek });
    draw();
    const sheet = await openSheet();
    const days = sheet.getByRole("switch", { name: /Show my training days/ });
    await act(async () => void fireEvent.click(days));
    await act(async () => void fireEvent.click(days));
    expect(days).toBeChecked();
    // The second waits for the first.
    expect(setSharesWeek.mock.calls).toEqual([["c1", false]]);
    await act(async () => answers[0](true));
    expect(days).toBeChecked();
    expect(setSharesWeek.mock.calls.at(-1)).toEqual(["c1", true]);
    // Refused, it goes back to what was saved, which is off.
    await act(async () => answers[1](false));
    expect(days).not.toBeChecked();
  });

  it("keeps a cheer and days switched off through a read that began before they were saved", async () => {
    let saved: (ok: boolean) => void = () => {};
    let sent: (to: string[]) => void = () => {};
    const value = setUp(
      {},
      {
        setSharesWeek: vi.fn(
          () => new Promise<boolean>((resolve) => void (saved = resolve))
        ),
        cheer: vi.fn(
          () => new Promise<string[]>((resolve) => void (sent = resolve))
        ),
      }
    );
    draw();
    const sheet = await openSheet();
    fireEvent.click(sheet.getByRole("switch", { name: /Show my training/ }));
    fireEvent.click(sheet.getByRole("button", { name: "Cheer Maya Chen on" }));
    const reads = value.loadDetail.mock.calls.length;
    // Opening it reads it again, and the read lands without either.
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /^Spring half/, hidden: true })
      );
    });
    expect(value.loadDetail.mock.calls.length).toBeGreaterThan(reads);
    const days = sheet.getByRole("switch", { name: /Show my training/ });
    expect(days).toBeChecked();
    await act(async () => {
      saved(true);
      sent(["maya"]);
    });
    expect(days).not.toBeChecked();
    expect(
      sheet.getByRole("button", { name: "Cheered Maya Chen on" })
    ).toBeInTheDocument();
  });

  it("shows an ended Circle's people with no week, status or cheer", async () => {
    setUp({}, { circles: [circle({ active: false })] });
    draw();
    fireEvent.click(screen.getByRole("button", { name: /Ended|ended/ }));
    const open = screen.queryByRole("button", { name: /^Spring half/ });
    if (open) fireEvent.click(open);
    const sheet = within(await screen.findByRole("dialog"));
    await sheet.findByText("Maya Chen");
    expect(sheet.queryByText("How’s your week?")).toBeNull();
    expect(sheet.queryByRole("button", { name: /^Cheer/ })).toBeNull();
    expect(sheet.queryByText(/planned/)).toBeNull();
    expect(sheet.queryByRole("switch")).toBeNull();
  });
});
