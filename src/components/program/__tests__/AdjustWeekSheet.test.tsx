/**
 * AdjustWeekSheet: what it offers, and what each answer saves.
 *
 * The list leads with "Something hurts", "I'm ill" and "I'm tired" (D2),
 * then "My week is crowded" (D1). It offers no "Keep the plan as is" row:
 * dismissing the sheet already means "no change".
 */
import type { ComponentProps } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  act,
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import AdjustWeekSheet from "../AdjustWeekSheet";
import { getEasedWeekKey, setEasedWeekKey } from "@/lib/easeWeekNudgeMarkers";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { PAUSE_SAFETY, type RunPause } from "@/lib/runPause";
import type {
  PauseOutcome,
  ProgramOutcome,
} from "@/features/program/programOutcome";

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const emitted = vi.fn();
vi.mock("@/lib/analyticsClient", () => ({
  emit: (...args: unknown[]) => emitted(...args),
}));

const UID = "athlete-1";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
});

function crowdedProps() {
  return {
    hasRace: true,
    crowdedWeek: { isDone: () => false, returning: false },
    weekSchedule: [],
    applyCrowdedWeek: vi.fn(async (): Promise<ProgramOutcome> => ({
      status: "applied",
    })),
    revertCrowdedWeek: vi.fn(async (): Promise<ProgramOutcome> => ({
      status: "applied",
    })),
    changeRunPause: vi.fn(async (): Promise<PauseOutcome> => ({
      status: "applied",
      saved: "eased",
    })),
  };
}

function setup() {
  const applyEaseWeek = vi.fn(async () => 0);
  render(
    <AdjustWeekSheet
      unit="km"
      open
      onClose={vi.fn()}
      runDays={RUN_DAYS}
      {...crowdedProps()}
      applyEaseWeek={applyEaseWeek}
      revertEaseWeek={vi.fn(async () => ({ ok: true }))}
      uid={UID}
    />
  );
  return { applyEaseWeek };
}

describe("AdjustWeekSheet — intent list", () => {
  it("leads with what hurts, being ill and being tired, then a crowded week", () => {
    setup();
    expect(
      screen
        .getAllByRole("button")
        .map((b) => b.textContent)
        .filter((t) => t && t.length > 5)
    ).toEqual([
      "Something hurtsEasy runs only, or no runs for now",
      "I’m illShort, easy runs, or none until you’re better",
      "I’m tiredSwap faster runs to easy pace this week",
      "My week is crowdedKeep the runs that fit",
    ]);
  });

  it("no longer offers the no-op 'Keep the plan as is' row", () => {
    setup();
    expect(screen.queryByText(/Keep the plan as is/i)).toBeNull();
    expect(screen.queryByText(/No changes/i)).toBeNull();
  });

  it("I’m tired goes on to the easier week's preview", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /I’m tired/ }));
    expect(screen.getByText(/Easier week preview/)).toBeInTheDocument();
  });
});

const RUN_DAYS = [
  {
    id: "rd-1",
    dayIndex: 2,
    templateId: "tempo_40",
    type: "tempo",
    status: "planned",
    date: "2999-01-02",
  },
  {
    id: "rd-2",
    dayIndex: 4,
    templateId: "6x1k",
    type: "intervals",
    status: "planned",
    date: "2999-01-04",
  },
] as never;

function openEaser(props: {
  applyEaseWeek?: (
    swaps: ReadonlyArray<{ key: string | number; toTemplateId: string }>
  ) => Promise<number | null>;
  revertEaseWeek?: () => Promise<{ ok: boolean; message?: string }>;
  easedThisWeek?: boolean;
  onClose?: () => void;
}) {
  render(
    <AdjustWeekSheet
      unit="km"
      open
      onClose={props.onClose ?? vi.fn()}
      runDays={RUN_DAYS}
      {...crowdedProps()}
      applyEaseWeek={props.applyEaseWeek ?? vi.fn(async () => 2)}
      revertEaseWeek={props.revertEaseWeek ?? vi.fn(async () => ({ ok: true }))}
      easedThisWeek={props.easedThisWeek}
      uid={UID}
    />
  );
}

/**
 * Applying an easier week is ONE command, and the count is the server's.
 *
 * Two shapes preceded this. First an unawaited `for (const s of swaps)
 * overrideRunDay(...)` — N promises into the void, "3 runs eased to easy
 * runs this week." rendered before a single write returned, and a rejected
 * swap surfacing its own error a beat later so the athlete got both
 * messages and no way to know which was true. Then the awaited loop: the
 * count became honest, but a half-eased week was still reachable and the
 * originals still lived only in a React array.
 *
 * What these pin now is that the copy reports what the SERVER changed
 * rather than what was asked for — the two differ whenever a day has been
 * completed, skipped, or turned into a race since the week was planned
 * against a cached copy.
 */
