/**
 * SOCIAL-HOME-01 Stage C — CirclesSection Together-surface contract:
 * (a) a failed list read renders the retry block (Retry → reload),
 *     never the cold-start selector; (b) a genuinely-empty list
 *     renders one short card, whose Start a circle opens the
 *     five-option goal selector, with "Private progress" routing to
 *     /review and never creating a circle; (c) each circle is a row
 *     (title tap-target + its one next step), and the first three live
 *     ones are each read in full, once; the rest are not.
 */
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  beforeAll,
} from "vitest";
import { loadWordFilter } from "@/lib/wordFilter";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
/* CirclesSection reads useSearchParams (PROGRAM-CIRCLE-01 hand-off),
   so renders need a Router. The partial mock below keeps the real
   MemoryRouter. */
import { MemoryRouter } from "react-router-dom";
import type { CircleSummary } from "@/features/goalSpace/useGoalSpaces";
import { localWeekKey } from "@/lib/dateHelpers";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual =
    await vi.importActual<typeof import("react-router-dom")>(
      "react-router-dom"
    );
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

const mockUseGoalSpaces = vi.fn();
vi.mock("@/features/goalSpace/useGoalSpaces", () => ({
  useGoalSpaces: (uid: string | undefined) => mockUseGoalSpaces(uid),
}));

import { __resetRememberedHeightsForTests } from "@/hooks/useRememberedHeight";
import CirclesSection from "../CirclesSection";
import { CIRCLES_CARD_HEIGHT } from "../CirclesCardHeld";

function circle(id: string, title: string, active = true): CircleSummary {
  return {
    space: {
      id,
      type: "strength_block",
      title,
      visibility: "invite_only",
      ownerId: "owner-1",
      memberCount: 3,
      maxMembers: 8,
      targetDate: null,
      active,
      createdAt: 1,
    },
    inviteCode: null,
    inviteCodeExpiresAt: null,
  };
}

function hookValue(overrides: Record<string, unknown> = {}) {
  return {
    loading: false,
    circles: [] as CircleSummary[],
    loadFailed: false,
    reload: vi.fn(),
    createCircle: vi.fn(),
    joinCircle: vi.fn(),
    leaveCircle: vi.fn(),
    loadDetail: vi
      .fn()
      .mockResolvedValue({ members: [], events: [], meetups: [] }),
    publishEvent: vi.fn(),
    refreshWeeks: vi.fn().mockResolvedValue(null),
    cheer: vi.fn(),
    setStatus: vi.fn(),
    setSharesWeek: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  __resetRememberedHeightsForTests();
  localStorage.clear();
});

/** The goal choices open from the empty state's Start a circle. */
function openChooser() {
  fireEvent.click(screen.getByRole("button", { name: "Start a circle" }));
}

