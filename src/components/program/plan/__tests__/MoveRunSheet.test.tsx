import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import MoveRunSheet from "../MoveRunSheet";
import { canUndoMove } from "@/lib/runMoveUndo";
import { runDaysAfterMove } from "@/lib/runReschedule";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import type { ScheduleDay } from "@/lib/scheduleUtils";

vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({
    children,
    title,
    onBack,
  }: {
    children: ReactNode;
    title: string;
    onBack: () => void;
  }) => (
    <div role="dialog" aria-label={title}>
      <button onClick={onBack}>Browser Back</button>
      {children}
    </div>
  ),
}));
vi.mock("@/components/ui/ConfirmDialog", () => ({
  ConfirmDialog: ({
    open,
    title,
    onConfirm,
    onCancel,
  }: {
    open: boolean;
    title: string;
    onConfirm: () => void;
    onCancel: () => void;
  }) =>
    open ? (
      <div role="alertdialog" aria-label={title}>
        <button onClick={onConfirm}>Discard change</button>
        <button onClick={onCancel}>Keep editing</button>
      </div>
    ) : null,
}));

const run = {
  id: "tempo",
  dayIndex: 4,
  date: "2026-10-29",
  weekKey: "2026-10-26",
  templateId: "tempo_30",
  type: "tempo",
  status: "planned",
  completed: false,
} as ScheduledRunDay;
const layout: ScheduleDay[] = Array.from({ length: 7 }, (_, day) => ({
  day,
  type: day === 5 ? "lift" : "rest",
}));
function setup(overrides: Record<string, unknown> = {}) {
  const onMove = vi.fn().mockResolvedValue({ status: "applied" });
  const onCarry = vi.fn().mockResolvedValue({ status: "applied" });
  const onClose = vi.fn();
  const onResult = vi.fn();
  const props = {
    runs: [run],
    allRuns: [run],
    savedRuns: [],
    weekSchedule: layout,
    todayKey: "2026-10-28",
    unit: "km" as const,
    nextLiftName: "Lower A",
    blocked: false,
    doneIds: new Set<string>(),
    longRunOffer: null,
    onCarry,
    onMove,
    onClose,
    onResult,
    ...overrides,
  };
  const view = render(<MoveRunSheet {...props} />);
  return { ...view, props, onMove, onCarry, onClose, onResult };
}
function chooseSaturday() {
  fireEvent.click(screen.getByRole("radio", { name: /Sat 31 Oct/ }));
  fireEvent.click(screen.getByRole("button", { name: "Review change" }));
}