describe("AdjustWeekSheet — applying an easier week reports the truth", () => {
  function tapEase() {
    fireEvent.click(screen.getByRole("button", { name: /I’m tired/ }));
    fireEvent.click(screen.getByRole("button", { name: /Ease this week/ }));
  }

  it("sends every planned swap as a single command", async () => {
    const applyEaseWeek = vi.fn(async () => 2);
    openEaser({ applyEaseWeek });
    tapEase();

    await vi.waitFor(() => expect(applyEaseWeek).toHaveBeenCalledTimes(1));
    // One transaction for the week, not one per day: a partially-eased
    // week is what atomicity is here to make unreachable.
    expect(applyEaseWeek).toHaveBeenCalledWith([
      expect.objectContaining({ key: "rd-1" }),
      expect.objectContaining({ key: "rd-2" }),
    ]);
  });

  it("reports the server's count, not the number requested", async () => {
    // Two swaps sent, the server changed one (the other day moved on).
    const applyEaseWeek = vi.fn(async () => 1);
    openEaser({ applyEaseWeek });
    tapEase();

    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "1 run eased this week.",
        // The fast path back is still offered — see the undo tests for the
        // durable one.
        expect.objectContaining({
          action: expect.objectContaining({ label: "Undo" }),
        })
      )
    );
  });

  it("waits for the command before claiming anything", async () => {
    // Deferred so an unawaited call would reach the toast with the command
    // still in flight — the shape of the original bug.
    let resolve!: (v: number) => void;
    const applyEaseWeek = vi.fn(
      () => new Promise<number>((res) => (resolve = res))
    );
    openEaser({ applyEaseWeek });
    tapEase();

    await vi.waitFor(() => expect(applyEaseWeek).toHaveBeenCalled());
    const { toast } = await import("@/lib/toast");
    expect(toast.success).not.toHaveBeenCalled();
    resolve(2);
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("says so — and claims nothing — when the command fails", async () => {
    const applyEaseWeek = vi.fn(async () => null);
    openEaser({ applyEaseWeek });
    tapEase();

    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("does not report success when the server changed nothing", async () => {
    // The server refuses an ease that would change nothing, so a 0 here
    // means a stale week rather than a silent success.
    const applyEaseWeek = vi.fn(async () => 0);
    openEaser({ applyEaseWeek });
    tapEase();

    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("AdjustWeekSheet — pending changes", () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  it("shows saving progress and prevents navigating to another adjustment", async () => {
    const request = deferred<number | null>();
    const applyEaseWeek = vi.fn(() => request.promise);
    const onClose = vi.fn();
    openEaser({ applyEaseWeek, onClose });
    fireEvent.click(screen.getByRole("button", { name: /I’m tired/ }));
    fireEvent.click(screen.getByRole("button", { name: /Ease this week/ }));
    expect(screen.getByRole("status")).toHaveTextContent("Saving changes…");
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Ease this week/ }));
    expect(applyEaseWeek).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => request.resolve(null));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "Back" })).toBeEnabled();
    expect(
      screen.getByRole("button", { name: /Ease this week/ })
    ).toBeEnabled();
  });

  it("blocks other adjustments during Undo and releases them on refusal", async () => {
    const request = deferred<{ ok: boolean }>();
    openEaser({ easedThisWeek: true, revertEaseWeek: () => request.promise });
    fireEvent.click(screen.getByRole("button", { name: /Undo easier week/ }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Restoring your week…"
    );
    expect(
      screen.getByRole("button", { name: /My week is crowded/ })
    ).toBeDisabled();
    expect(screen.queryByRole("button", { name: /I’m tired/ })).toBeNull();
    await act(async () => request.resolve({ ok: false }));
    expect(
      screen.getByRole("button", { name: /My week is crowded/ })
    ).toBeEnabled();
  });

  it("does not repeat Undo through an older toast callback while restoring", async () => {
    const request = deferred<{ ok: boolean }>();
    const revertEaseWeek = vi.fn(() => request.promise);
    openEaser({ revertEaseWeek });
    fireEvent.click(screen.getByRole("button", { name: /I’m tired/ }));
    fireEvent.click(screen.getByRole("button", { name: /Ease this week/ }));
    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
    const options = (toast.success as ReturnType<typeof vi.fn>).mock
      .calls[0][1];
    const undo = options.action.onClick as () => void;
    act(() => {
      undo();
      undo();
    });
    expect(revertEaseWeek).toHaveBeenCalledTimes(1);
    await act(async () => request.resolve({ ok: false }));
  });

  it("recovers from an unexpected Undo rejection and allows a retry", async () => {
    const revertEaseWeek = vi
      .fn()
      .mockRejectedValueOnce(new Error("Connection interrupted"))
      .mockResolvedValueOnce({ ok: true });
    const onClose = vi.fn();
    setEasedWeekKey(UID, localWeekKey(new Date()));
    openEaser({ easedThisWeek: true, revertEaseWeek, onClose });
    fireEvent.click(screen.getByRole("button", { name: /Undo easier week/ }));
    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn’t undo the easier week. Try again."
      )
    );
    expect(getEasedWeekKey(UID)).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Undo easier week/ })
      ).toBeEnabled()
    );
    fireEvent.click(screen.getByRole("button", { name: /Undo easier week/ }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(revertEaseWeek).toHaveBeenCalledTimes(2);
  });
});