describe("CirclesSection (SOCIAL-HOME-01 Together surface)", () => {
  it("renders the retry block when the list read failed, and Retry calls reload", () => {
    const value = hookValue({ loadFailed: true });
    mockUseGoalSpaces.mockReturnValue(value);
    render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );

    expect(screen.getByText("Couldn’t load your circles.")).toBeInTheDocument();
    // Failed ≠ empty: the cold-start selector must NOT render.
    expect(screen.queryByText("What support would help?")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(value.reload).toHaveBeenCalledTimes(1);
  });

  it("empty + ok renders one short card, and Start opens the five-option selector", () => {
    mockUseGoalSpaces.mockReturnValue(hookValue());
    render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );

    expect(screen.getByText("Train with a few friends")).toBeInTheDocument();
    // Invited users aren't funneled into creating.
    expect(
      screen.getByRole("button", { name: "Join with code" })
    ).toBeInTheDocument();
    // The choices wait behind Start, not on the tab.
    expect(screen.queryByText("What support would help?")).toBeNull();
    expect(screen.queryByText("Strength Block")).toBeNull();
    openChooser();
    expect(screen.getByText("What support would help?")).toBeInTheDocument();
    /* The first three are the LOCK-PINNED `LAUNCH_TEMPLATES` labels
       (GsPb1), written out rather than derived so this pins the copy a
       user actually reads. They were "Race" and "Nutrition Consistency"
       here until 2026-08-22: the chooser kept a second hand-written copy
       of the catalogue, so tapping "Race" confirmed "Race Journey" and
       "Nutrition Consistency" confirmed "Consistency Reset" one screen
       later. This test asserted the drifted side, which is why nothing
       caught it. The chooser now derives from LAUNCH_TEMPLATES; the
       cross-check below is what holds the two ends together. */
    for (const label of [
      "Strength Block",
      "Race Prep",
      "Consistency Reset",
      "Hybrid",
      "Private progress",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    // The sheet and its options in the house voice: a full stop or a
    // comma between a statement and its detail, not a dash.
    const sheet = screen.getByRole("dialog");
    expect(sheet.textContent).toContain("Private progress");
    expect(sheet.textContent).not.toContain("—");
  });

  it("the goal you pick is the goal the sheet confirms — same string, both ends", async () => {
    /* The cross-check the drift got past. `COLD_START_OPTIONS` used to be
       a second hand-written copy of `LAUNCH_TEMPLATES`, and the two had
       drifted on BOTH fields: you tapped "Race" and the next screen said
       "Race Journey"; you tapped "Nutrition Consistency" and it said
       "Consistency Reset". Every test in this file rendered only ONE of
       the two surfaces, so nothing compared them.

       This walks each option end-to-end and asserts the confirmed header
       carries the string the chooser offered. Deliberately NOT derived
       from either constant — reading the label off the rendered chooser
       and looking for that same text in the rendered sheet is what makes
       this a behaviour check rather than a restatement of the spread. */
    for (const type of [
      "Strength Block",
      "Race Prep",
      "Consistency Reset",
      "Hybrid",
    ]) {
      mockUseGoalSpaces.mockReturnValue(hookValue());
      const { unmount } = render(
        <MemoryRouter>
          <CirclesSection uid="me" />
        </MemoryRouter>
      );

      openChooser();
      const option = screen.getByText(type);
      const offered = option.textContent ?? "";
      expect(offered).toBeTruthy();
      fireEvent.click(option);

      // The sheet opens on the compact confirmed header (goalPrechosen).
      expect(await screen.findByLabelText(/circle name/i)).toBeInTheDocument();

      /* Scope to the confirmed header, NOT the document. The chooser stays
         mounted under the sheet, so a document-wide getAllByText(offered)
         finds the chooser's own copy of the string and passes however far
         the sheet has drifted — checked by mutation: rewriting the sheet's
         label to the old "Race" left that version of this test green. The
         header is the block containing the "Change" control, so walk up
         from it. */
      const change = screen.getByRole("button", { name: /^change$/i });
      const header = change.parentElement as HTMLElement;
      expect(
        within(header).queryByText(offered),
        `the chooser offered "${offered}" but the create sheet's confirmed ` +
          `header reads "${header.textContent}" — the two catalogues have ` +
          `drifted apart again`
      ).not.toBeNull();

      unmount();
    }
  });

  it("Private progress navigates to /review and never creates a circle", () => {
    const value = hookValue();
    mockUseGoalSpaces.mockReturnValue(value);
    render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );

    openChooser();
    fireEvent.click(screen.getByText("Private progress"));
    expect(navigateMock).toHaveBeenCalledWith("/review");
    expect(value.createCircle).not.toHaveBeenCalled();
  });

  it("the Hybrid option opens the create sheet with a visible, selected hybrid template", async () => {
    mockUseGoalSpaces.mockReturnValue(hookValue());
    render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );

    openChooser();
    fireEvent.click(screen.getByText("Hybrid"));
    // Cal-fix: the goal is already chosen, so the sheet opens straight to
    // naming with a compact chosen-goal header — NOT the full re-pick list.
    expect(await screen.findByLabelText(/circle name/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("group", { name: "Circle template" })
    ).not.toBeInTheDocument();
    // "Change" reveals the full picker (hybrid row appended + selected).
    fireEvent.click(screen.getByRole("button", { name: /^change$/i }));
    const group = await screen.findByRole("group", {
      name: "Circle template",
    });
    expect(within(group).getAllByRole("button")).toHaveLength(4);
    const pressed = within(group)
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toHaveTextContent("Hybrid");
  });

  it("each circle is a row, and no more than three are read in full", async () => {
    const value = hookValue({
      circles: [
        circle("c1", "Autumn Strength Crew"),
        circle("c2", "Second Circle"),
        circle("c3", "Third Circle"),
        circle("c4", "Fourth Circle"),
      ],
    });
    mockUseGoalSpaces.mockReturnValue(value);
    render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );

    for (const name of [/autumn strength crew/i, /second circle/i, /fourth/i])
      expect(screen.getByRole("button", { name })).toBeInTheDocument();

    await waitFor(() => expect(value.loadDetail).toHaveBeenCalledTimes(3));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(value.loadDetail.mock.calls.map(([id]) => id)).toEqual([
      "c1",
      "c2",
      "c3",
    ]);
  });

  it("reads no ended circle", async () => {
    const value = hookValue({
      circles: [
        circle("c1", "Ended Block", false),
        circle("c2", "Autumn Strength Crew", true),
      ],
    });
    mockUseGoalSpaces.mockReturnValue(value);
    render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );

    await waitFor(() => expect(value.loadDetail).toHaveBeenCalledWith("c2"));
    expect(value.loadDetail).toHaveBeenCalledTimes(1);
  });
});

