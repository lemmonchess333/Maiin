/**
 * CIRCLE-SESSION-01 — explicit summary-only Circle share sheet.
 *
 * Pins the privacy-critical behaviour:
 *   (a) no circles → the Together prompt, and no share path that
 *       could fire publishEvent;
 *   (b) circles → the picker preselects the first ACTIVE circle and
 *       Share calls publishEvent with (id, "session_completed", note)
 *       and ONLY those args — nothing else can ride along;
 *   (c) the note is optional (share without typing → undefined);
 *   (d) a failed publish keeps the sheet open (note + selection kept).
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
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { CircleSummary } from "@/features/goalSpace/useGoalSpaces";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual =
    await vi.importActual<typeof import("react-router-dom")>(
      "react-router-dom"
    );
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile: { uid: "me", displayName: "Sam" } }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const restriction = vi.hoisted(() => ({ isRestricted: false, loading: false }));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => restriction,
}));

const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock("@/lib/toast", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

const mockUseGoalSpaces = vi.fn();
vi.mock("@/features/goalSpace/useGoalSpaces", () => ({
  useGoalSpaces: (uid: string | undefined) => mockUseGoalSpaces(uid),
}));

import CircleShareSheet from "../CircleShareSheet";

function summary(id: string, title: string, active: boolean): CircleSummary {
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
    loadDetail: vi.fn(async () => ({ members: [], events: [], meetups: [] })),
    publishEvent: vi.fn(async () => true),
    setWeeklyFocus: vi.fn(),
    backCheckIn: vi.fn(),
    ...overrides,
  };
}

function renderSheet() {
  return render(
    <MemoryRouter>
      <CircleShareSheet open onOpenChange={vi.fn()} uid="me" />
    </MemoryRouter>
  );
}

afterEach(() => cleanup());
beforeEach(() => vi.clearAllMocks());

describe("no circles", () => {
  it("shows the Together prompt and offers no share action", () => {
    const hook = hookValue();
    mockUseGoalSpaces.mockReturnValue(hook);
    renderSheet();

    expect(
      screen.getByText(
        /Circles are small, invite-only groups around one shared goal/i
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Share (to circle|with )/i })
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /open together/i }));
    expect(navigateMock).toHaveBeenCalledWith("/social?tab=together");
    expect(hook.publishEvent).not.toHaveBeenCalled();
  });
});

describe("a failed read", () => {
  it("says so and offers Try again, not the no-Circles prompt", () => {
    const hook = hookValue({ loadFailed: true });
    mockUseGoalSpaces.mockReturnValue(hook);
    renderSheet();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t load your circles."
    );
    expect(screen.queryByText(/Circles are small/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /open together/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(hook.reload).toHaveBeenCalledTimes(1);
  });
});

describe("with circles", () => {
  it("preselects the first ACTIVE circle and shares (id, session_completed, note) — only those args", async () => {
    const hook = hookValue({
      circles: [
        summary("c1", "Ended Block", false),
        summary("c2", "Active Block", true),
      ],
    });
    mockUseGoalSpaces.mockReturnValue(hook);
    renderSheet();

    expect(screen.getByText("What Active Block will see")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    // First ACTIVE circle preselected, not merely the first circle.
    expect(
      screen.getByRole("radio", { name: /active block/i })
    ).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /ended block/i })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /ended block/i })).toHaveAttribute(
      "aria-checked",
      "false"
    );

    fireEvent.click(screen.getByRole("button", { name: "Add a note" }));
    fireEvent.change(screen.getByLabelText("Note"), {
      target: { value: "Felt strong today" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Share with Active Block" })
    );

    await waitFor(() => expect(hook.publishEvent).toHaveBeenCalledTimes(1));
    expect(hook.publishEvent).toHaveBeenCalledWith(
      "c2",
      "session_completed",
      "Felt strong today"
    );
    // ONLY those args — the privacy contract: nothing else can ride
    // along into the event write.
    expect(hook.publishEvent.mock.calls[0]).toHaveLength(3);
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Shared with your circle.")
    );
  });

  it("changes the preview and recipient together without adding any stats", async () => {
    const hook = hookValue({
      circles: [summary("one", "Hear", true), summary("two", "Squad", true)],
    });
    mockUseGoalSpaces.mockReturnValue(hook);
    renderSheet();
    expect(screen.getByText("Your workout stats stay private.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Add a note" }));
    fireEvent.change(screen.getByLabelText("Note"), {
      target: { value: " Good day " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("radio", { name: /Squad/ }));
    expect(screen.getByText("What Squad will see")).toBeVisible();
    expect(screen.getByText("Good day")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Share with Hear" })
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Share with Squad" }));
    await waitFor(() =>
      expect(hook.publishEvent).toHaveBeenCalledWith(
        "two",
        "session_completed",
        "Good day"
      )
    );
  });

  it("requires a fresh choice if the selected circle is no longer available", () => {
    mockUseGoalSpaces.mockReturnValue(
      hookValue({
        circles: [summary("one", "Hear", true), summary("two", "Squad", true)],
      })
    );
    const sheet = (
      <MemoryRouter>
        <CircleShareSheet uid="me" onOpenChange={vi.fn()} open />
      </MemoryRouter>
    );
    const { rerender } = render(sheet);
    expect(screen.getByText("What Hear will see")).toBeVisible();
    mockUseGoalSpaces.mockReturnValue(
      hookValue({ circles: [summary("two", "Squad", true)] })
    );
    rerender(
      <MemoryRouter>
        <CircleShareSheet uid="me" onOpenChange={vi.fn()} open />
      </MemoryRouter>
    );
    expect(
      screen.getByRole("button", { name: "Share to circle" })
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Squad/ }));
    expect(
      screen.getByRole("button", { name: "Share with Squad" })
    ).toBeEnabled();
  });

  it("does not send a completion to an ended circle", () => {
    const hook = hookValue({ circles: [summary("ended", "Autumn", false)] });
    mockUseGoalSpaces.mockReturnValue(hook);
    renderSheet();
    expect(screen.getByText(/can’t receive new posts/)).toBeVisible();
    const share = screen.getByRole("button", { name: "Share with Autumn" });
    expect(share).toBeDisabled();
    fireEvent.click(share);
    expect(hook.publishEvent).not.toHaveBeenCalled();
  });

  it("the note is optional — sharing without typing passes undefined", async () => {
    const hook = hookValue({ circles: [summary("c1", "Block", true)] });
    mockUseGoalSpaces.mockReturnValue(hook);
    renderSheet();

    fireEvent.click(screen.getByRole("button", { name: "Share with Block" }));

    await waitFor(() => expect(hook.publishEvent).toHaveBeenCalledTimes(1));
    expect(hook.publishEvent).toHaveBeenCalledWith(
      "c1",
      "session_completed",
      undefined
    );
  });

  it("a note the word filter refuses is never sent, and stays to reword", () => {
    const hook = hookValue({ circles: [summary("c1", "Block", true)] });
    mockUseGoalSpaces.mockReturnValue(hook);
    renderSheet();

    fireEvent.click(screen.getByRole("button", { name: "Add a note" }));
    fireEvent.change(screen.getByLabelText("Note"), {
      target: { value: "Sieg heil" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Share with Block" }));

    expect(hook.publishEvent).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(
      "This note contains objectionable language. Reword it and try again."
    );
    expect(screen.getByLabelText("Note")).toHaveValue("Sieg heil");
  });

  it("a failed publish keeps the sheet open with the note intact", async () => {
    const hook = hookValue({
      circles: [summary("c1", "Block", true)],
      publishEvent: vi.fn(async () => false),
    });
    mockUseGoalSpaces.mockReturnValue(hook);
    const onOpenChange = vi.fn();
    render(
      <MemoryRouter>
        <CircleShareSheet open onOpenChange={onOpenChange} uid="me" />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Add a note" }));
    fireEvent.change(screen.getByLabelText("Note"), {
      target: { value: "Retry me" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Share with Block" }));

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    // Never closed; state preserved for the retry.
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Note")).toHaveValue("Retry me");
    expect(
      screen.getByRole("button", { name: "Share with Block" })
    ).toBeInTheDocument();
  });
});

describe("a restricted account (S4e)", () => {
  afterEach(() => {
    restriction.isRestricted = false;
  });

  it("holds the share and says why", () => {
    restriction.isRestricted = true;
    const hook = hookValue({ circles: [summary("c1", "Squad", true)] });
    mockUseGoalSpaces.mockReturnValue(hook);
    renderSheet();
    expect(screen.getByText("Your account is restricted")).toBeInTheDocument();
    const share = screen.getByRole("button", { name: "Share with Squad" });
    expect(share).toBeDisabled();
    fireEvent.click(share);
    expect(hook.publishEvent).not.toHaveBeenCalled();
  });
});

/* The word filter as a session that has used it holds it: loaded, so the
   sheet draws on its first render (useWordFilter covers the wait). */
beforeAll(async () => {
  await loadWordFilter();
});