/**
 * The path back — and how long it lasts.
 *
 * An easier week is a REDUCTION, and the evidence handoff requires that
 * reducing work "give a bounded path back". The first version of that was
 * an 8-second toast holding a React array, because the server's
 * `overrideRunDay` reducer overwrites `templateId` as well as
 * `userOverride` and nothing on the day remembered what it had been. So an
 * athlete who felt better on Tuesday had no route back at all.
 *
 * The snapshot now lives on the programme document, which is what lets the
 * sheet offer Undo for the whole week. These pin the affordance and its
 * gate: it must appear when — and only when — a snapshot exists for the
 * week the athlete is actually in.
 */
describe("AdjustWeekSheet — undoing an easier week", () => {
  it("offers a durable Undo when this week is already eased", () => {
    openEaser({ easedThisWeek: true });
    expect(
      screen.getByRole("button", { name: /Undo easier week/ })
    ).toBeInTheDocument();
    expect(screen.getByText(/This week is already eased/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /I’m tired/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /My week is crowded/ }));
    expect(
      screen.getByText("How many runs fit this week?")
    ).toBeInTheDocument();
  });

  it("offers nothing when this week has not been eased", () => {
    // The gate matters more than the affordance: an Undo shown for a week
    // with no snapshot is a button whose only outcome is a refusal.
    openEaser({ easedThisWeek: false });
    expect(
      screen.queryByRole("button", { name: /Undo easier week/ })
    ).toBeNull();
    expect(screen.queryByText(/already eased/)).toBeNull();
  });

  it("restores the week through the server snapshot", async () => {
    const revertEaseWeek = vi.fn(async () => ({ ok: true }));
    openEaser({ easedThisWeek: true, revertEaseWeek });

    fireEvent.click(screen.getByRole("button", { name: /Undo easier week/ }));
    await vi.waitFor(() => expect(revertEaseWeek).toHaveBeenCalledTimes(1));

    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Easier week undone. This week is back to plan."
      )
    );
  });

  it("says so when the restore fails", async () => {
    const revertEaseWeek = vi.fn(async () => ({ ok: false }));
    openEaser({ easedThisWeek: true, revertEaseWeek });

    fireEvent.click(screen.getByRole("button", { name: /Undo easier week/ }));
    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn’t undo the easier week.")
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("records the eased week only once the ease COMMITS", async () => {
    /* A6 keeps a marker for the week an ease was applied in, so the
       following week can ask "did the quality come back?".

       The sheet writes it itself. It used to be an optional callback from
       the caller, and the sheet's other mount (SettingsRunPlan) passed
       none — so easing from Settings recorded nothing and the bounce line
       never appeared for those users at all. */
    openEaser({ applyEaseWeek: vi.fn(async () => null) });
    fireEvent.click(screen.getByRole("button", { name: /I’m tired/ }));
    fireEvent.click(screen.getByRole("button", { name: /Ease this week/ }));
    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(getEasedWeekKey(UID)).toBeNull();

    cleanup();
    openEaser({ applyEaseWeek: vi.fn(async () => 2) });
    fireEvent.click(screen.getByRole("button", { name: /I’m tired/ }));
    fireEvent.click(screen.getByRole("button", { name: /Ease this week/ }));
    await vi.waitFor(() =>
      expect(getEasedWeekKey(UID)).toBe(localWeekKey(new Date()))
    );
  });

  it("forgets the eased week on undo, but only once the restore lands", async () => {
    /* Left standing through an undo, the marker makes next week's bounce
       line report recovering from a reduction the athlete cancelled and
       never ran. Gated on success for the same reason the success toast
       is: a failed restore leaves the week eased, so the marker is still
       true. */
    setEasedWeekKey(UID, localWeekKey(new Date()));
    openEaser({
      easedThisWeek: true,
      revertEaseWeek: vi.fn(async () => ({ ok: false })),
    });
    fireEvent.click(screen.getByRole("button", { name: /Undo easier week/ }));
    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(getEasedWeekKey(UID)).toBe(localWeekKey(new Date()));

    cleanup();
    openEaser({
      easedThisWeek: true,
      revertEaseWeek: vi.fn(async () => ({ ok: true })),
    });
    fireEvent.click(screen.getByRole("button", { name: /Undo easier week/ }));
    await vi.waitFor(() => expect(getEasedWeekKey(UID)).toBeNull());
  });

  it("shows the server's sentence when the undo is REFUSED, not a generic error", async () => {
    /* The ordering rule declines with a next step ("Undo the deload week
       first…"). Reporting that as "Couldn't undo the easier week" would hide
       the only information that makes the refusal actionable — the same
       dishonest-copy failure this whole feature exists to remove. */
    const revertEaseWeek = vi.fn(async () => ({
      ok: false,
      message: "Undo the deload week first, then the easier week.",
    }));
    openEaser({ easedThisWeek: true, revertEaseWeek });
    fireEvent.click(screen.getByRole("button", { name: /Undo easier week/ }));

    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Undo the deload week first, then the easier week."
      )
    );
  });

  it("falls back to the generic error when the server gave no sentence", async () => {
    const revertEaseWeek = vi.fn(async () => ({ ok: false }));
    openEaser({ easedThisWeek: true, revertEaseWeek });
    fireEvent.click(screen.getByRole("button", { name: /Undo easier week/ }));

    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn’t undo the easier week.")
    );
  });

  it("the toast's Undo takes the same route as the row", async () => {
    // Both affordances must land on the snapshot restore. The toast one
    // previously replayed swaps in reverse from memory, which is why it
    // could not survive a reload — pinning them to one path is the point.
    const revertEaseWeek = vi.fn(async () => ({ ok: true }));
    openEaser({ revertEaseWeek });
    fireEvent.click(screen.getByRole("button", { name: /I’m tired/ }));
    fireEvent.click(screen.getByRole("button", { name: /Ease this week/ }));

    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
    const opts = (toast.success as ReturnType<typeof vi.fn>).mock.calls[0][1];
    (opts.action.onClick as () => void)();

    await vi.waitFor(() => expect(revertEaseWeek).toHaveBeenCalledTimes(1));
  });
});