describe("run move review", () => {
  it("swaps with a run still to do, and says where that one goes (D4)", async () => {
    const easy = {
      ...run,
      id: "easy",
      dayIndex: 6,
      date: "2026-10-31",
      templateId: "easy_30",
      type: "easy",
    } as ScheduledRunDay;
    const { onMove, onResult } = setup({ allRuns: [run, easy], days: [] });
    expect(
      screen.getByText("Swap with Saturday’s easy run")
    ).toBeInTheDocument();
    chooseSaturday();
    expect(
      screen.getByText("Saturday’s easy run moves to Thu 29 Oct.")
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirm change" }));
    });
    expect(onMove).toHaveBeenCalledWith("tempo", 6, expect.anything());
    const receipt = onResult.mock.calls[0][2];
    expect(
      canUndoMove(receipt, {
        todayKey: "2026-10-28",
        runs: runDaysAfterMove([run, easy], run, 6, layout, easy)!,
        layout,
        logged: [],
      })
    ).toBe(true);
  });

  it("does not swap with a run already done", () => {
    const done = { ...run, id: "done", dayIndex: 6, date: "2026-10-31" };
    setup({ allRuns: [run, done], doneIds: new Set(["done"]) });
    expect(screen.getByRole("radio", { name: /Sat 31 Oct/ })).toBeDisabled();
    expect(screen.getByText("A run is already here")).toBeInTheDocument();
  });

  it("offers Sunday's long run tomorrow (D4)", async () => {
    const long = {
      ...run,
      id: "long",
      dayIndex: 0,
      date: "2026-11-01",
      templateId: "long_12k",
      type: "long",
    } as ScheduledRunDay;
    const { onMove, onCarry, onResult } = setup({
      days: [],
      runs: [long],
      allRuns: [long],
      todayKey: "2026-11-01",
      weekSchedule: [{ day: 1, type: "run" }],
      longRunOffer: {
        run: long,
        when: "tomorrow",
        comesOut: null,
        lighter: [],
        alreadyRun: false,
      },
      mondayLift: "Monday’s lift stays: Full Body A, which works your legs.",
    });
    const lift = "Monday’s lift stays: Full Body A, which works your legs.";
    expect(screen.getByText(lift)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Tomorrow, Mon 2 Nov/ }));
    fireEvent.click(screen.getByRole("button", { name: "Review change" }));
    expect(
      screen.getByText(
        "Monday’s own run comes out, and next week’s other runs are lighter."
      )
    ).toBeInTheDocument();
    // Named before the person agrees, in place of the line on the next lift.
    expect(screen.getByText(lift)).toBeInTheDocument();
    expect(screen.queryByText(/Your next lift stays/)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirm change" }));
    });
    expect(onCarry).toHaveBeenCalledWith("long");
    expect(onMove).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith(
      { status: "applied" },
      "Long 12K moved to Mon 2 Nov"
    );
  });

  it("names the goal's own day for a goal run on your own (Run9)", () => {
    const race = {
      ...run,
      id: "race",
      dayIndex: 6,
      date: "2026-10-31",
      templateId: "5k_race",
      type: "race",
    } as ScheduledRunDay;
    const { unmount } = setup({ allRuns: [run, race] });
    expect(screen.getByText("Race day stays on its date")).toBeInTheDocument();
    expect(screen.getByText("After this week’s race")).toBeInTheDocument();
    unmount();
    setup({ allRuns: [run, race], goalDay: "Your 5K" });
    expect(screen.getByText("Your 5K stays on its date")).toBeInTheDocument();
    expect(screen.getByText("After your 5K")).toBeInTheDocument();
  });

  it("names a long run in the runner's unit", () => {
    const long = {
      ...run,
      id: "long",
      templateId: "long_12k",
      type: "long",
    } as ScheduledRunDay;
    setup({ runs: [long], allRuns: [long], unit: "mi" });
    expect(screen.getByText("Long 7.5 mi")).toBeInTheDocument();
    expect(screen.queryByText(/12K/)).not.toBeInTheDocument();
  });

  it("asks before a dirty editor closes through Browser Back, including after Review", () => {
    const view = setup();
    chooseSaturday();
    fireEvent.click(screen.getByRole("button", { name: "Edit destination" }));
    fireEvent.click(screen.getByRole("button", { name: "Browser Back" }));
    expect(
      screen.getByRole("alertdialog", { name: "Discard this change?" })
    ).toBeInTheDocument();
    expect(view.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByRole("radio", { name: /Sat 31 Oct/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Browser Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard change" }));
    expect(view.onClose).toHaveBeenCalledOnce();
    expect(view.onMove).not.toHaveBeenCalled();
  });

  it("never writes from selection, review or cancellation", () => {
    const { onMove, onClose } = setup();
    chooseSaturday();
    expect(
      screen.getByRole("dialog", { name: "Review change" })
    ).toBeInTheDocument();
    expect(onMove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep current week" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onMove).not.toHaveBeenCalled();
  });

  it("retains the destination when returning to edit and focuses the step", () => {
    setup();
    chooseSaturday();
    expect(
      screen.getByRole("heading", { name: "Review selected run change" })
    ).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Edit destination" }));
    expect(screen.getByRole("radio", { name: /Sat 31 Oct/ })).toBeChecked();
    expect(
      screen.getByRole("heading", { name: "Choose a run and destination" })
    ).toHaveFocus();
  });

  it("passes the reviewed source/evidence and distinguishes queued from applied", async () => {
    const onMove = vi.fn().mockResolvedValue({ status: "queued" });
    const { onResult, onClose } = setup({ onMove });
    chooseSaturday();
    fireEvent.click(screen.getByRole("button", { name: "Confirm change" }));
    await waitFor(() =>
      expect(onResult).toHaveBeenCalledWith(
        { status: "queued" },
        expect.stringContaining("Sat 31 Oct")
      )
    );
    expect(onMove).toHaveBeenCalledWith("tempo", 6, {
      sourceSignature: expect.any(String),
      todayKey: "2026-10-28",
      completionEvidence: expect.any(String),
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps the draft after a refusal and does not announce success", async () => {
    const onMove = vi
      .fn()
      .mockResolvedValue({ status: "declined", reason: "stale" });
    const { onResult, onClose } = setup({ onMove });
    chooseSaturday();
    fireEvent.click(screen.getByRole("button", { name: "Confirm change" }));
    await screen.findByRole("alert");
    expect(onResult).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "Review change" })
    ).toBeInTheDocument();
  });

  it("requires acknowledgement for a lift-day warning and invalidates changed layout", () => {
    const view = setup();
    fireEvent.click(screen.getByRole("radio", { name: /Fri 30 Oct/ }));
    fireEvent.click(screen.getByRole("button", { name: "Review change" }));
    const confirm = screen.getByRole("button", { name: "Confirm change" });
    expect(confirm).toBeDisabled();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Keep this destination" })
    );
    expect(confirm).toBeEnabled();
    view.rerender(
      <MoveRunSheet
        {...view.props}
        weekSchedule={layout.map((day) => ({ ...day, type: "rest" }))}
      />
    );
    expect(
      screen.getByRole("button", { name: "Confirm change" })
    ).toBeDisabled();
    expect(view.onMove).not.toHaveBeenCalled();
  });

  it("rejects a preview after midnight or source changes", () => {
    const view = setup();
    chooseSaturday();
    view.rerender(<MoveRunSheet {...view.props} todayKey="2026-10-29" />);
    expect(
      screen.getByRole("button", { name: "Confirm change" })
    ).toBeDisabled();
    expect(view.onMove).not.toHaveBeenCalled();
  });

  it("keeps the reviewed dates stable during its own optimistic save", async () => {
    let finish: (value: { status: "applied" }) => void = () => {};
    const onMove = vi.fn(
      () =>
        new Promise<{ status: "applied" }>((resolve) => {
          finish = resolve;
        })
    );
    const view = setup({ onMove });
    chooseSaturday();
    fireEvent.click(screen.getByRole("button", { name: "Confirm change" }));
    const optimistic = { ...run, date: "2026-10-31", dayIndex: 6 };
    view.rerender(
      <MoveRunSheet
        {...view.props}
        runs={[optimistic]}
        allRuns={[optimistic]}
      />
    );
    expect(screen.getByText("Thu 29 Oct")).toBeInTheDocument();
    expect(screen.getByText("Sat 31 Oct")).toBeInTheDocument();
    expect(
      screen.queryByText(/Your plan or session changed/)
    ).not.toBeInTheDocument();
    expect(onMove).toHaveBeenCalledOnce();
    finish({ status: "applied" });
    await waitFor(() => expect(view.onClose).toHaveBeenCalledOnce());
  });
});