/* The name box suggested a lifting block whatever the circle was for, so
   someone naming a race circle was prompted with "Autumn strength block".
   The suggestion belongs beside the label it describes, which is why it
   lives on the template rather than in this component. */
describe("the name suggestion follows the chosen template", () => {
  it("suggests a race name for a race circle, not a strength block", async () => {
    mockUseGoalSpaces.mockReturnValue(hookValue());
    render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );
    openChooser();
    fireEvent.click(screen.getByRole("button", { name: /Strength Block/ }));
    const name = await screen.findByLabelText("Circle name");
    expect(name).toHaveAttribute(
      "placeholder",
      "Name it (e.g. Autumn strength block)"
    );
    // The cold-start pick arrives confirmed, so the full picker is behind
    // "Change" — the same two taps a user makes to switch goal.
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("button", { name: /Race Prep/ }));
    expect(name).toHaveAttribute(
      "placeholder",
      "Name it (e.g. Spring half marathon)"
    );
    expect(name.getAttribute("placeholder")).not.toMatch(/strength block/);
  });
});

/* A Circle's line and week belong to it alone. When another takes the lead,
   its row must not carry the previous one's, including in the commit before
   its own read lands. The mocked hook runs at the top of every render, so
   it sees what the previous commit left in the DOM: that is how the commit
   in between is observed. */
describe("the first circle changing", () => {
  it("the next one never shows the previous one's week", async () => {
    const weekKey = localWeekKey();
    const member = (uid: string) => ({
      uid,
      displayName: uid,
      photoURL: null,
      role: "member" as const,
      joinedAt: 1,
      week: {
        weekKey,
        lifts: [1, 0, 0, 0, 0, 0, 0],
        runs: [0, 0, 0, 0, 0, 0, 0],
        planned: 3,
      },
    });
    const firstDetail = {
      members: [member("me"), member("friend")],
      events: [],
      meetups: [],
    };
    // The second circle's read never lands: any week on its row could only
    // be the first circle's.
    const loadDetail = vi.fn((spaceId: string) =>
      spaceId === "c1" ? Promise.resolve(firstDetail) : new Promise(() => {})
    );
    const refreshWeeks = vi.fn(async () => null);
    let value = hookValue({
      circles: [circle("c1", "Autumn Strength Crew"), circle("c2", "Second")],
      loadDetail,
      refreshWeeks,
    });
    const domAtRender: string[] = [];
    mockUseGoalSpaces.mockImplementation(() => {
      domAtRender.push(document.body.textContent ?? "");
      return value;
    });
    const view = render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );
    // POSITIVE anchor: the first circle's week is showing.
    expect(await screen.findByText("2 of 6 this week")).toBeInTheDocument();

    // The first circle leaves the list; the second takes the lead.
    value = hookValue({
      circles: [circle("c2", "Second")],
      loadDetail,
      refreshWeeks,
    });
    view.rerender(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );
    await waitFor(() => expect(loadDetail).toHaveBeenCalledWith("c2"));

    // Every DOM state after the switch committed: the ones later renders
    // saw, and the one on screen now.
    const afterSwitch = [
      ...domAtRender.filter((dom) => !dom.includes("Autumn Strength Crew")),
      document.body.textContent ?? "",
    ];
    expect(afterSwitch.filter((dom) => dom.includes("this week"))).toEqual([]);
    expect(screen.getByText("3 members")).toBeInTheDocument();
  });
});