describe("AdjustWeekSheet — preview safety", () => {
  function previewProps() {
    return {
      open: true,
      onClose: vi.fn(),
      runDays: RUN_DAYS,
      ...crowdedProps(),
      applyEaseWeek: vi.fn(async () => 2),
      revertEaseWeek: vi.fn(async () => ({ ok: true })),
      uid: UID,
    };
  }

  it("opens Undo instead of an impossible ease preview from a stale nudge", () => {
    const props = previewProps();
    render(
      <AdjustWeekSheet
        unit="km"
        {...props}
        easedThisWeek
        initialIntent="easier"
      />
    );
    expect(
      screen.getByRole("button", { name: "Undo easier week" })
    ).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Ease this week" })).toBeNull();
    expect(props.applyEaseWeek).not.toHaveBeenCalled();
  });

  it("withdraws the ease preview if another client has already eased the week", () => {
    const props = previewProps();
    const { rerender } = render(<AdjustWeekSheet unit="km" {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /I’m tired/ }));
    expect(
      screen.getByRole("button", { name: "Ease this week" })
    ).toBeEnabled();
    rerender(<AdjustWeekSheet unit="km" {...props} easedThisWeek />);
    expect(screen.queryByRole("button", { name: "Ease this week" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Undo easier week" })
    ).toBeEnabled();
    expect(props.applyEaseWeek).not.toHaveBeenCalled();
  });

  it("submits only the runs shown in the preview after a plan refresh", async () => {
    const props = previewProps();
    const originalDays = RUN_DAYS as unknown as Array<{
      id: string;
      dayIndex: number;
      templateId: string;
      type: string;
      status: string;
      date: string;
    }>;
    const { rerender } = render(<AdjustWeekSheet unit="km" {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /I’m tired/ }));
    const updatedDays = [
      ...originalDays,
      { ...originalDays[0], id: "unseen-run", dayIndex: 6, date: "2999-01-06" },
    ];
    rerender(
      <AdjustWeekSheet unit="km" {...props} runDays={updatedDays as never} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Ease this week" }));
    await vi.waitFor(() =>
      expect(props.applyEaseWeek).toHaveBeenCalledTimes(1)
    );
    expect(props.applyEaseWeek).toHaveBeenCalledWith([
      expect.objectContaining({ key: "rd-1" }),
      expect.objectContaining({ key: "rd-2" }),
    ]);
  });
});

/* Run20 (5): in the weeks after run-walk a new runner's runs are held to
   the minutes the running has built to, and easing one keeps to them. */
describe("AdjustWeekSheet — a new runner's week", () => {
  it("eases to the easy run the week's minutes allow", async () => {
    const applyEaseWeek = vi.fn(async () => 1);
    const weekKey = localWeekKey(new Date());
    render(
      <AdjustWeekSheet
        unit="km"
        open
        onClose={vi.fn()}
        runDays={[
          {
            id: "rd-q",
            dayIndex: new Date().getDay(),
            date: localDateString(),
            weekKey,
            templateId: "8x400",
            type: "intervals",
            completed: false,
            status: "planned",
          },
        ]}
        {...crowdedProps()}
        applyEaseWeek={applyEaseWeek}
        revertEaseWeek={vi.fn(async () => ({ ok: true }))}
        uid={UID}
        // The six weeks ended as this week began: the first week after.
        newRunnerUntil={weekKey}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /I’m tired/ }));
    fireEvent.click(screen.getByRole("button", { name: /Ease this week/ }));
    await vi.waitFor(() =>
      expect(applyEaseWeek).toHaveBeenCalledWith([
        expect.objectContaining({ key: "rd-q", toTemplateId: "easy_20" }),
      ])
    );
  });
});

