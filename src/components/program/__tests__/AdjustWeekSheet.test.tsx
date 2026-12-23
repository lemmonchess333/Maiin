/**
 * AdjustWeekSheet intent-list contract.
 *
 * Guards the Run13 chip set after the no-op "Keep the plan as is" row was
 * removed (it just dismissed the sheet — sheet dismissal already means "no
 * change", so the row led back to where you started). Pins: exactly the three
 * actionable intents render, the no-op row is gone, and an easier-intent tap
 * still advances to the preview (the removed `keep` branch didn't gate it).
 */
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
import type { ProgramOutcome } from "@/features/program/programOutcome";

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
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
  it("renders exactly the three actionable intents with distinct subtitles", () => {
    setup();
    expect(
      screen.getByRole("button", { name: /I’m not feeling 100%/ })
    ).toHaveTextContent("Take it easy while you recover");
    expect(
      screen.getByRole("button", { name: /My week is crowded/ })
    ).toHaveTextContent("Keep the runs that fit");
    expect(
      screen.getByRole("button", { name: /I need easier running/ })
    ).toHaveTextContent("Swap quality runs to easy pace");
  });

  it("no longer offers the no-op 'Keep the plan as is' row", () => {
    setup();
    expect(screen.queryByText(/Keep the plan as is/i)).toBeNull();
    expect(screen.queryByText(/No changes/i)).toBeNull();
  });

  it("an easier-intent tap still advances to the preview step", () => {
    setup();
    fireEvent.click(
      screen.getByRole("button", { name: /I’m not feeling 100%/ })
    );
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
    fireEvent.click(
      screen.getByRole("button", { name: /I need easier running/ })
    );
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
    fireEvent.click(
      screen.getByRole("button", { name: /I need easier running/ })
    );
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
    expect(
      screen.queryByRole("button", { name: /I need easier running/ })
    ).toBeNull();
    await act(async () => request.resolve({ ok: false }));
    expect(
      screen.getByRole("button", { name: /My week is crowded/ })
    ).toBeEnabled();
  });

  it("does not repeat Undo through an older toast callback while restoring", async () => {
    const request = deferred<{ ok: boolean }>();
    const revertEaseWeek = vi.fn(() => request.promise);
    openEaser({ revertEaseWeek });
    fireEvent.click(
      screen.getByRole("button", { name: /I need easier running/ })
    );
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
    expect(
      screen.queryByRole("button", { name: /I need easier running/ })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: /I’m not feeling 100%/ })
    ).toBeNull();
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
    fireEvent.click(
      screen.getByRole("button", { name: /I need easier running/ })
    );
    fireEvent.click(screen.getByRole("button", { name: /Ease this week/ }));
    const { toast } = await import("@/lib/toast");
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(getEasedWeekKey(UID)).toBeNull();

    cleanup();
    openEaser({ applyEaseWeek: vi.fn(async () => 2) });
    fireEvent.click(
      screen.getByRole("button", { name: /I need easier running/ })
    );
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
    fireEvent.click(
      screen.getByRole("button", { name: /I need easier running/ })
    );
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
    fireEvent.click(
      screen.getByRole("button", { name: /I need easier running/ })
    );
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
    fireEvent.click(
      screen.getByRole("button", { name: /I need easier running/ })
    );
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
    fireEvent.click(
      screen.getByRole("button", { name: /I need easier running/ })
    );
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
      screen.getByRole("button", { name: /I need easier running/ })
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