/* Each Circle's line and week are read after the list is drawn, and add to
   its row. */
describe("the list while the Circles are read", () => {
  const card = () =>
    screen.getByRole("list", { name: "Your circles" })
      .parentElement as HTMLElement;
  const rememberCardAt = (height: number) =>
    localStorage.setItem(
      `tropos.height.${CIRCLES_CARD_HEIGHT}:me`,
      JSON.stringify({ height, width: window.innerWidth, text: 16 })
    );

  it("keeps the height the card last had, and lets go when the detail is in", async () => {
    rememberCardAt(213);
    let land: (detail: {
      members: never[];
      events: never[];
      meetups: never[];
    }) => void = () => {};
    const loadDetail = vi.fn(
      () =>
        new Promise((resolve) => {
          land = resolve;
        })
    );
    mockUseGoalSpaces.mockReturnValue(
      hookValue({ circles: [circle("c1", "Spring block")], loadDetail })
    );
    render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );
    await waitFor(() => expect(loadDetail).toHaveBeenCalledWith("c1"));
    expect(card().style.minHeight).toBe("213px");

    land({ members: [], events: [], meetups: [] });
    await waitFor(() => expect(card().style.minHeight).toBe(""));
  });

  it("keeps nothing the first time", async () => {
    const loadDetail = vi.fn(() => new Promise(() => {}));
    mockUseGoalSpaces.mockReturnValue(
      hookValue({ circles: [circle("c1", "Spring block")], loadDetail })
    );
    render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );
    await waitFor(() => expect(loadDetail).toHaveBeenCalledWith("c1"));
    expect(card().style.minHeight).toBe("");
  });
});

/* "1 of 3 this week" over a prompt to invite someone is only the person's
   own plan, said twice. */
describe("a Circle of one", () => {
  it("has no week on its row", async () => {
    const loadDetail = vi.fn(async () => ({
      members: [
        {
          uid: "me",
          displayName: "me",
          photoURL: null,
          role: "owner" as const,
          joinedAt: 1,
          week: {
            weekKey: localWeekKey(),
            lifts: [1, 0, 0, 0, 0, 0, 0],
            runs: [0, 0, 0, 0, 0, 0, 0],
            planned: 3,
          },
        },
      ],
      events: [],
      meetups: [],
    }));
    const value = hookValue({
      circles: [circle("solo", "Just Me")],
      loadDetail,
    });
    mockUseGoalSpaces.mockReturnValue(value);
    render(
      <MemoryRouter>
        <CirclesSection uid="me" />
      </MemoryRouter>
    );
    await waitFor(() => expect(loadDetail).toHaveBeenCalled());
    await waitFor(() => expect(value.refreshWeeks).toHaveBeenCalled());
    expect(screen.queryByText(/this week/)).not.toBeInTheDocument();
  });
});

/* The word filter as a session that has used it holds it: loaded, so the
   sheet draws on its first render (useWordFilter covers the wait). */
beforeAll(async () => {
  await loadWordFilter();
});