/* Eng1 calls 16 and 17 (owner, 28 November 2026): every plan with runs can
   take an easier week, and it keeps a long run. */
describe("AdjustWeekSheet — a plan with no race date, and its long run", () => {
  const today = localDateString();
  const week = [
    {
      id: "q",
      dayIndex: 2,
      templateId: "tempo_30",
      date: today,
      completed: false,
    },
    {
      id: "l",
      dayIndex: 6,
      templateId: "long_12k",
      date: today,
      completed: false,
    },
  ] as never;

  // D1: a week is crowded with or without a race. It was a race plan's
  // alone while it re-planned the race.
  it("offers the easier week and the crowded one, with no race to name", () => {
    render(
      <AdjustWeekSheet
        unit="km"
        open
        onClose={vi.fn()}
        runDays={week}
        {...crowdedProps()}
        hasRace={false}
        applyEaseWeek={vi.fn(async () => 2)}
        revertEaseWeek={vi.fn(async () => ({ ok: true }))}
        uid={UID}
      />
    );
    expect(
      screen.getByRole("button", { name: /My week is crowded/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /I’m tired/ })
    ).toBeInTheDocument();
    expect(screen.getByText("This only shapes the week.")).toBeInTheDocument();
    expect(screen.queryByText(/Your race date stays put/)).toBeNull();
  });

  it("previews the long run a rung under the highest, and the tempo easy", () => {
    render(
      <AdjustWeekSheet
        unit="km"
        open
        onClose={vi.fn()}
        runDays={week}
        {...crowdedProps()}
        hasRace={false}
        heldLong={{ km: 12 }}
        applyEaseWeek={vi.fn(async () => 2)}
        revertEaseWeek={vi.fn(async () => ({ ok: true }))}
        uid={UID}
        initialIntent="easier"
      />
    );
    expect(screen.getByText("Long 10K")).toBeInTheDocument();
    expect(screen.getByText("Easy 30")).toBeInTheDocument();
  });
});

/* D1: "My week is crowded" asks how many runs fit and takes the rest out.
   It re-planned the race from today, which gave back the same week. */
describe("AdjustWeekSheet: a crowded week", () => {
  const run = (
    id: string,
    date: string,
    templateId: string,
    over: Partial<ScheduledRunDay> = {}
  ): ScheduledRunDay =>
    ({
      id,
      date,
      templateId,
      dayIndex: 0,
      status: "planned",
      ...over,
    }) as ScheduledRunDay;
  // Tuesday 1 January 2999 to Sunday the 6th.
  const WEEK = [
    run("tue", "2999-01-01", "easy_30"),
    run("wed", "2999-01-02", "tempo_40"),
    run("fri", "2999-01-04", "easy_30"),
    run("sun", "2999-01-06", "long_16k"),
  ];

  function open(over: Record<string, unknown> = {}, runDays = WEEK) {
    const props = { ...crowdedProps(), onClose: vi.fn(), ...over };
    render(
      <AdjustWeekSheet
        unit="km"
        open
        runDays={runDays}
        applyEaseWeek={vi.fn(async () => 0)}
        revertEaseWeek={vi.fn(async () => ({ ok: true }))}
        uid={UID}
        {...props}
      />
    );
    return props;
  }
  const toCrowded = () =>
    fireEvent.click(screen.getByRole("button", { name: /My week is crowded/ }));

  it("asks how many fit, 1 up to one fewer than are left", () => {
    open();
    toCrowded();
    expect(
      screen
        .getAllByRole("button", { name: /^\d runs?$/ })
        .map((b) => b.textContent)
    ).toEqual(["1 run", "2 runs", "3 runs"]);
    expect(screen.queryByRole("button", { name: "Save my week" })).toBeNull();
  });

  it("shows the week it would leave, saves it, and offers the way back", async () => {
    const props = open();
    toCrowded();
    fireEvent.click(screen.getByRole("button", { name: "2 runs" }));
    expect(
      screen.getByText("Kept: long run, tempo. Not this week: two easy runs.")
    ).toBeInTheDocument();
    expect(screen.getAllByText("Not this week")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Save my week" }));
    await vi.waitFor(() =>
      expect(props.applyCrowdedWeek).toHaveBeenCalledWith(["tue", "fri"])
    );
    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Two runs taken out of this week.",
        expect.objectContaining({
          action: expect.objectContaining({ label: "Undo" }),
        })
      )
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("says when the two hard runs kept meet, and leaves the move to them", () => {
    const beside = [
      WEEK[0],
      { ...WEEK[1], date: "2999-01-05", type: "tempo" },
      { ...WEEK[3], type: "long" },
    ].map((rd) => ({ ...rd, weekKey: "2998-12-31" })) as ScheduledRunDay[];
    open(
      {},
      beside.map((rd) => ({
        ...rd,
        dayIndex: new Date(`${rd.date}T12:00:00`).getDay(),
      }))
    );
    toCrowded();
    fireEvent.click(screen.getByRole("button", { name: "2 runs" }));
    expect(
      screen.getByText(
        /Saturday’s run is the day before your long run\. \w+ is free if you want to move it\./
      )
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "1 run" }));
    expect(screen.queryByText(/is free if you want to move it/)).toBeNull();
  });

  it("counts a run missed earlier in the week among the runs taken out", async () => {
    const props = open({}, [
      run("past", "2020-01-01", "easy_30"),
      ...WEEK.slice(1),
    ]);
    toCrowded();
    fireEvent.click(screen.getByRole("button", { name: "2 runs" }));
    expect(
      screen.getByText(/run wasn’t done, so it comes out too/)
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Save my week" }));
    await vi.waitFor(() =>
      expect(props.applyCrowdedWeek).toHaveBeenCalledWith(["fri", "past"])
    );
    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Two runs taken out of this week.",
        expect.anything()
      )
    );
  });

  it("the toast's Undo takes the newest undo, on the week as it is now", async () => {
    const props = { ...crowdedProps(), onClose: vi.fn() };
    const sheet = (revertCrowdedWeek = props.revertCrowdedWeek) => (
      <AdjustWeekSheet
        unit="km"
        open
        runDays={WEEK}
        applyEaseWeek={vi.fn(async () => 0)}
        revertEaseWeek={vi.fn(async () => ({ ok: true }))}
        uid={UID}
        {...props}
        revertCrowdedWeek={revertCrowdedWeek}
      />
    );
    const { rerender } = render(sheet());
    toCrowded();
    fireEvent.click(screen.getByRole("button", { name: "3 runs" }));
    fireEvent.click(screen.getByRole("button", { name: "Save my week" }));
    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
    const opts = (toast.success as ReturnType<typeof vi.fn>).mock.calls[0][1];
    // The plan has been read again since the toast was made.
    const later = vi.fn(async (): Promise<ProgramOutcome> => ({
      status: "applied",
    }));
    rerender(sheet(later));
    (opts.action.onClick as () => void)();
    await vi.waitFor(() => expect(later).toHaveBeenCalledTimes(1));
    expect(props.revertCrowdedWeek).not.toHaveBeenCalled();
  });

  it("says nothing and stays open when the save is refused", async () => {
    // The writer says why.
    const props = open({
      applyCrowdedWeek: vi.fn(async () => ({
        status: "declined",
        reason: "This week has ended.",
      })),
    });
    toCrowded();
    fireEvent.click(screen.getByRole("button", { name: "1 run" }));
    fireEvent.click(screen.getByRole("button", { name: "Save my week" }));
    await vi.waitFor(() =>
      expect(props.applyCrowdedWeek).toHaveBeenCalledTimes(1)
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Back" })).toBeEnabled()
    );
    const { toast } = await import("@/lib/toast");
    expect(toast.success).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("is not offered in race week, back from a long break, or with one run left", () => {
    const gone = () =>
      expect(
        screen.queryByRole("button", { name: /My week is crowded/ })
      ).toBeNull();
    open({}, [...WEEK.slice(0, 3), run("race", "2999-01-06", "half_race")]);
    gone();
    cleanup();
    open({ crowdedWeek: { isDone: () => false, returning: true } });
    gone();
    cleanup();
    open({}, WEEK.slice(0, 1));
    gone();
  });

  it("puts the runs back while any is out of the week", async () => {
    const props = open(
      {},
      WEEK.map((rd) =>
        rd.id === "tue"
          ? { ...rd, status: "skipped", skipReason: "crowded" }
          : rd
      ) as ScheduledRunDay[]
    );
    expect(screen.getByText("One run out of this week")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Put the run back" }));
    await vi.waitFor(() =>
      expect(props.revertCrowdedWeek).toHaveBeenCalledTimes(1)
    );
    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Your runs are back in the week."
      )
    );
  });
});

/**
 * D2: "Something hurts" and "I'm ill". Each answer says what the plan does
 * before it is saved; the lines about who to see stand on both screens; and
 * analytics never hears which it was.
 */
describe("AdjustWeekSheet — something hurts, or ill", () => {
  const TODAY = localDateString();
  const lastWeek = localWeekKey(new Date(Date.now() - 7 * 86_400_000));
  const pauseOf = (kind: RunPause["kind"], over: Partial<RunPause> = {}) => ({
    kind,
    since: TODAY,
    askedWeek: localWeekKey(new Date()),
    ...over,
  });

  function openPause(
    pause: RunPause | null = null,
    changeRunPause = vi.fn(async (): Promise<PauseOutcome> => ({
      status: "applied",
      saved: "eased",
    })),
    easedThisWeek = false,
    more: Partial<ComponentProps<typeof AdjustWeekSheet>> = {}
  ) {
    const onClose = vi.fn();
    render(
      <AdjustWeekSheet
        unit="km"
        open
        onClose={onClose}
        runDays={RUN_DAYS}
        {...crowdedProps()}
        pause={pause}
        changeRunPause={changeRunPause}
        applyEaseWeek={vi.fn(async () => 2)}
        revertEaseWeek={vi.fn(async () => ({ ok: true }))}
        easedThisWeek={easedThisWeek}
        uid={UID}
        {...more}
      />
    );
    return { onClose, changeRunPause };
  }
  const tap = (name: string | RegExp) =>
    fireEvent.click(screen.getByRole("button", { name }));
  const safetyShown = (reason: keyof typeof PAUSE_SAFETY = "hurts") => {
    for (const line of PAUSE_SAFETY[reason])
      expect(screen.getByText(line)).toBeInTheDocument();
  };

  it.each([
    [/Something hurts/, /Easy running is fine/, "sore"],
    [/Something hurts/, /It hurts to run/, "stopped"],
    [/I’m ill/, /A cold, nothing more/, "cold"],
    [/I’m ill/, /Fever, chest symptoms/, "ill"],
  ] as const)("%s, %s saves one answer", async (row, answer, kind) => {
    const { changeRunPause, onClose } = openPause();
    tap(row);
    safetyShown(kind === "ill" || kind === "cold" ? "ill" : "hurts");
    // Nothing is saved by looking, or by picking.
    expect(screen.queryByRole("button", { name: "Change my runs" })).toBeNull();
    tap(answer);
    expect(changeRunPause).not.toHaveBeenCalled();
    tap("Change my runs");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(changeRunPause).toHaveBeenCalledExactlyOnceWith({
      kind: "pause",
      pause: kind,
    });
  });

  it("tells analytics nothing: not that something hurts, nor that it is better", async () => {
    const { onClose } = openPause();
    tap(/Something hurts/);
    tap(/It hurts to run/);
    tap("Change my runs");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    cleanup();
    const second = openPause(pauseOf("ill"));
    tap("Better");
    await waitFor(() => expect(second.onClose).toHaveBeenCalled());
    expect(emitted).not.toHaveBeenCalled();
  });

  it("sends the same for a sheet closed with nothing changed", () => {
    // Train says the sheet was opened. A close that sent an event of its own
    // left an open with nothing after it to mean one of these answers.
    const { onClose } = openPause();
    tap("Close sheet");
    expect(onClose).toHaveBeenCalled();
    expect(emitted).not.toHaveBeenCalled();
  });

  it("stays open, and says nothing worked, when the writer refuses", async () => {
    const { changeRunPause, onClose } = openPause(
      null,
      vi.fn(async (): Promise<PauseOutcome> => ({
        status: "declined",
        reason: "x",
      }))
    );
    tap(/I’m ill/);
    tap(/A cold/);
    tap("Change my runs");
    await waitFor(() => expect(changeRunPause).toHaveBeenCalled());
    const { toast } = await import("@/lib/toast");
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("says the week is back as it was, on the line over Better and after it", async () => {
    openPause(
      pauseOf("ill"),
      vi.fn(async (): Promise<PauseOutcome> => ({
        status: "applied",
        saved: "takenBack",
      })),
      false,
      { takesBack: true }
    );
    expect(
      screen.getByText("Better puts this week back as it was.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/starts with an easy run/)).toBeNull();
    tap("Better");
    const { toast } = await import("@/lib/toast");
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("This week is back as it was.")
    );
  });

  it("opens on the illness answers when the race's sheet sends someone here", () => {
    openPause(null, undefined, false, { askedReason: "ill" });
    expect(
      screen.getByRole("button", { name: /Fever, chest symptoms/ })
    ).toBeInTheDocument();
    tap("Back");
    expect(
      screen.getByRole("button", { name: /Something hurts/ })
    ).toBeInTheDocument();
  });

  it("shows what the plan is doing, and only the ways on from it", () => {
    openPause(pauseOf("stopped"), undefined, true);
    expect(screen.getByText("Your runs are off")).toBeInTheDocument();
    expect(
      screen.getByText("Running comes back when you say so.")
    ).toBeInTheDocument();
    safetyShown();
    // Easing or cutting a week of no runs, or undoing one, has no meaning.
    expect(screen.queryByRole("button", { name: /tired|crowded/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Better" })).toBeInTheDocument();
    // The week it was said in, there is nothing to answer yet.
    expect(screen.queryByRole("button", { name: "Not yet" })).toBeNull();
  });

  it("asks the Monday after: Better, The same or Worse, with easy runs on", async () => {
    const { changeRunPause } = openPause(
      pauseOf("sore", { askedWeek: lastWeek })
    );
    expect(screen.getByText("How is it?")).toBeInTheDocument();
    tap("Worse");
    // Worse is the answer that is not already so.
    expect(
      screen.queryByRole("button", { name: /Easy running is fine/ })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: /It hurts to run/ })
    ).toBeInTheDocument();
    tap("Back");
    tap("The same");
    await waitFor(() =>
      expect(changeRunPause).toHaveBeenCalledWith({ kind: "same" })
    );
  });

  it("asks about a bone injury once, three weeks in, and waits for their word", async () => {
    const since = localDateString(new Date(Date.now() - 22 * 86_400_000));
    const { changeRunPause, onClose } = openPause(
      pauseOf("stopped", { since, askedWeek: lastWeek })
    );
    tap("Yes");
    await waitFor(() =>
      expect(changeRunPause).toHaveBeenCalledWith({ kind: "same", bone: true })
    );
    // There is more to read once it is answered.
    expect(onClose).not.toHaveBeenCalled();
    cleanup();

    const told = openPause(pauseOf("stopped", { since, bone: true }));
    expect(
      screen.getByText("Start running again when they say so.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Better" })).toBeNull();
    // The next answer is whether they have been told they can run, with a way
    // to say not yet, and a mistaken yes is its own small link.
    expect(
      screen.getByText("Has your doctor or physio said you can run?")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not yet" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "I don’t have a bone injury" })
    ).toBeInTheDocument();
    tap("Yes");
    await waitFor(() =>
      expect(told.changeRunPause).toHaveBeenCalledWith({
        kind: "pause",
        pause: "ladder",
      })
    );
  });
});
