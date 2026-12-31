import {
  seedFirestore,
  resetFirestore,
  readDoc,
  deferReads,
  pendingReads,
  releaseAllReads,
  resumeReads,
} from "@/test/firestoreHarness";
/* The saved screen's reminder offer reads providers this file does not
   mount; it shows on a saved screen with no share, as a workout found on
   the server on reopening has. ReminderOffer's own tests cover it. */
vi.mock("@/components/workout/ReminderOffer", () => ({
  default: () => null,
}));
/* Every save hands back a share now, as the writers' always did; the row
   that offers it is SessionShareRow's own tests' to cover. */
const shareRow = vi.hoisted(() => ({ action: undefined as unknown }));
vi.mock("@/components/workout/SessionShareRow", () => ({
  default: (props: { action: unknown }) => {
    shareRow.action = props.action;
    return null;
  },
}));
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ProgramExercise } from "@/features/program/programTypes";
import type { ComponentProps } from "react";
import type { LiftCompletionReceipt } from "@/lib/liftCompletion";
import { restoreRealTimers } from "@/test/fakeTimers";

const h = vi.hoisted(() => ({
  load: vi.fn(() => null),
  save: vi.fn(),
  clear: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  message: vi.fn(),
  dismiss: vi.fn(),
  user: null as { uid: string } | null,
  profile: null as Record<string, unknown> | null,
  authReads: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => {
    h.authReads();
    return { user: h.user, profile: h.profile };
  },
  useUidForStorageKey: () => "test",
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: {
    get currentUser() {
      return h.user;
    },
  },
}));
vi.mock("firebase/firestore");
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({}),
}));
vi.mock("@/hooks/useWorkoutDraft", async (importOriginal) => ({
  // The pure helpers (`draftLayout`) stay real.
  ...(await importOriginal<typeof import("@/hooks/useWorkoutDraft")>()),
  useWorkoutDraft: () => ({ load: h.load, save: h.save, clear: h.clear }),
  computeDraftIdentity: () => "test",
  createWorkoutCompletionId: () => "test",
}));
vi.mock("@/hooks/RemindersProvider", () => ({
  useStreakReminder: () => ({
    prefs: { enabled: false },
    loading: false,
    updatePrefs: vi.fn(),
    requestPermission: vi.fn(),
  }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: {
    error: h.error,
    success: h.success,
    message: h.message,
    dismiss: h.dismiss,
  },
}));
/* The sheet draws itself in its own suite; here, what it is handed. */
const plateSheet = vi.hoisted(() => ({
  props: null as null | { warmups?: { weight: number; reps: number }[] },
}));
vi.mock("@/components/workout/PlateCalculatorSheet", () => ({
  default: (props: { warmups?: { weight: number; reps: number }[] }) => {
    plateSheet.props = props;
    return null;
  },
}));
vi.mock("@/lib/restTimerNotification", () => ({
  restNotificationDelaySeconds: () => 0,
  scheduleRestEndNotification: vi.fn(),
  cancelRestEndNotification: vi.fn(),
}));
import WorkoutSession from "../WorkoutSession";
import { WORKOUT } from "@/test/journeyScreens";
import {
  chooseSet,
  doneChip,
  logButton,
  logOutstandingSet,
  outstandingChips,
  setField,
} from "@/test/workoutScreen";

/**
 * What a writer hands back (`completeLift`): saved now, or, given the
 * queue's promise, waiting to sync. The share posts nothing.
 */
function receipt(queued?: Promise<"synced" | "failed">): LiftCompletionReceipt {
  return {
    workoutId: "programme-test",
    share: {
      uid: "test",
      type: "workout",
      source: { kind: "workout", id: "programme-test" },
      post: async () => ({ status: "declined" }),
    },
    syncStatus: queued ? "queued" : "synced",
    sync: queued ?? Promise.resolve("synced"),
  };
}

type CompleteDay = ComponentProps<typeof WorkoutSession>["onCompleteDay"];
/** A writer whose save lands at once, or (given the queue's promise)
 *  waits to sync. */
const writer = (queued?: Promise<"synced" | "failed">) =>
  vi.fn<CompleteDay>(async () => receipt(queued));

function openSession(
  onCompleteDay = writer(),
  onClose = vi.fn(),
  exercise: Partial<ProgramExercise> = {},
  extra: Partial<ComponentProps<typeof WorkoutSession>> = {}
) {
  render(
    <WorkoutSession
      {...extra}
      day={{
        dayName: "Test lift",
        dayType: "upper",
        completed: false,
        exercises: [
          {
            exerciseId: "test",
            name: "Test exercise",
            sets: 3,
            reps: 8,
            weight: 0,
            restSeconds: 0,
            ...exercise,
          } as ProgramExercise,
        ],
      }}
      dayIndex={0}
      onCompleteDay={onCompleteDay}
      onClose={onClose}
    />
  );
  return onCompleteDay;
}

/** The session's clock in the top bar WorkoutProgress <dl>: "5:02". */
function sessionClock(): string {
  return (
    screen.getByText("time", { selector: "dt" }).nextElementSibling
      ?.textContent ?? ""
  );
}

/** The session so far from WorkoutProgress <dl>: "1 of 3 sets · 800 kg lifted". */
function sessionTally(): string {
  const setsTerm = screen.getByText("sets", { selector: "dt" });
  const setsText =
    setsTerm.nextElementSibling?.querySelector(".sr-only")?.textContent ?? "";
  const dl = setsTerm.closest("dl")!;
  const terms = Array.from(dl.querySelectorAll("dt"));
  const workTerm = terms[2];
  const workVal = workTerm?.nextElementSibling?.textContent ?? "";
  return `${setsText} sets · ${workVal} ${workTerm?.textContent ?? ""}`;
}

/** The done chips that carry a new best: a trophy, described as "Best". */
const bestChips = () =>
  screen.queryAllByRole("button", { description: "Best" });

/* The finish screen and Finish's swap question are lazy chunks the
   session starts fetching as it loads. Waiting for them here keeps the
   first test to reach Finish, in any order, from racing a cold import:
   on CI one took longer than waitFor's second (unit, 5 December 2026). */
beforeAll(async () => {
  await import("@/components/workout/SessionCompleteScreen");
  await import("@/components/workout/KeepSwapSheet");
});

beforeEach(() => {
  vi.clearAllMocks();
  h.load.mockReturnValue(null);
  h.user = null;
  h.profile = null;
  h.save.mockReturnValue(true);
  resetFirestore();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

/* The E2E journeys finish a session on this screen by these names
   (src/test/journeyScreens.ts, `finishLiftViaUi`). Finished here the same
   way, so a renamed control fails in the unit suite, not in a journey. */
it("finishes a session by the names the journeys use", async () => {
  const log = openSession();
  expect(screen.getByRole("button", { name: WORKOUT.close })).toBeVisible();
  for (let set = 0; set < 3; set++)
    fireEvent.click(screen.getByRole("button", { name: WORKOUT.logSet }));
  await vi.waitFor(() =>
    expect(screen.getByRole("button", { name: WORKOUT.save })).toBeVisible()
  );
  fireEvent.click(screen.getByRole("button", { name: WORKOUT.save }));
  await vi.waitFor(() =>
    expect(screen.getByRole("button", { name: WORKOUT.done })).toBeVisible()
  );
  expect(log).toHaveBeenCalledTimes(1);
});

it("gives the session screen its heading, the day it names at the top", () => {
  // Full screen over Train, or alone from a saved routine, the session is
  // a screen of its own, and a screen reader finds it by this heading.
  openSession(writer(), vi.fn(), {}, { dayLabel: "Pull B" });
  const title = screen.getByRole("heading", { level: 1, name: "Pull B" });
  expect(title).toHaveClass("text-base", "font-bold");
  expect(screen.getAllByRole("heading", { level: 1 })).toEqual([title]);
});

describe("set completion through row controls", () => {
  it("rejects an invalid later set and keeps it editable", () => {
    openSession();
    fireEvent.change(setField("Set 2", "reps"), {
      target: { value: "-1" },
    });
    logOutstandingSet(1);
    expect(h.error).toHaveBeenCalledWith("Reps can’t be negative.");
    expect(setField("Set 2", "reps")).toBeEnabled();
  });

  it("completes a hold timed past 100 seconds (Lift4 (14))", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "plank",
      name: "Plank",
      reps: 60,
      repUnit: "seconds",
    });
    fireEvent.change(setField("Set 1", "seconds"), {
      target: { value: "120" },
    });
    logOutstandingSet(0);
    expect(h.error).not.toHaveBeenCalled();
    expect(doneChip("Set 1")).toBeInTheDocument();
    expect(setField("Set 1", "seconds")).toHaveValue(120);
  });

  /* The active set row carries the subtle purple wash and active marker;
     a done row shows its green check without the active marker. */
  it("sets apart only the set being logged, not the done ones", async () => {
    openSession();
    fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
    const activeRow = () =>
      document.querySelector<HTMLElement>('[data-set-row="1"]');
    const doneRow = () =>
      document.querySelector<HTMLElement>('[data-set-row="0"]');
    await vi.waitFor(() =>
      expect(activeRow()).toHaveAttribute("data-set-active", "true")
    );
    // Once: the tint is see-through, so a part tinted again would draw
    // darker.
    expect(activeRow()?.firstElementChild?.className).toContain(
      "bg-lifting/10"
    );
    expect(activeRow()?.innerHTML.match(/bg-lifting\/10/g)).toHaveLength(1);
    expect(doneRow()).not.toHaveAttribute("data-set-active");
    expect(doneRow()?.innerHTML).not.toContain("bg-lifting/10");
    expect(
      screen.getByRole("button", { name: "Edit completed set 1" })
    ).toBeInTheDocument();
  });

  it("completes a set on the neutral full-width button (DS4 call 1a)", () => {
    // White on dark, ink on light, as Home's and Train's Start: in purple
    // it was nearly all of the screen's colour.
    openSession();
    const complete = screen.getByRole("button", { name: /^Log set 1\b/ });
    expect(complete).toHaveClass("bg-foreground", "text-background", "w-full");
    expect(complete).not.toHaveClass("bg-primary-strong");
  });

  it("draws Previous in grey, still a tap to fill", () => {
    openSession(writer(), vi.fn(), {
      weight: 60,
      lastPerformance: { sets: 3, reps: 8, weight: 60, completed: true },
    });
    const cells = screen.getAllByRole("button", { name: /^Last time / });
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(cell.className.split(" ")).toContain("text-muted-foreground");
      expect(cell.className).not.toMatch(/text-lifting/);
    }
    fireEvent.change(setField("Set 1", "reps"), {
      target: { value: "5" },
    });
    fireEvent.click(cells[0]);
    expect(setField("Set 1", "reps")).toHaveValue(8);
  });

  it("offers undo for a valid out-of-order set", () => {
    openSession();
    logOutstandingSet(1);
    expect(doneChip("Set 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: WORKOUT.undoSet }));
    expect(doneChip("Set 2")).toBeNull();
    expect(setField("Set 2", "reps")).toBeEnabled();
  });

  /* Each move of the set in hand places the row in view: instant on the
     first render (Pol1); later ones pass no behavior, so the list's
     scroll-behavior decides, as Reduce Motion needs. */
  it("places the set in hand, instantly on arrival", async () => {
    const calls: { row: string | null; options: unknown }[] = [];
    const spy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(function (this: Element, options?: unknown) {
        if (this.hasAttribute("data-set-row")) {
          calls.push({ row: this.getAttribute("data-set-row"), options });
        }
      });
    try {
      openSession();
      expect(calls).toEqual([
        { row: "0", options: { block: "nearest", behavior: "instant" } },
      ]);
      fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
      await vi.waitFor(() =>
        expect(calls.at(-1)).toEqual({
          row: "1",
          options: { block: "nearest" },
        })
      );
    } finally {
      spy.mockRestore();
    }
  });

  /* Finish sits in the top bar by Close (owner, 2026-10-12), offered once
     a working set is done and while sets remain; under the set action it
     took a row from the list on every set after the first. */
  /* Finishing early is undone by the review's Edit workout, so it asks
     nothing first: the review is the check, and it counts the sets left
     unticked. */
  it("offers Finish in the top bar once a set is done, going to the review", async () => {
    openSession();
    const finish = () =>
      screen.queryByRole("button", { name: "Finish workout" });
    expect(finish()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
    await vi.waitFor(() => expect(finish()).toBeVisible());
    expect(finish()).toHaveTextContent("Finish");
    expect(screen.queryByRole("button", { name: "Finish early" })).toBeNull();
    fireEvent.click(finish()!);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    // The finish screen is lazy-loaded: await it when this is the first
    // test to finish a workout.
    expect(
      await screen.findByRole("heading", { name: "Review workout" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/sets? you haven’t ticked won’t be saved\./)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit workout" }));
    expect(finish()).toBeVisible();
  });

  /* The exercise's head leads the list, so another exercise scrolls its
     header to the top immediately when opened. */
  it("brings another exercise's head to the top when it opens", () => {
    const calls: { el: Element; options: unknown }[] = [];
    const spy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(function (this: Element, options?: unknown) {
        calls.push({ el: this, options });
      });
    try {
      render(
        <WorkoutSession
          day={{
            dayName: "Test lift",
            dayType: "upper",
            completed: false,
            exercises: [
              {
                exerciseId: "test",
                name: "First lift",
                sets: 2,
                reps: 8,
                weight: 0,
                restSeconds: 0,
              } as ProgramExercise,
              {
                exerciseId: "test-2",
                name: "Second lift",
                sets: 2,
                reps: 8,
                weight: 0,
                restSeconds: 0,
              } as ProgramExercise,
            ],
          }}
          dayIndex={0}
          onCompleteDay={writer()}
          onClose={vi.fn()}
        />
      );
      fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
      calls.length = 0;
      fireEvent.click(screen.getByRole("button", { name: "Second lift" }));
      const heading = screen.getByRole("heading", {
        level: 2,
        name: "Second lift",
      });
      expect(heading).toBeInTheDocument();
      expect(
        calls.some(
          (call) =>
            call.el.contains(heading) &&
            JSON.stringify(call.options) ===
              JSON.stringify({ block: "start", behavior: "instant" })
        )
      ).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps completed exercises in the draft until the workout is saved", async () => {
    const log = openSession();
    // Cursor remains at set 1; completing set 3 must not finish the exercise.
    logOutstandingSet(2);
    expect(log).not.toHaveBeenCalled();
    logOutstandingSet(1);
    expect(log).not.toHaveBeenCalled();
    logOutstandingSet(0);
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "Save workout" })).toBeVisible()
    );
    expect(log).not.toHaveBeenCalled();
  });
});

it("a supported PR appears only on its row and Undo removes it", async () => {
  h.user = { uid: "pr-user" };
  seedFirestore({
    "users/pr-user/stats/prMap": {
      map: {
        "Test exercise": {
          "1rm": null,
          "3rm": null,
          "5rm": null,
          "8rm": { weight: 60, reps: 8, date: "2026-07-01" },
          "10rm": null,
        },
      },
      sessionCounts: { "Test exercise": 5 },
      volumeBest: {},
    },
  });
  await act(async () => {
    openSession();
  });
  fireEvent.change(setField("Set 1", "weight"), {
    target: { value: "62.5" },
  });
  logOutstandingSet(0);
  expect(bestChips()).toHaveLength(1);
  expect(doneChip("Set 1")).toHaveAccessibleDescription("Best");
  expect(h.success).not.toHaveBeenCalled();
  expect(h.message).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  // Undo sits inline in the bottom bar for both normal and PR sets.
  fireEvent.click(screen.getByRole("button", { name: WORKOUT.undoSet }));
  expect(bestChips()).toHaveLength(0);
});

/** Whether `later` comes after `earlier` in the document: the order the
 *  screen draws them in, top to bottom. */
const follows = (earlier: Node, later: Node) =>
  (earlier.compareDocumentPosition(later) &
    Node.DOCUMENT_POSITION_FOLLOWING) !==
  0;

describe("the new-best moment (non-blocking header pill)", () => {
  const seedBest = (bucket: "8rm" | "3rm" = "8rm") => {
    h.user = { uid: "pr-user" };
    seedFirestore({
      "users/pr-user/stats/prMap": {
        map: {
          "Test exercise": {
            "1rm": null,
            "3rm": null,
            "5rm": null,
            "8rm": null,
            "10rm": null,
            [bucket]: {
              weight: 60,
              reps: bucket === "8rm" ? 8 : 3,
              date: "2026-07-01",
            },
          },
        },
        sessionCounts: { "Test exercise": 5 },
        volumeBest: {},
      },
    });
  };
  const liftFirstSet = (weight: string) => {
    fireEvent.change(setField("Set 1", "weight"), {
      target: { value: weight },
    });
    logOutstandingSet(0);
  };
  const spoken = () => screen.queryByText(/^New best on /);

  it("announces a new best in the top bar without blocking set inputs, with full spoken status", async () => {
    seedBest();
    await act(async () => {
      openSession();
    });
    liftFirstSet("62.5");
    const pill = screen.getByTestId("new-best-moment");
    expect(pill).toHaveTextContent("New best · Test exercise");
    expect(pill).toHaveTextContent("62.5 kg × 8");
    // The PR pill lives in the top bar, never inside the bottom rest dock.
    expect(pill.closest("[data-workout-dock]")).toBeNull();
    expect(spoken()).toHaveAttribute("role", "status");
    expect(spoken()?.textContent).toBe(
      "New best on Test exercise: 62.5 kg for 8 reps. Previous best 60 kg for 8 reps."
    );
  });

  it("sits in the top bar above the set table, docked rest timer, and bottom bar", async () => {
    seedBest();
    await act(async () => {
      openSession();
    });
    liftFirstSet("62.5");
    const pill = screen.getByTestId("new-best-moment");
    const timer = screen.getByRole("group", { name: "Rest timer" });
    const undo = screen.getByRole("button", { name: "Undo last set" });
    expect(follows(pill, timer)).toBe(true);
    expect(follows(timer, logButton())).toBe(true);
    expect(timer.closest("[data-workout-dock]")).not.toBeNull();
    // Undo stays alongside Skip rest, on the same docked clock.
    expect(undo.closest("[data-workout-dock]")).not.toBeNull();
  });

  it("keeps the active set row in view on open and as the lifter advances through the table", () => {
    const calls: { row: string | null; options: unknown }[] = [];
    const spy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(function (this: Element, options?: unknown) {
        if (this.hasAttribute("data-set-row")) {
          calls.push({
            row: this.getAttribute("data-set-row"),
            options,
          });
        }
      });
    try {
      openSession(writer(), vi.fn(), {
        weight: 60,
        lastPerformance: { sets: 3, reps: 8, weight: 60, completed: true },
      });
      // First placement snaps instantly to row 0 without visible jump.
      expect(calls[0]).toEqual({
        row: "0",
        options: { block: "nearest", behavior: "instant" },
      });
      logOutstandingSet(0);
      // Advancing to Set 2 scrolls row 1 into view smoothly ("nearest").
      expect(calls.at(-1)).toEqual({
        row: "1",
        options: { block: "nearest" },
      });
    } finally {
      spy.mockRestore();
    }
  });

  it("clears the top-bar PR pill immediately when tapped, when steppers are edited, or when a non-PR set is logged", async () => {
    seedBest();
    await act(async () => {
      openSession();
    });
    liftFirstSet("62.5");
    expect(screen.getByTestId("new-best-moment")).toBeInTheDocument();
    // Tap to dismiss
    fireEvent.click(screen.getByTestId("new-best-moment"));
    await vi.waitFor(() =>
      expect(screen.queryByTestId("new-best-moment")).toBeNull()
    );
    // Log a higher PR, then edit next set's weight -> clears pill immediately
    fireEvent.change(setField("Set 2", "weight"), {
      target: { value: "65" },
    });
    logOutstandingSet(0);
    expect(screen.getByTestId("new-best-moment")).toBeInTheDocument();
    fireEvent.change(setField("Set 3", "weight"), {
      target: { value: "55" },
    });
    await vi.waitFor(() =>
      expect(screen.queryByTestId("new-best-moment")).toBeNull()
    );
  });

  it("stays quiet for a set that did not beat the best", async () => {
    seedBest();
    await act(async () => {
      openSession();
    });
    liftFirstSet("57.5");
    // Anchored: the set really completed, it just set no best.
    expect(
      screen.getByRole("button", { name: "Edit completed set 1" })
    ).toBeInTheDocument();
    expect(screen.queryByTestId("new-best-moment")).toBeNull();
    expect(spoken()).toBeNull();
  });

  it("stays quiet for a first set at a new rep range that is not a best", async () => {
    // The only record is a heavy triple; 8 reps at 50 kg is the first
    // 8-rep set, below the best: the finish screen lists it as a first,
    // not as a new best, and so does not the workout screen.
    seedBest("3rm");
    await act(async () => {
      openSession();
    });
    liftFirstSet("50");
    expect(
      screen.getByRole("button", { name: "Edit completed set 1" })
    ).toBeInTheDocument();
    expect(screen.queryByTestId("new-best-moment")).toBeNull();
  });

  it("goes when the set is undone via the inline Undo button, with the record it announced", async () => {
    seedBest();
    await act(async () => {
      openSession();
    });
    liftFirstSet("62.5");
    expect(screen.getByTestId("new-best-moment")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: WORKOUT.undoSet }));
    expect(spoken()).toBeNull();
    expect(outstandingChips()).toHaveLength(3);
    expect(bestChips()).toHaveLength(0);
    await vi.waitFor(() =>
      expect(screen.queryByTestId("new-best-moment")).toBeNull()
    );
  });

  it("goes when that set is corrected, since the figure it named changed", async () => {
    seedBest();
    await act(async () => {
      openSession();
    });
    liftFirstSet("62.5");
    expect(screen.getByTestId("new-best-moment")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Edit completed set 1" })
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Weight (kg)" }), {
      target: { value: "57.5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(spoken()).toBeNull();
    await vi.waitFor(() =>
      expect(screen.queryByTestId("new-best-moment")).toBeNull()
    );
  });

  it("goes by itself after 3.5 seconds, while Undo stays for the rest", async () => {
    seedBest();
    await act(async () => {
      openSession();
    });
    // Advance only the timeouts, as the correction test below does:
    // faking animation frames strands Motion's frame loop.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    liftFirstSet("62.5");
    expect(
      screen.getByRole("button", { name: "Undo last set" })
    ).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTime(3600));
    expect(spoken()).toBeNull();
    expect(
      screen.getByRole("button", { name: "Undo last set" })
    ).toBeInTheDocument();
    // It went at 4 seconds, and Log widened under the thumb about to press
    // it. It goes with the rest now, or 4 seconds in with none running.
    await act(async () => vi.advanceTimersByTime(5000));
    expect(
      screen.getByRole("button", { name: "Undo last set" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip rest" }));
    await act(async () => vi.advanceTimersByTime(4100));
    vi.useRealTimers();
    expect(screen.queryByRole("button", { name: "Undo last set" })).toBeNull();
    await vi.waitFor(() =>
      expect(screen.queryByTestId("new-best-moment")).toBeNull()
    );
  });

  it("keeps Undo and the saved row on the clock after the rest reaches zero", async () => {
    await act(async () => {
      openSession();
    });
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "Date",
      ],
    });
    liftFirstSet("62.5");
    // Past any rest the plan gives.
    await act(async () => vi.advanceTimersByTime(400_000));
    expect(
      screen.getByRole("button", { name: "Reset rest" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: WORKOUT.undoSet })
    ).toBeInTheDocument();
    await restoreRealTimers();
  });

  it("finishes with the best from before the workout, however many steps it took", async () => {
    seedBest();
    await act(async () => {
      openSession();
    });
    const lift = (set: number, weight: string) => {
      fireEvent.change(setField(`Set ${set}`, "weight"), {
        target: { value: weight },
      });
      logOutstandingSet(0);
    };
    lift(1, "62.5");
    lift(2, "65");
    expect(
      screen.getAllByTestId("new-best-moment").map((pill) => pill.textContent)
    ).toContainEqual(expect.stringContaining("65 kg × 8"));
    // The last set finishes the workout, where the full New bests card waits.
    lift(3, "67.5");
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "Save workout" })).toBeVisible()
    );
    const bests = screen
      .getByRole("heading", { name: /New bests/ })
      .closest("section")!;
    expect(bests).toHaveTextContent("67.5 kg × 8");
    expect(bests).toHaveTextContent("Was 60 kg × 8");
    expect(bests).not.toHaveTextContent("Was 65 kg × 8");
  });
});

it("rebuilds corrected records from full history without dropping an older valid record", async () => {
  h.user = { uid: "pr-user" };
  const path = "users/pr-user/stats/prMap";
  seedFirestore({
    [path]: {
      invalidated: true,
      revision: 3,
      map: {},
      sessionCounts: {},
      volumeBest: {},
    },
    ...Object.fromEntries(
      Array.from({ length: 55 }, (_, i) => [
        `users/pr-user/workouts/history-${i}`,
        {
          date: i < 5 ? `2025-01-0${i + 1}` : "2026-07-01",
          exercises: [
            {
              exerciseName: i < 5 ? "Test exercise" : "Other exercise",
              sets: [{ weightKg: i < 5 ? 120 : 80, reps: 8 }],
            },
          ],
        },
      ])
    ),
  });
  await act(async () => {
    openSession();
  });
  fireEvent.change(setField("Set 1", "weight"), {
    target: { value: "125" },
  });
  logOutstandingSet(0);
  expect(bestChips()).toHaveLength(1);
  expect(doneChip("Set 1")).toHaveAccessibleDescription("Best");
  for (let i = 0; i < 2; i++) logOutstandingSet(0);
  fireEvent.click(await screen.findByRole("button", { name: "Save workout" }));
  await vi.waitFor(() => expect(readDoc(path)?.invalidated).toBe(false));
  expect(readDoc(path)).toMatchObject({
    revision: 4,
    map: {
      "Test exercise": { "8rm": { weight: 125 } },
      "Other exercise": { "8rm": { weight: 80 } },
    },
  });
});

it("a workout saved offline leaves the records for the next session to rebuild", async () => {
  // G4-10: the records waited for the queued save to sync, in a closure
  // that dies with the app. Closed first, the map stayed complete without
  // this session, and the next one celebrated a "best" below a lift
  // already logged. A transaction cannot run offline anyway.
  h.user = { uid: "pr-user" };
  const path = "users/pr-user/stats/prMap";
  const stored = {
    "Test exercise": {
      "1rm": null,
      "3rm": null,
      "5rm": null,
      "8rm": { weight: 60, reps: 8, date: "2026-07-01" },
      "10rm": null,
    },
  };
  seedFirestore({
    [path]: {
      revision: 3,
      map: stored,
      sessionCounts: { "Test exercise": 5 },
      volumeBest: {},
    },
  });
  await act(async () => {
    // A sync that never comes while the app is open.
    openSession(writer(new Promise<"synced" | "failed">(() => {})));
  });
  fireEvent.change(setField("Set 1", "weight"), {
    target: { value: "70" },
  });
  for (let i = 0; i < 3; i++) logOutstandingSet(0);
  fireEvent.click(await screen.findByRole("button", { name: "Save workout" }));
  await vi.waitFor(() =>
    expect(readDoc(path)).toMatchObject({ invalidated: true, revision: 4 })
  );
  // Left for the rebuild, which reads the queued workout too.
  expect(readDoc(path)?.map).toEqual(stored);
});

it("a workout still being sent says so, and saves its records once it lands", async () => {
  // Saved on this phone with the server slow to answer (`sending`): the
  // finished session is up, and its records wait for the answer rather
  // than being marked stale, as a workout finished offline marks them.
  h.user = { uid: "pr-user" };
  const path = "users/pr-user/stats/prMap";
  seedFirestore({
    [path]: { revision: 3, map: {}, sessionCounts: {}, volumeBest: {} },
  });
  let settle!: (outcome: "synced" | "failed") => void;
  const sync = new Promise<"synced" | "failed">((resolve) => {
    settle = resolve;
  });
  await act(async () => {
    openSession(
      vi.fn<CompleteDay>(async () => ({ ...receipt(sync), sending: true }))
    );
  });
  for (let i = 0; i < 3; i++) logOutstandingSet(0);
  fireEvent.click(await screen.findByRole("button", { name: "Save workout" }));
  await vi.waitFor(() =>
    expect(screen.getByText("Saved on this phone · syncing")).toBeVisible()
  );
  expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
  expect(readDoc(path)).toMatchObject({ revision: 3 });
  await act(async () => settle("synced"));
  expect(screen.getByText("Saved")).toBeVisible();
  await vi.waitFor(() =>
    expect(readDoc(path)).toMatchObject({
      invalidated: false,
      revision: 4,
      sessionCounts: { "Test exercise": 1 },
    })
  );
});

it("dates a session's records by the day it started, as its workout is", async () => {
  // G4-51: records were dated as each set was logged and the workout by
  // the day it started (Lift3), so a best set at 00:05 in a session begun
  // at 23:40 sat on a day with no workout.
  h.user = { uid: "pr-user" };
  const path = "users/pr-user/stats/prMap";
  seedFirestore({
    [path]: {
      revision: 3,
      map: {
        "Test exercise": {
          "1rm": null,
          "3rm": null,
          "5rm": null,
          "8rm": { weight: 60, reps: 8, date: "2026-07-01" },
          "10rm": null,
        },
      },
      sessionCounts: { "Test exercise": 5 },
      volumeBest: {},
    },
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 19, 23, 40));
  await act(async () => {
    openSession();
  });
  vi.setSystemTime(new Date(2026, 9, 20, 0, 5));
  fireEvent.change(setField("Set 1", "weight"), {
    target: { value: "70" },
  });
  for (let i = 0; i < 3; i++) logOutstandingSet(0);
  fireEvent.click(await screen.findByRole("button", { name: "Save workout" }));
  await vi.waitFor(() => expect(readDoc(path)?.revision).toBe(4));
  const saved = readDoc(path) as {
    map: Record<string, Record<string, { date: string } | null>>;
    volumeBest: Record<string, { date: string }>;
  };
  expect(saved.map["Test exercise"]["8rm"]?.date).toBe("2026-10-19");
  expect(saved.volumeBest["Test exercise"].date).toBe("2026-10-19");
});

it("an open session cannot replace records invalidated by a newer correction", async () => {
  h.user = { uid: "pr-user" };
  const path = "users/pr-user/stats/prMap";
  seedFirestore({
    [path]: {
      revision: 3,
      map: {
        "Test exercise": { "8rm": { weight: 60, reps: 8, date: "2026-07-01" } },
      },
      sessionCounts: { "Test exercise": 5 },
      volumeBest: {},
    },
  });
  await act(async () => {
    openSession();
  });
  seedFirestore({ [path]: { revision: 4, invalidated: true, map: {} } });
  for (let i = 0; i < 3; i++) logOutstandingSet(0);
  fireEvent.click(await screen.findByRole("button", { name: "Save workout" }));
  await vi.waitFor(() => expect(readDoc(path)?.revision).toBe(5));
  expect(readDoc(path)).toMatchObject({ invalidated: true, map: {} });
});

describe("workout save acknowledgement", () => {
  it("acknowledges only the awaited save and retains the draft on failure", async () => {
    let resolveSave: (() => void) | undefined;
    const complete = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(
        () =>
          new Promise<LiftCompletionReceipt>((resolve) => {
            resolveSave = () => resolve(receipt());
          })
      );
    const close = vi.fn();
    openSession(complete, close);
    for (let i = 0; i < 3; i++) logOutstandingSet(0);
    await vi.waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save workout" })
      ).toBeInTheDocument()
    );
    expect(
      screen.getByRole("heading", { name: "Review workout" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
    await vi.waitFor(() => expect(h.error).toHaveBeenCalled());
    expect(
      screen.getByRole("heading", { name: "Review workout" })
    ).toBeInTheDocument();
    expect(h.clear).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(h.success).not.toHaveBeenCalledWith("Workout saved");
    fireEvent.click(screen.getByRole("button", { name: "Retry sync" }));
    fireEvent.click(screen.getByRole("button", { name: "Retry sync" }));
    expect(complete).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("heading", { name: "Review workout" })
    ).toBeInTheDocument();
    expect(h.success).not.toHaveBeenCalledWith("Workout saved");
    await act(async () => {
      resolveSave!();
    });
    expect(h.success).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: / done$/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(close).toHaveBeenCalledOnce();
    expect(h.clear).toHaveBeenCalledOnce();
    expect(complete.mock.calls[0][1].completionId).toBe(
      complete.mock.calls[1][1].completionId
    );
  });
});

async function finishAndSave(
  complete = writer(),
  extra: Partial<ComponentProps<typeof WorkoutSession>> = {}
) {
  openSession(complete, vi.fn(), {}, extra);
  for (let i = 0; i < 3; i++) {
    logOutstandingSet(0);
  }
  await vi.waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Save workout" })
    ).toBeInTheDocument()
  );
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
}

it("hands the finish screen the share the save came back with", async () => {
  shareRow.action = undefined;
  const saved = receipt();
  await finishAndSave(vi.fn<CompleteDay>(async () => saved));
  await vi.waitFor(() => expect(shareRow.action).toBe(saved.share));
});

it("opens the exact saved workout only once its save receipt arrives", async () => {
  let resolve!: (saved: LiftCompletionReceipt) => void;
  const pending = new Promise<LiftCompletionReceipt>((done) => {
    resolve = done;
  });
  const viewWorkout = vi.fn();
  await finishAndSave(
    vi.fn<CompleteDay>(() => pending),
    {
      onViewWorkout: viewWorkout,
    }
  );
  expect(screen.queryByRole("button", { name: "View workout" })).toBeNull();
  await act(async () => {
    resolve({ ...receipt(), workoutId: "routine-saved-record" });
  });
  fireEvent.click(await screen.findByRole("button", { name: "View workout" }));
  expect(viewWorkout).toHaveBeenCalledExactlyOnceWith("routine-saved-record");
});

it("can open a locally queued workout and removes the action if sync fails", async () => {
  let settle!: (outcome: "synced" | "failed") => void;
  const pending = new Promise<"synced" | "failed">((done) => {
    settle = done;
  });
  const viewWorkout = vi.fn();
  await finishAndSave(writer(pending), { onViewWorkout: viewWorkout });
  fireEvent.click(await screen.findByRole("button", { name: "View workout" }));
  expect(viewWorkout).toHaveBeenCalledExactlyOnceWith("programme-test");
  await act(async () => settle("failed"));
  expect(screen.queryByRole("button", { name: "View workout" })).toBeNull();
  expect(screen.getByRole("button", { name: "Retry sync" })).toBeEnabled();
});

it("keeps the recovery draft while queued, then clears it only when synced", async () => {
  let settle!: (outcome: "synced" | "failed") => void;
  const sync = new Promise<"synced" | "failed">((resolve) => {
    settle = resolve;
  });
  await finishAndSave(writer(sync));
  await vi.waitFor(() =>
    expect(screen.getByText("Waiting to sync")).toBeVisible()
  );
  expect(screen.getByRole("heading", { name: / done$/ })).toBeInTheDocument();
  expect(h.clear).not.toHaveBeenCalled();
  expect(h.save).toHaveBeenCalledWith(
    expect.objectContaining({ completionPending: true, completionId: "test" })
  );
  await act(async () => settle("synced"));
  expect(screen.getByText("Saved")).toBeVisible();
  expect(screen.getByRole("heading", { name: / done$/ })).toBeInTheDocument();
  expect(h.clear).toHaveBeenCalledWith("test");
});

it("a reconnect rejection keeps the session and retries the same completion", async () => {
  let settle!: (outcome: "synced" | "failed") => void;
  const sync = new Promise<"synced" | "failed">((resolve) => {
    settle = resolve;
  });
  const complete = vi
    .fn()
    .mockResolvedValueOnce(receipt(sync))
    .mockResolvedValueOnce(receipt());
  await finishAndSave(complete);
  await vi.waitFor(() =>
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument()
  );
  await act(async () => settle("failed"));
  // The screen fades in from opacity 0, so its first frame has to run
  // before anything on it is visible. "Waiting to sync" above waits the
  // same way.
  await vi.waitFor(() =>
    expect(
      screen.getByText("Needs attention · your session is here to retry")
    ).toBeVisible()
  );
  expect(
    screen.getByRole("heading", { name: "Review workout" })
  ).toBeInTheDocument();
  expect(h.clear).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry sync" }));
  await vi.waitFor(() => expect(screen.getByText("Saved")).toBeVisible());
  expect(complete.mock.calls[0][1]).toEqual(complete.mock.calls[1][1]);
});

it("never reports an offline save when recovery storage refuses the write", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  h.save.mockReturnValue(false);
  const complete = vi.fn();
  await finishAndSave(complete);
  await vi.waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Retry sync" })
    ).toBeInTheDocument()
  );
  expect(complete).not.toHaveBeenCalled();
  expect(h.clear).not.toHaveBeenCalled();
  expect(
    screen.getByRole("heading", { name: "Review workout" })
  ).toBeInTheDocument();
  expect(screen.queryByText("Waiting to sync")).not.toBeInTheDocument();
  vi.restoreAllMocks();
});

it("ignores a late completion acknowledgement after account switch", async () => {
  h.user = { uid: "outgoing-user" };
  let settle!: (outcome: "synced" | "failed") => void;
  const sync = new Promise<"synced" | "failed">((resolve) => {
    settle = resolve;
  });
  await finishAndSave(writer(sync));
  await vi.waitFor(() =>
    expect(screen.getByText("Waiting to sync")).toBeVisible()
  );
  h.user = { uid: "incoming-user" };
  await act(async () => settle("synced"));
  expect(h.clear).not.toHaveBeenCalled();
});

it("shows the previous note with its date, and reuses it only on request", async () => {
  h.user = { uid: "notes-user" };
  seedFirestore({
    "users/notes-user/workouts/previous": {
      date: "2026-09-06",
      exercises: [
        {
          exerciseId: "test",
          exerciseName: "Test exercise",
          notes: "Seat at 4",
          sets: [{ reps: 8, weightKg: 20 }],
        },
      ],
    },
  });
  await act(async () => openSession());
  expect(screen.getByText("Seat at 4")).toBeVisible();
  expect(screen.getByText(/Last note/).textContent).toContain("6 Sep 2026");
  expect(screen.getByRole("textbox", { name: "Exercise notes" })).toHaveValue(
    ""
  );
  fireEvent.click(screen.getByRole("button", { name: "Use and edit note" }));
  expect(screen.getByRole("textbox", { name: "Exercise notes" })).toHaveValue(
    "Seat at 4"
  );
  expect(screen.getByRole("textbox", { name: "Exercise notes" })).toHaveFocus();
  fireEvent.change(screen.getByRole("textbox", { name: "Exercise notes" }), {
    target: { value: "Seat at 5" },
  });
  expect(
    screen.queryByRole("button", { name: "Use and edit note" })
  ).not.toBeInTheDocument();
});

it.each([0, 20_000])(
  "keeps a sub-minute live clock positive when saving after %i ms",
  async (elapsedMs) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 28, 12));
    const complete = openSession(writer(), vi.fn(), { sets: 1 });
    vi.setSystemTime(Date.now() + elapsedMs);
    logOutstandingSet(0);
    fireEvent.click(
      await screen.findByRole("button", { name: "Save workout" })
    );
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(complete.mock.calls[0][1]?.durationMinutes).toBeCloseTo(
      Math.max(1, elapsedMs / 1000) / 60
    );
  }
);

it("keeps a sub-minute completion clock when retrying after reopening", async () => {
  h.load.mockReturnValueOnce({
    dayIndex: 0,
    dayName: "Test lift",
    identity: "test",
    completionId: "short-original",
    completionCommandId: "short-original",
    completionPending: true,
    startedAt: Date.now() - 20_000,
    elapsedSeconds: 20,
    currentExIndex: 0,
    exerciseNotes: {},
    setLogs: [[{ reps: 8, weight: 0, completed: true, type: "working" }]],
  } as never);
  const complete = writer();
  openSession(complete, vi.fn(), { sets: 1 });
  fireEvent.click(screen.getByRole("button", { name: "Retry sync" }));
  await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
  expect(complete.mock.calls[0][1]?.durationMinutes).toBeCloseTo(1 / 3);
});

it("reopens an unsynced completion with its original date and retry identity", async () => {
  const startedAt = new Date("2026-09-06T12:00:00").getTime();
  h.load.mockReturnValueOnce({
    dayIndex: 0,
    dayName: "Test lift",
    identity: "test",
    completionId: "pending-original",
    completionCommandId: "pending-original",
    completionPending: true,
    startedAt,
    elapsedSeconds: 1500,
    currentExIndex: 0,
    exerciseNotes: { 0: "Seat at 4" },
    setLogs: [[{ reps: 8, weight: 20, completed: true, type: "working" }]],
  } as never);
  const complete = writer();
  openSession(complete);
  expect(screen.queryByText("Resume workout?")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry sync" }));
  await vi.waitFor(() => expect(screen.getByText("Saved")).toBeVisible());
  expect(complete).toHaveBeenCalledWith(
    0,
    expect.objectContaining({
      completionId: "pending-original",
      startedAt,
      durationMinutes: 25,
      exerciseNotes: { 0: "Seat at 4" },
    })
  );
});

it("recognises a server-acknowledged completion after reopening instead of writing again", async () => {
  h.user = { uid: "reopened-user" };
  h.load.mockReturnValueOnce({
    dayIndex: 0,
    dayName: "Test lift",
    identity: "test",
    completionId: "landed-original",
    completionCommandId: "landed-original",
    completionPending: true,
    elapsedSeconds: 1500,
    currentExIndex: 0,
    exerciseNotes: {},
    setLogs: [[{ reps: 8, weight: 20, completed: true, type: "working" }]],
  } as never);
  seedFirestore({
    "users/reopened-user/workouts/programme-landed-original": {
      completionId: "landed-original",
      date: "2026-09-06",
      exercises: [],
    },
  });
  const complete = vi.fn();
  const viewWorkout = vi.fn();
  await act(async () =>
    openSession(complete, vi.fn(), {}, { onViewWorkout: viewWorkout })
  );
  await vi.waitFor(() => expect(screen.getByText("Saved")).toBeVisible());
  expect(complete).not.toHaveBeenCalled();
  expect(h.clear).toHaveBeenCalledWith("landed-original");
  fireEvent.click(screen.getByRole("button", { name: "View workout" }));
  expect(viewWorkout).toHaveBeenCalledExactlyOnceWith(
    "programme-landed-original"
  );
});

it("a retry that fails after the server is found to have the workout leaves it saved (App1 Q20)", async () => {
  h.user = { uid: "reopened-user" };
  h.load.mockReturnValueOnce({
    dayIndex: 0,
    dayName: "Test lift",
    identity: "test",
    completionId: "landed-original",
    completionCommandId: "landed-original",
    completionPending: true,
    elapsedSeconds: 1500,
    currentExIndex: 0,
    exerciseNotes: {},
    setLogs: [[{ reps: 8, weight: 20, completed: true, type: "working" }]],
  } as never);
  seedFirestore({
    "users/reopened-user/workouts/programme-landed-original": {
      completionId: "landed-original",
      date: "2026-09-06",
      exercises: [],
    },
  });
  // The read on reopening is held while the person taps Retry sync.
  deferReads();
  let failRetry!: (error: Error) => void;
  const complete = vi.fn<CompleteDay>(
    () =>
      new Promise<LiftCompletionReceipt>((_, reject) => {
        failRetry = reject;
      })
  );
  await act(async () => openSession(complete));
  await vi.waitFor(() =>
    expect(pendingReads()).toContain(
      "users/reopened-user/workouts/programme-landed-original"
    )
  );
  // The finish screen loads on its own (`workoutSessionColdParts`).
  fireEvent.click(
    await screen.findByRole("button", { name: "Retry sync" }, { timeout: 5000 })
  );
  await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
  // The read answers first: the server has it.
  await act(async () => {
    resumeReads();
    releaseAllReads();
  });
  await vi.waitFor(() => expect(screen.getByText("Saved")).toBeVisible());
  // Then the retry fails. It used to mark the saved screen "Needs
  // attention", under Done, with no retry on it.
  await act(async () => failRetry(new Error("offline")));
  expect(screen.getByText("Saved")).toBeVisible();
  expect(
    screen.queryByText("Needs attention · your session is here to retry")
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
  expect(h.error).not.toHaveBeenCalled();
});

describe("completed-set corrections", () => {
  it("can correct an older set after Undo expires without changing other sets", async () => {
    // Advance only Undo's timeout. Faking performance/RAF and then restoring
    // them strands Motion's shared frame loop on CI, including later tests.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    openSession();
    logOutstandingSet(0);
    fireEvent.click(screen.getByRole("button", { name: "Skip rest" }));
    await act(async () => vi.advanceTimersByTime(4100));
    vi.useRealTimers();
    await vi.waitFor(() =>
      expect(screen.queryByRole("button", { name: "Undo last set" })).toBeNull()
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Edit completed set 1" })
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Weight (kg)" }), {
      target: { value: "12.5" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Reps" }), {
      target: { value: "6" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Set 1 stays done, at its corrected figures; set 2 is untouched.
    expect(doneChip("Set 1")).toBeInTheDocument();
    expect(setField("Set 1", "weight")).toHaveValue("12.5");
    expect(setField("Set 1", "reps")).toHaveValue(6);
    expect(setField("Set 2", "reps")).toHaveValue(8);
    expect(setField("Set 2", "reps")).toBeEnabled();
  });

  it("keeps an invalid correction in the sheet and Cancel preserves the set", async () => {
    openSession();
    logOutstandingSet(0);
    fireEvent.click(
      screen.getByRole("button", { name: "Edit completed set 1" })
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Reps" }), {
      target: { value: "-2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await vi.waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Reps can’t be negative."
      )
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(doneChip("Set 1")).toBeInTheDocument();
    expect(setField("Set 1", "reps")).toHaveValue(8);
  });

  it("replaces the final progression result and saves the corrected workout", async () => {
    const complete = writer();
    const log = openSession(complete);
    for (let i = 0; i < 3; i++) logOutstandingSet(0);
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "Edit workout" })).toBeVisible()
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit workout" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Edit completed set 3" })
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Reps" }), {
      target: { value: "6" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(log).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Finish workout" }));
    fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(
      complete.mock.calls[0][1].setLogs[0].map(
        (set: { reps: number }) => set.reps
      )
    ).toEqual([8, 8, 6]);
    expect(screen.queryByRole("button", { name: "Edit workout" })).toBeNull();
  });
});

describe("WorkoutSession — the record of a hard run before it (Lift4 (14))", () => {
  async function finished(hardRunBefore?: (startedAt: number) => boolean) {
    const complete = writer();
    openSession(complete, vi.fn(), {}, hardRunBefore ? { hardRunBefore } : {});
    for (let i = 0; i < 3; i++) logOutstandingSet(0);
    fireEvent.click(
      await screen.findByRole("button", { name: "Save workout" })
    );
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    return complete.mock.calls[0][1];
  }

  it("carries a long or hard run in the day before the start to the save", async () => {
    const asked: number[] = [];
    const data = await finished((startedAt) => {
      asked.push(startedAt);
      return true;
    });
    expect(data.afterHardRun).toBe(true);
    // Asked about the session's own start.
    expect(asked[0]).toBe(data.startedAt);
  });

  it("records nothing without one", async () => {
    expect((await finished(() => false)).afterHardRun).toBeUndefined();
    cleanup();
    expect((await finished()).afterHardRun).toBeUndefined();
  });
});

describe("WorkoutSession — an accidental extra set can be removed", () => {
  /* "Add set" had no inverse, so a mis-tap left an uncompleted set the
     session counted as outstanding: finishing the three sets the programme
     prescribed still routed the lifter through "Finish early". */
  const rows = () =>
    Array.from(document.querySelectorAll<HTMLElement>("[data-set-row]"));

  /* The set type sheet is the menu each set already has; its trigger is
     the numbered badge of the set in hand. */
  it("removes the extra through the set's own menu", () => {
    openSession();
    expect(rows()).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: "Add set" }));
    expect(rows()).toHaveLength(4);

    // Open set 4's menu and remove it.
    chooseSet("Set 4");
    fireEvent.click(
      screen.getByRole("button", { name: "Set 4. Change set type" })
    );
    fireEvent.click(screen.getByRole("button", { name: /Remove set/i }));
    expect(rows()).toHaveLength(3);
  });

  it("does NOT offer removal on a prescribed set", () => {
    /* The boundary. Removing one of the three the programme asked for is a
       change to the prescription, not a correction of a mis-tap. */
    openSession();
    chooseSet("Set 3");
    fireEvent.click(
      screen.getByRole("button", { name: "Set 3. Change set type" })
    );
    expect(
      screen.getByRole("dialog", { name: "Set type" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove set/i })).toBeNull();
  });

  it("does NOT offer removal on a set that is not the last", () => {
    // Splicing from the middle renumbers every set after it and moves the
    // completion cursor under the lifter.
    openSession();
    fireEvent.click(screen.getByRole("button", { name: "Add set" }));
    chooseSet("Set 2");
    fireEvent.click(
      screen.getByRole("button", { name: "Set 2. Change set type" })
    );
    expect(
      screen.getByRole("dialog", { name: "Set type" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove set/i })).toBeNull();
  });
});

describe("WorkoutSession — a set added once the exercise is finished", () => {
  it("is the one Log is for, after Edit workout", async () => {
    // Log is for the set in hand, which was still the last one done: the
    // button named it and stayed off.
    openSession();
    for (let i = 0; i < 3; i++) logOutstandingSet(0);
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit workout" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Add set" }));
    expect(logButton()).toHaveTextContent(/^Log set 4\b/);
    expect(logButton()).toBeEnabled();
  });

  it("is the one Log is for, on an exercise opened again from the top", () => {
    render(
      <WorkoutSession
        day={{
          dayName: "Test lift",
          dayType: "upper",
          completed: false,
          exercises: ["First lift", "Second lift"].map(
            (name, i) =>
              ({
                exerciseId: `test-${i}`,
                name,
                sets: 2,
                reps: 8,
                weight: 0,
                restSeconds: 0,
              }) as ProgramExercise
          ),
        }}
        dayIndex={0}
        onCompleteDay={writer()}
        onClose={vi.fn()}
      />
    );
    logOutstandingSet(0);
    logOutstandingSet(0);
    fireEvent.click(screen.getByRole("button", { name: "First lift, done" }));
    fireEvent.click(screen.getByRole("button", { name: "Add set" }));
    expect(logButton()).toHaveTextContent(/^Log set 3\b/);
    expect(logButton()).toBeEnabled();
  });

  it("waits its turn while another set is in hand", () => {
    openSession();
    logOutstandingSet(0);
    fireEvent.click(screen.getByRole("button", { name: "Add set" }));
    expect(logButton()).toHaveTextContent(/^Log set 2\b/);
  });
});

describe("WorkoutSession — a drop set runs straight on", () => {
  const resting = () => screen.queryByRole("group", { name: "Rest timer" });
  const makeDropSet = (name: string) => {
    fireEvent.click(
      screen.getByRole("button", { name: `${name}. Change set type` })
    );
    fireEvent.click(screen.getByRole("button", { name: /^D?Drop set/ }));
  };

  it("has no rest before it, and one after it", () => {
    // "Less weight, no rest", its line in the menu says, and the timer ran
    // the exercise's whole rest in front of it.
    openSession(writer(), vi.fn(), { restSeconds: 90 });
    makeDropSet("Set 2");
    fireEvent.click(logButton());
    expect(resting()).toBeNull();
    expect(logButton()).toHaveTextContent(/^Log set 2\b/);
    fireEvent.click(logButton());
    expect(resting()).not.toBeNull();
  });
});

describe("WorkoutSession — a set's type is picked from its badge", () => {
  /* As in Hevy and MacroFactor: tap the set's badge, pick a type. Each
     type says what it does, because a W on its own told nobody why the
     row was there. */
  /* The badge is the set in hand's: the set is chosen by its chip first
     when it is not the one in hand. */
  const badge = (name: string) => {
    const label = `${name}. Change set type`;
    if (!screen.queryByRole("button", { name: label }))
      chooseSet(name.split(",")[0]);
    return screen.getByRole("button", { name: label });
  };
  /** The badge's mark: its number, or its type's letter. */
  const mark = (name: string) =>
    badge(name).querySelector("[data-set-type]")?.textContent;

  it("opens a sheet naming the set, with every type explained", () => {
    openSession();
    fireEvent.click(badge("Set 2"));
    const sheet = screen.getByRole("dialog", { name: "Set type" });
    expect(sheet).toHaveTextContent("Set 2");
    for (const name of ["Working set", "Warm-up", "Drop set", "To failure"]) {
      expect(
        screen.getByRole("button", { name: new RegExp(`^.?${name}`) })
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole("button", { name: /^.?Working set/ })
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("renumbers the sets that count when one becomes a warm-up", () => {
    openSession();
    fireEvent.click(badge("Set 1"));
    fireEvent.click(screen.getByRole("button", { name: /^W?Warm-up/ }));
    expect(mark("Warm-up 1")).toBe("W");
    expect(mark("Set 1")).toBe("1");
    expect(mark("Set 2")).toBe("2");
    expect(setField("Warm-up 1", "weight")).toBeInTheDocument();
  });

  it("marks a drop set with its letter, and keeps its number in its name", () => {
    openSession();
    fireEvent.click(badge("Set 3"));
    fireEvent.click(screen.getByRole("button", { name: /^D?Drop set/ }));
    expect(mark("Set 3, drop set")).toBe("D");
  });

  it("corrects a done set's type, and its edit names it", () => {
    openSession();
    logOutstandingSet(0);
    // A done set's type is reached through its edit.
    fireEvent.click(doneChip("Set 1")!);
    fireEvent.click(screen.getByRole("button", { name: "Change set type" }));
    fireEvent.click(screen.getByRole("button", { name: /^W?Warm-up/ }));
    expect(
      screen.getByRole("button", { name: "Edit completed warm-up 1" })
    ).toBeInTheDocument();
  });
});

describe("WorkoutSession — a done set's type can be corrected", () => {
  it("takes back a best when the set turns out to be a warm-up", async () => {
    /* A done set has fed the session's bests; a warm-up may not. */
    h.user = { uid: "pr-user" };
    seedFirestore({
      "users/pr-user/stats/prMap": {
        map: {
          "Test exercise": {
            "1rm": null,
            "3rm": null,
            "5rm": null,
            "8rm": { weight: 60, reps: 8, date: "2026-07-01" },
            "10rm": null,
          },
        },
        sessionCounts: { "Test exercise": 5 },
        volumeBest: {},
      },
    });
    await act(async () => {
      openSession();
    });
    fireEvent.change(setField("Set 1", "weight"), {
      target: { value: "62.5" },
    });
    logOutstandingSet(0);
    expect(doneChip("Set 1")).toHaveAccessibleDescription("Best");
    fireEvent.click(doneChip("Set 1")!);
    fireEvent.click(screen.getByRole("button", { name: "Change set type" }));
    fireEvent.click(screen.getByRole("button", { name: /^W?Warm-up/ }));
    expect(doneChip("Warm-up 1")).toBeInTheDocument();
    expect(bestChips()).toHaveLength(0);
  });
});

describe("WorkoutSession — Previous shows the same set last time", () => {
  /** The set in hand's "Last time" button, the set chosen first. */
  const lastTimeFor = (set: string, label: string) => {
    chooseSet(set);
    return screen.getByRole("button", {
      name: `Last time ${label}. Use it for ${set.toLowerCase()}`,
    });
  };

  it("captions each set with last session's set of the same number", async () => {
    h.user = { uid: "prev-user" };
    seedFirestore({
      "users/prev-user/workouts/last": {
        date: "2026-09-06",
        exercises: [
          {
            exerciseId: "test",
            exerciseName: "Test exercise",
            sets: [
              { reps: 8, weightKg: 60 },
              { reps: 6, weightKg: 62.5 },
              { reps: 4, weightKg: 65 },
            ],
          },
        ],
      },
    });
    await act(async () => openSession());
    for (const [set, label] of [
      ["Set 1", "60 × 8"],
      ["Set 2", "62.5 × 6"],
      ["Set 3", "65 × 4"],
    ]) {
      expect(lastTimeFor(set, label)).toBeInTheDocument();
    }
  });

  it("marks a bodyweight lift's load as added, and a set with none as BW (Pgm8 L6)", async () => {
    // "10 × 8" read as a 10 kg pull-up; the plan follows the load on the
    // belt, as Train's row does ("+10 kg").
    h.user = { uid: "prev-user" };
    seedFirestore({
      "users/prev-user/workouts/last": {
        date: "2026-09-06",
        exercises: [
          {
            exerciseId: "pull-ups",
            exerciseName: "Pull-Ups",
            sets: [
              { reps: 8, weightKg: 10, type: "working" },
              { reps: 12, weightKg: 0, type: "working" },
            ],
          },
        ],
      },
    });
    await act(async () =>
      openSession(writer(), vi.fn(), {
        exerciseId: "pull-ups",
        name: "Pull-Ups",
        weight: 10,
      })
    );
    expect(lastTimeFor("Set 1", "+10 × 8")).toBeInTheDocument();
    expect(lastTimeFor("Set 2", "BW × 12")).toBeInTheDocument();
  });

  it("fills a set from last time on a tap, until the set is done", async () => {
    h.user = { uid: "prev-user" };
    seedFirestore({
      "users/prev-user/workouts/last": {
        date: "2026-09-06",
        exercises: [
          {
            exerciseId: "test",
            exerciseName: "Test exercise",
            sets: [
              { reps: 8, weightKg: 60 },
              { reps: 6, weightKg: 62.5 },
            ],
          },
        ],
      },
    });
    await act(async () => openSession());
    const weight = setField("Set 2", "weight");
    const reps = setField("Set 2", "reps");
    fireEvent.change(weight, { target: { value: "50" } });
    fireEvent.change(reps, { target: { value: "3" } });
    expect(weight).toHaveValue("50");
    const lastTime = () =>
      screen.getByRole("button", {
        name: "Last time 62.5 × 6. Use it for set 2",
      });
    fireEvent.click(lastTime());
    expect(weight).toHaveValue("62.5");
    expect(reps).toHaveValue(6);

    // A done set is the record of what was lifted: last time no longer
    // offers to write over it, and it keeps its figures.
    logOutstandingSet(1);
    expect(doneChip("Set 2")).toBeInTheDocument();
    expect(setField("Set 2", "weight")).toHaveValue("62.5");
    expect(setField("Set 2", "reps")).toHaveValue(6);
    expect(
      screen.queryByRole("button", { name: /^Last time .*Use it for set 2$/ })
    ).toBeNull();
  });

  it("on a programme day, starts each lift from the last session in its slot", async () => {
    /* One squat in two slots: 3×5 heavy, 2×9 light. Read by the exercise,
       the heavy day opened with the light day's lighter set at 9 reps. */
    h.user = { uid: "prev-user" };
    const squat = (
      slot: string,
      sets: { reps: number; weightKg: number }[]
    ) => ({
      exercises: [{ exerciseId: "squat", exerciseName: "Barbell Squat", sets }],
      programmeCompletion: {
        context: {
          progression: {
            prescription: {
              exercises: [{ exerciseId: "squat", instanceId: slot }],
            },
          },
        },
      },
    });
    seedFirestore({
      "users/prev-user/workouts/light": {
        date: "2026-09-03",
        ...squat("light", [
          { reps: 9, weightKg: 70 },
          { reps: 9, weightKg: 65 },
        ]),
      },
      "users/prev-user/workouts/heavy": {
        date: "2026-09-01",
        ...squat("heavy", [
          { reps: 5, weightKg: 85 },
          { reps: 5, weightKg: 85 },
          { reps: 5, weightKg: 80 },
        ]),
      },
    });
    await act(async () =>
      openSession(
        writer(),
        vi.fn(),
        {
          exerciseId: "squat",
          instanceId: "heavy",
          name: "Barbell Squat",
          reps: 5,
          weight: 87.5,
        },
        {
          planLifts: [
            { exerciseId: "squat", instanceId: "heavy" },
            { exerciseId: "squat", instanceId: "light" },
          ],
        }
      )
    );
    expect(lastTimeFor("Set 2", "85 × 5")).toBeInTheDocument();
    // The plan's step for the sets lifted at 85, the lighter last set as
    // lifted: never the light day's 65 × 9.
    expect(setField("Set 2", "weight")).toHaveValue("87.5");
    expect(setField("Set 2", "reps")).toHaveValue(5);
    expect(setField("Set 3", "weight")).toHaveValue("80");
    expect(setField("Set 3", "reps")).toHaveValue(5);
  });

  it("gives a warm-up no previous figure", async () => {
    /* Captioned with a working set, every ramp row read "100 × 5" on a
       100 kg squat, and a tap loaded the top set as the first warm-up. */
    h.user = { uid: "prev-user" };
    seedFirestore({
      "users/prev-user/workouts/last": {
        date: "2026-09-06",
        exercises: [
          {
            exerciseId: "squat",
            exerciseName: "Barbell Squat",
            sets: [
              { reps: 5, weightKg: 100 },
              { reps: 5, weightKg: 100 },
              { reps: 5, weightKg: 100 },
            ],
          },
        ],
      },
    });
    await act(async () =>
      openSession(writer(), vi.fn(), {
        exerciseId: "squat",
        name: "Barbell Squat",
        weight: 100,
      })
    );
    // The working sets carry last time's figure...
    expect(lastTimeFor("Set 1", "100 × 5")).toBeInTheDocument();
    expect(setField("Warm-up 1", "weight")).toHaveValue("20");
    // ...and the three warm-ups carry none.
    for (const warmup of ["Warm-up 1", "Warm-up 2", "Warm-up 3"]) {
      const row = setField(warmup, "weight").closest<HTMLElement>(
        "[data-set-row]"
      )!;
      expect(
        within(row).getByRole("button", { name: `${warmup}. Change set type` })
      ).toBeInTheDocument();
      expect(
        within(row).queryAllByRole("button", { name: /^Last time / })
      ).toHaveLength(0);
    }
  });
});

describe("WorkoutSession — warm-ups are optional", () => {
  /* A 100 kg squat gets a three-set ramp (20, 50 and 70 kg). The ramp used
     to take the first numbers, so the first working set was "Set 4 of 6",
     and an unticked warm-up held the exercise open. */
  const squat = {
    exerciseId: "squat",
    name: "Barbell Squat",
    weight: 100,
  } satisfies Partial<ProgramExercise>;
  /** The active set row's counter within its kind: "Warm-up 1 of 3", "Set 2 of 3". */
  const inHand = () => {
    const rows = Array.from(
      document.querySelectorAll<HTMLElement>("[data-set-row]")
    );
    const active = rows.find(
      (row) => row.getAttribute("data-set-active") === "true"
    );
    if (!active) return "";
    const label = within(active)
      .getByRole("button", { name: /\. Change set type$/ })
      .getAttribute("aria-label")
      ?.split(".")[0]
      ?.split(",")[0];
    if (!label) return "";
    const kind = label.slice(0, label.indexOf(" "));
    const ofKind = rows.filter((row) =>
      (
        within(row)
          .getByRole("button", { name: /\. Change set type$/ })
          .getAttribute("aria-label") ?? ""
      ).startsWith(`${kind} `)
    );
    return `${label} of ${ofKind.length}`;
  };
  /** The sets done on the exercise in hand. */
  const doneChips = () =>
    screen.queryAllByRole("button", { name: /^Edit completed / });

  it("fills the exercise's bar from the first warm-up, while the sets count waits", async () => {
    await act(async () => {
      openSession(writer(), vi.fn(), squat);
    });
    const bar = () =>
      document.querySelector<HTMLElement>(
        '[aria-current="step"] [aria-hidden="true"] > .bg-lifting'
      )!.style.width;
    expect(bar()).toBe("0%");
    fireEvent.click(logButton());
    expect(bar()).not.toBe("0%");
    expect(document.body).toHaveTextContent(/sets0\//);
  });

  it("numbers the working sets from 1, after a lettered ramp", () => {
    openSession(writer(), vi.fn(), squat);
    expect(inHand()).toMatch(/Warm-up 1 of 3$/);
    expect(doneChips()).toHaveLength(0);
    expect(
      screen.getByRole("button", { name: /^Log warm-up 1\b/ })
    ).toBeInTheDocument();
    // The session's progress counts the sets that count.
    expect(sessionTally()).toMatch(/^0 of 3 sets · /);
    // Each set row's badge in table order.
    expect(
      Array.from(document.querySelectorAll<HTMLElement>("[data-set-row]")).map(
        (row) => row.querySelector("[data-set-type]")?.textContent
      )
    ).toEqual(["W", "W", "W", "1", "2", "3"]);
    expect(setField("Set 1", "weight")).toHaveValue("100");
    expect(setField("Warm-up 1", "weight")).toHaveValue("20");
  });

  it("moves on from a skipped ramp instead of going back to it", () => {
    openSession(writer(), vi.fn(), squat);
    // Straight to the first working set.
    logOutstandingSet(3);
    expect(
      screen.getByRole("button", { name: /^Log set 2\b/ })
    ).toBeInTheDocument();
    expect(inHand()).toMatch(/Set 2 of 3$/);
    expect(doneChips()).toHaveLength(1);
    expect(doneChip("Set 1")).toBeInTheDocument();
  });

  it("adds each working set to the header's kg lifted, and no warm-up", () => {
    // The finish screen's sum (`sessionWork`), growing set by set.
    openSession(writer(), vi.fn(), squat);
    expect(sessionTally()).toBe("0 of 3 sets · 0 kg lifted");
    logOutstandingSet(0);
    expect(sessionTally()).toBe("0 of 3 sets · 0 kg lifted");
    // Left unticked: warm-ups 2 and 3, then set 1 at 100 kg × 8.
    logOutstandingSet(2);
    expect(sessionTally()).toBe("1 of 3 sets · 800 kg lifted");
  });

  it("shows warm-up rest duration on warm-up sets and collapses completed warm-ups once working sets start", () => {
    openSession(writer(), vi.fn(), squat);
    expect(
      screen.getByRole("button", { name: "Rest timer for Barbell Squat: 0:45" })
    ).toBeInTheDocument();
    // Tick all three warm-ups in order.
    for (let i = 0; i < 3; i++) {
      logOutstandingSet(0);
    }
    // Now on Working Set 1: rest chip reflects the lift's working rest,
    // and the 3 completed warm-ups collapse into a single toggle row.
    expect(
      screen.getByRole("button", {
        name: "Rest timer for Barbell Squat: 2:30",
      })
    ).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: /3 warm-ups done/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(doneChip("Warm-up 1")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(doneChip("Warm-up 1")).toBeInTheDocument();
  });

  it("finishes the exercise when the working sets are done", async () => {
    openSession(writer(), vi.fn(), squat);
    for (let i = 0; i < 3; i++) {
      logOutstandingSet(-1);
    }
    // Three warm-ups left unticked do not hold the workout open: it is
    // the only exercise, so its last working set finishes the session.
    // The finish screen is lazy-loaded. Await it even when this is the
    // first test to finish a workout (as it is under shuffle seed 5).
    expect(
      await screen.findByRole("button", { name: "Save workout" })
    ).toBeInTheDocument();
  });
});

describe("WorkoutSession — rest timer", () => {
  /* The exercise carries a 90s rest and the profile fixes none, so every
     rest is 90s. That makes it the thing a leak would visibly overwrite. */
  // The time left reads as a clock (DS3): "1:30", not "90 s".
  const restLabel = () =>
    screen.getByRole("group", { name: "Rest timer" }).textContent ?? "";

  function startFirstRest() {
    openSession(writer(), vi.fn(), { restSeconds: 90 });
    logOutstandingSet(0);
  }

  it("rests as the plan suggests when none is fixed (Lift4 (5))", () => {
    // A 5-rep bench is a heavy main lift: 3 minutes.
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      reps: 5,
      weight: 20,
    });
    logOutstandingSet(0);
    expect(restLabel()).toContain("3:00");
  });

  /* The set the rest leads to is on the button under the rest, ready to
     log, and said once: the rest row leaves it out (22 December 2026). */
  it("names the set the rest leads to, as planned (DS4)", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      reps: 5,
      weight: 20,
    });
    logOutstandingSet(0);
    expect(restLabel()).toContain("3:00");
    expect(restLabel()).not.toContain("Next");
    expect(logButton()).toHaveAccessibleName("Log set 2 · 20 kg × 5");
  });

  it("+15 s extends the rest in progress", () => {
    startFirstRest();
    expect(restLabel()).toContain("1:30");
    fireEvent.click(screen.getByLabelText("Add 15 seconds of rest"));
    expect(restLabel()).toContain("1:45");
  });

  it("does NOT carry the extension into the next rest", () => {
    /* The reported bug. A `manualRestRef` latched on the first "+15 s" and
       made `startRest` skip re-deriving the target, so every later rest in
       the session began at 105 — a one-off extension quietly becoming a
       preference. */
    startFirstRest();
    fireEvent.click(screen.getByLabelText("Add 15 seconds of rest"));
    expect(restLabel()).toContain("1:45");

    // End this rest and complete the next set: a fresh rest, fresh target.
    fireEvent.click(screen.getByRole("button", { name: "Skip rest" }));
    logOutstandingSet(0);
    expect(restLabel()).toContain("1:30");
  });

  it("docks over the foot of the set table without shifting the rows above it", () => {
    startFirstRest();
    const timer = screen.getByRole("group", { name: "Rest timer" });
    expect(timer.closest("[data-workout-dock]")).not.toBeNull();
    expect(follows(document.querySelector("[data-set-row]")!, timer)).toBe(
      true
    );
    expect(follows(timer, logButton())).toBe(true);
  });

  it("with auto-start off, offers the rest under the sets and starts it on a tap", () => {
    h.profile = { autoRestTimer: false };
    openSession(writer(), vi.fn(), { restSeconds: 90 });
    logOutstandingSet(0);
    const start = screen.getByRole("button", { name: "Start rest timer" });
    expect(screen.queryByRole("group", { name: "Rest timer" })).toBeNull();
    // Under the sets, over the screen's button.
    expect(follows(document.querySelector("[data-set-row]")!, start)).toBe(
      true
    );
    expect(follows(start, logButton())).toBe(true);
    fireEvent.click(start);
    expect(restLabel()).toContain("1:30");
    expect(
      screen.queryByRole("button", { name: "Start rest timer" })
    ).toBeNull();
  });

  it("extends repeatedly within one rest — the counterweight", () => {
    // A fix that reset the target on every render would pass the test above
    // while making the button useless.
    startFirstRest();
    fireEvent.click(screen.getByLabelText("Add 15 seconds of rest"));
    fireEvent.click(screen.getByLabelText("Add 15 seconds of rest"));
    expect(restLabel()).toContain("2:00");
  });
});

describe("the done chip (Pol1)", () => {
  /* framer writes a mark's starting values inline as it mounts: a check
     that pops starts at 0.72. */
  const pops = (mark: HTMLElement) =>
    (mark.getAttribute("style") ?? "").includes("0.72");

  it("pops a set logged on screen, and not again on a return to its exercise", () => {
    const exercise = (exerciseId: string, name: string) =>
      ({
        exerciseId,
        name,
        sets: 3,
        reps: 8,
        weight: 0,
        restSeconds: 0,
      }) as ProgramExercise;
    render(
      <WorkoutSession
        day={{
          dayName: "Test lift",
          dayType: "upper",
          completed: false,
          exercises: [
            exercise("test", "Test exercise"),
            exercise("test-2", "Second exercise"),
          ],
        }}
        dayIndex={0}
        onCompleteDay={writer()}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByTestId("set-check-mark")).toBeNull();
    fireEvent.click(logButton());
    expect(pops(screen.getByTestId("set-check-mark"))).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Second exercise" }));
    expect(screen.queryByTestId("set-check-mark")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Test exercise\b/ }));
    expect(pops(screen.getByTestId("set-check-mark"))).toBe(false);
  });
});

describe("WorkoutSession — timers survive a locked phone", () => {
  /* Both timers derive from a wall-clock anchor, so these tests move the
     SYSTEM CLOCK forward and then fire a single interval tick. That is what
     a backgrounded WebView does: iOS freezes the timers while real time
     keeps passing, so the ticks a counter would have accumulated never
     arrive. A test that only advanced fake timers could not tell a derived
     clock from a counted one. */
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date(2026, 8, 11, 9, 0, 0));
  });
  /* Unmount and settle BEFORE handing the clock back. Faking
     `setInterval` here puts jsdom's rAF driver on the fake clock, and
     leaving mid-animation strands both jsdom's frame counter and
     motion-dom's `runNextFrame` flag — after which every entrance
     animation later in this FILE sits at `opacity: 0` and five
     completion-screen assertions fail `toBeVisible()`. Unmounting
     cancels the animation; the extra tick lets the pending frame fire on
     jsdom's own driver, which is what opens both latches. The full
     mechanism, and the five fixes that do NOT work, are recorded above
     `completeAndSave` in the Plate-Club sets group.

     Found by `--sequence.shuffle`: written order put every victim ahead
     of this block, so the file passed. */
  afterEach(async () => {
    cleanup();
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    vi.useRealTimers();
  });

  /** Jump wall time forward, then let exactly one tick repaint. */
  async function background(ms: number) {
    vi.setSystemTime(Date.now() + ms);
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
  }

  it("the workout clock counts real time, not ticks it received", async () => {
    /* The reported case: five minutes with the screen off showed 0:01 while
       the completion screen recorded 5 minutes, because the clock counted
       interval ticks and `handleFinish` read the wall-clock anchor. */
    openSession();
    await background(5 * 60_000);
    expect(sessionClock()).toMatch(/^5:0\d$/);
  });

  it("still advances second by second in the foreground", async () => {
    // The counterweight: a clock wired only to wall-clock jumps would pass
    // the test above while sitting frozen during an ordinary set.
    openSession();
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(sessionClock()).toMatch(/^0:0[23]$/);
  });

  it("ticks both displays without re-rendering the set editor or saving drafts", async () => {
    openSession(writer(), vi.fn(), { restSeconds: 90 });
    logOutstandingSet(0);
    // Let mount work settle, then observe real editor renders via its auth read.
    await act(async () => {});
    h.authReads.mockClear();
    h.save.mockClear();
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(sessionTally()).toMatch(/^1 of 3 sets · /);
    expect(sessionClock()).toBe("0:03");
    expect(screen.getByRole("group", { name: "Rest timer" })).toHaveTextContent(
      "1:27"
    );
    expect(h.authReads).not.toHaveBeenCalled();
    expect(h.save).not.toHaveBeenCalled();

    fireEvent.change(setField("Set 2", "reps"), {
      target: { value: "10" },
    });
    expect(h.authReads).toHaveBeenCalled();
    expect(h.save).not.toHaveBeenCalled();
    // setTimeout stays real in this block (only setInterval/Date are faked).
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(h.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ elapsedSeconds: 3 })
    );
  });

  it("stops paint pulses while hidden and catches up on foreground immediately", async () => {
    openSession(writer(), vi.fn(), { restSeconds: 90 });
    logOutstandingSet(0);
    await act(async () => {});
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    h.authReads.mockClear();
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(sessionClock()).toBe("0:00");
    expect(h.authReads).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(sessionClock()).toBe("1:00");
    expect(screen.getByRole("group", { name: "Rest timer" })).toHaveTextContent(
      "0:30"
    );
    hidden.mockRestore();
  });

  it("tells a screen reader when a rest starts and when it is over, not every second", async () => {
    /* The countdown is plain text and the rest's end is a buzz and a
       chime, so the start and the end are put into words. The region is
       on the page before the rest is, since one that arrives with its
       words already in it is often not read. */
    openSession(writer(), vi.fn(), { restSeconds: 90 });
    const regions = screen.getAllByRole("status");
    logOutstandingSet(0);
    await act(async () => {});
    const region = screen.getByText("Rest, 1:30").closest('[role="status"]');
    expect(regions).toContain(region);
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(region).toHaveTextContent(/^Rest, 1:30$/);
    await background(90_000);
    expect(region).toHaveTextContent(/^Rest over$/);
    // At zero the compact action resets rest. Leaving through the dial
    // takes its words away without logging or undoing a set.
    expect(
      screen.getByRole("button", { name: "Reset rest" })
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Open between sets timer/ })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "View next set" })
    );
    await vi.waitFor(() =>
      expect(screen.queryByRole("group", { name: "Rest timer" })).toBeNull()
    );
    // Clearing the announcement is passive cleanup too, after the
    // animated row has left the DOM.
    await act(async () => {});
    expect(region).toHaveTextContent(/^$/);
  });

  it("shows the rest in the page's title, and keeps counting it with the app away", async () => {
    /* The tab and the app switcher show the page's title, so a rest can
       be read from outside the app (lifting finding 7). The title keeps
       its own clock: the screen stops repainting while hidden. */
    document.title = "Tropos";
    openSession(writer(), vi.fn(), { restSeconds: 90 });
    logOutstandingSet(0);
    await act(async () => {});
    expect(document.title).toBe("1:30 rest");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(document.title).toBe("1:00 rest");
    hidden.mockReturnValue(false);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    hidden.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "Skip rest" }));
    await vi.waitFor(() =>
      expect(screen.queryByRole("group", { name: "Rest timer" })).toBeNull()
    );
    // AnimatePresence removes the row before React runs its passive
    // cleanup, which restores the title. Flush that cleanup as well.
    await act(async () => {});
    expect(document.title).toBe("Tropos");
  });

  it("does not sound a rest that ended while the app was away", async () => {
    /* It said so on the lock screen, or in the title: coming back to the
       app does not chime it a second time. */
    const { haptic } = await import("@/lib/haptic");
    openSession(writer(), vi.fn(), { restSeconds: 90 });
    logOutstandingSet(0);
    await act(async () => {});
    const region = screen.getByText("Rest, 1:30").closest('[role="status"]');
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    vi.setSystemTime(Date.now() + 95_000);
    hidden.mockReturnValue(false);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    hidden.mockRestore();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole("group", { name: "Rest timer" })).toHaveTextContent(
      "0:00"
    );
    expect(region).toHaveTextContent(/^Rest over$/);
    expect(haptic).not.toHaveBeenCalledWith("restOver");
  });

  it("re-arms the completion alert when an expired rest is extended", async () => {
    /* Extending an already-finished rest starts a fresh countdown. The
       chime flag stayed set from the first expiry, so the second one passed
       in silence — a timer running with no alert at the end of it. */
    const { haptic } = await import("@/lib/haptic");
    openSession(writer(), vi.fn(), { restSeconds: 90 });
    logOutstandingSet(0);

    // Run past the 90s target: the alert fires once.
    await background(95_000);
    const chime = "restOver";
    expect(haptic).toHaveBeenCalledWith(chime);
    (haptic as unknown as { mockClear: () => void }).mockClear();

    // Extend the expired rest, then run past the NEW target.
    fireEvent.click(screen.getByLabelText("Add 15 seconds of rest"));
    await background(20_000);
    expect(haptic).toHaveBeenCalledWith(chime);
  });
});

it("Undo followed by finishing early saves only the final completed work", async () => {
  const complete = writer();
  openSession(complete);
  for (let i = 0; i < 3; i++) logOutstandingSet(0);
  await vi.waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Edit workout" })
    ).toBeInTheDocument()
  );
  fireEvent.click(screen.getByRole("button", { name: "Edit workout" }));
  fireEvent.click(screen.getByRole("button", { name: WORKOUT.undoSet }));
  expect(complete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Finish workout" }));
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
  await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
  expect(
    complete.mock.calls[0][1].setLogs[0].filter(
      (set: { completed: boolean }) => set.completed
    )
  ).toHaveLength(2);
  expect(complete.mock.calls[0][1].prescription!.exercises[0]).toMatchObject({
    sets: 3,
    reps: 8,
    weight: 0,
  });
});

describe("a saved workout carries the sets the server's One plate scores", () => {
  /* Every badge is awarded by the server (App1 Q33): onWorkoutCreated
     scores the One plate from the workout built from the completed sets
     this command carries, and the screen awards nothing itself. Until
     then the screen scored them here too, so the seal cracked before the
     trigger's round trip; the reveal now comes from the server's record,
     on this screen if it is still open and from Home's row if not. */
  async function completeAndSave(
    exercise: Partial<ProgramExercise>,
    kg: string
  ) {
    const onCompleteDay = writer();
    await act(async () => {
      openSession(onCompleteDay, vi.fn(), exercise);
    });
    for (const n of [1, 2, 3]) {
      fireEvent.change(setField(`Set ${n}`, "weight"), {
        target: { value: kg },
      });
    }
    for (let i = 0; i < 3; i++) {
      logOutstandingSet(0);
    }
    /* Presence, not visibility — and this one is a preference, not a
       workaround. The award is what is under test; `fireEvent` does not
       care about opacity, and the file's last test ("finishing early")
       reads the same way.

       It WAS a workaround. Every entrance animation after the "timers
       survive a locked phone" group used to stall at `opacity: 0`
       forever, and the cause is worth keeping because it is two latches
       rather than one, which is why every single-point fix failed:

       1. jsdom's `browser/Window.js` starts the rAF driver with
          `setInterval` only on the 0 -> 1 transition of
          `numberOfOngoingAnimationFrameCallbacks`, and only a callback
          FIRING brings the count back down. A frame requested while
          `setInterval` is faked puts the driver on the fake clock;
          restoring real timers discards it with the count stranded
          above zero, so no later rAF can restart it.
       2. motion-dom's batcher reschedules only through `wake()`, guarded
          by `if (!runNextFrame)`. Framer had already set that flag and
          handed `processBatch` to the frame that never fired, and only
          `processBatch` clears it — closure-private, so the batcher
          stays stuck even once frames flow again.

       Measured, not read: `frameData.timestamp` sits frozen at the value
       it had when the group ended, for as long as you care to wait.

       The fix is in that group's `afterEach`: unmount, then advance the
       FAKE clock once more before handing it back. The pending frame
       then fires on jsdom's own driver — decrementing the counter, which
       clears latch 1, and running `processBatch`, which clears latch 2 —
       with nothing left to reschedule because the component is gone.
       Both latches, one hook.

       Five things that do NOT work, measured rather than reasoned about,
       so nobody spends the time again:

       - `shouldClearNativeTimers: false` — no change on any seed.
       - dropping "Date" from `toFake` — worse; the group needs it.
       - reassigning `globalThis.requestAnimationFrame` afterwards —
         motion-dom captured the original at import, so a later global is
         never consulted.
       - adding rAF to `toFake` and draining — the near-miss. It moves
         the pending frame onto VITEST's clock, so jsdom's counter never
         decrements and latch 1 stays shut.
       - sweeping `cancelAnimationFrame(1..2000)` after `useRealTimers()`
         — this one genuinely revives the driver, and the tests still
         fail, which is how the second latch was found.

       One more thing the mechanism settles: a real device waking from
       sleep cannot hit any of this. motion-dom reads `performance.now()`
       (`frameloop/sync-time.mjs`), and the monotonic clock does not
       jump — so this group's own subject is not a route to the bug its
       neighbours were working around. */
    await vi.waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save workout" })
      ).toBeInTheDocument()
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
    });
    await vi.waitFor(() => expect(onCompleteDay).toHaveBeenCalled());
    return onCompleteDay;
  }

  it("scores what the command carries: the weight on the completed sets, not the plan", async () => {
    // Prescribed 0 kg, lifted 62.5 — the logged weight is what counts.
    const cmd = await completeAndSave(
      { exerciseId: "deadlift", name: "Deadlift", weight: 0 },
      "62.5"
    );
    const sent = cmd.mock.calls[0][1] as {
      setLogs: { weight: number; completed: boolean }[][];
    };
    expect(sent.setLogs[0].every((l) => l.completed && l.weight === 62.5)).toBe(
      true
    );
  });
});

/* DS3: the screen names the day as Train does and says what comes next. */
describe("wayfinding between exercises", () => {
  function openPullDay(dayLabel?: string) {
    render(
      <WorkoutSession
        dayLabel={dayLabel}
        day={{
          dayName: "Pull — Lat Focus",
          dayType: "upper",
          completed: false,
          exercises: [
            {
              exerciseId: "pull-ups",
              name: "Pull-Ups",
              sets: 1,
              reps: 8,
              weight: 0,
              restSeconds: 0,
            } as ProgramExercise,
            {
              exerciseId: "barbell-row",
              name: "Barbell Row",
              sets: 3,
              reps: 10,
              weight: 32.5,
              restSeconds: 0,
            } as ProgramExercise,
          ],
        }}
        dayIndex={0}
        onCompleteDay={vi.fn()}
        onClose={vi.fn()}
      />
    );
  }

  it("names the day as Train names it in its week", () => {
    openPullDay("Pull B");
    expect(screen.getByText("Pull B")).toBeInTheDocument();
    expect(screen.queryByText("Pull — Lat Focus")).toBeNull();
  });

  it("names a day handed no week by its type", () => {
    openPullDay();
    expect(screen.getByText("Pull")).toBeInTheDocument();
    expect(screen.queryByText("Pull — Lat Focus")).toBeNull();
  });

  it("names the next exercise with sets left, and nothing once only this one is", () => {
    openPullDay();
    const upNext = () => screen.getByText("Up next").parentElement!;
    expect(upNext()).toHaveTextContent("Barbell Row");
    expect(upNext()).toHaveTextContent("3 sets × 10 reps · 32.5 kg");

    fireEvent.click(screen.getByRole("button", { name: "Barbell Row" }));
    expect(upNext()).toHaveTextContent("Pull-Ups");

    fireEvent.click(screen.getByRole("button", { name: "Pull-Ups" }));
    logOutstandingSet(0);
    fireEvent.click(screen.getByRole("button", { name: "Barbell Row" }));
    expect(
      screen.getByRole("button", { name: "Pull-Ups, done" })
    ).toBeVisible();
    expect(screen.queryByText("Up next")).toBeNull();
  });
});

describe("the session's target (Lift4 (3))", () => {
  it("names a climbing lift's range", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      reps: 10,
      baseReps: 8,
      repRangeMax: 12,
      progressionType: "double",
      weight: 60,
    });
    expect(screen.getByText("3 × 8–12 · 60 kg")).toBeInTheDocument();
  });

  it("names a bodyweight lift's load as weight added to it (Pgm8 L6)", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "pull-ups",
      name: "Pull-Ups",
      weight: 10,
    });
    expect(screen.getByText("3 × 8 · Bodyweight + 10 kg")).toBeInTheDocument();
  });

  it("names a bodyweight lift done with none as bodyweight", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "pull-ups",
      name: "Pull-Ups",
      weight: 0,
    });
    expect(screen.getByText("3 × 8 · Bodyweight")).toBeInTheDocument();
  });
});

describe("the plate hint (Lift4 (6))", () => {
  it("loads the plan's 2.5 kg step with a 1.25 kg plate a side", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 62.5,
    });
    chooseSet("Set 1");
    expect(screen.getByText(/a side/)).toHaveTextContent("20 + 1.25 kg a side");
    expect(screen.queryByText(/kg short/)).toBeNull();
  });

  it("says what the plates can't make", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 61,
    });
    chooseSet("Set 1");
    expect(screen.getByText(/a side/)).toHaveTextContent(
      "20 kg a side · 1 kg short"
    );
  });

  it("names the plates for the set in hand, a warm-up included", () => {
    // It showed the working weight's plates all through the warm-ups: a
    // bare bar in hand, and "20 + 1.25 kg a side" under the table.
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 62.5,
    });
    expect(screen.getByText("Just the bar")).toBeInTheDocument();
    expect(screen.queryByText(/a side/)).toBeNull();
    chooseSet("Set 1");
    expect(screen.getByText(/a side/)).toHaveTextContent("20 + 1.25 kg a side");
  });

  it("offers the plate calculator on a barbell only", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 60,
    });
    expect(
      screen.getByRole("button", { name: "Plate calculator" })
    ).toBeInTheDocument();
    cleanup();
    // A cable lift loads no plates: the calculator said "That's below the
    // bar (20 kg)" for a Straight-Arm Pulldown.
    openSession(writer(), vi.fn(), {
      exerciseId: "straight-arm-pulldown",
      name: "Straight-Arm Pulldown",
      weight: 15,
    });
    expect(
      screen.queryByRole("button", { name: "Plate calculator" })
    ).toBeNull();
    expect(screen.queryByText(/a side/)).toBeNull();
  });
});

describe("a loaded lift needs a weight to be ticked", () => {
  const tick = () => logOutstandingSet(0);
  /** The sets still to do; none once the session has gone to its
   *  review. */
  const setsToDo = () =>
    document.querySelector("[data-set-row]") ? outstandingChips().length : 0;

  it("refuses a barbell set at 0 kg, and its empty weight reads –", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 0,
      sets: 1,
    });
    const weight = setField("Set 1", "weight");
    expect(weight).toHaveAttribute("placeholder", "–");
    tick();
    expect(h.error).toHaveBeenCalledWith("Enter a weight.");
    expect(setsToDo()).toBe(1);
    // With a weight, the same set ticks.
    fireEvent.change(weight, { target: { value: "40" } });
    tick();
    expect(setsToDo()).toBe(0);
  });

  it("ticks a bodyweight set at 0 kg, whatever the records hold", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "pull-ups",
      name: "Pull-Ups",
      weight: 0,
      sets: 1,
    });
    expect(setField("Set 1", "weight")).toHaveAttribute("placeholder", "BW");
    tick();
    expect(h.error).not.toHaveBeenCalled();
    expect(setsToDo()).toBe(0);
  });

  it("ticks a timed hold at 0 kg", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "plank",
      name: "Plank",
      weight: 0,
      reps: 30,
      repUnit: "seconds",
      sets: 1,
    });
    tick();
    expect(h.error).not.toHaveBeenCalled();
    expect(setsToDo()).toBe(0);
  });

  it("ticks a lift with no load to enter (an ab wheel, a custom lift) at 0", () => {
    for (const [exerciseId, name] of [
      ["ab-wheel", "Ab Wheel Rollout"],
      ["my-band-pull-apart", "Band Pull-Apart"],
    ]) {
      openSession(writer(), vi.fn(), { exerciseId, name, weight: 0, sets: 1 });
      expect(setField("Set 1", "weight")).toHaveAttribute("placeholder", "0");
      tick();
      expect(setsToDo()).toBe(0);
      cleanup();
    }
    expect(h.error).not.toHaveBeenCalled();
  });
});

/** The set's effort row, the set chosen first: only the set in hand
 *  offers one. */
function rpeRow(set: string): HTMLElement {
  const name = `RPE for ${set.toLowerCase()}`;
  if (!screen.queryByRole("radiogroup", { name })) chooseSet(set);
  return screen.getByRole("radiogroup", { name });
}

describe("the RPE row", () => {
  it("offers all nine effort ratings as one optional selection", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 60,
      sets: 1,
    });
    fireEvent.click(screen.getByRole("button", { name: "Effort (RPE)" }));
    const row = rpeRow("Set 1");
    const chips = within(row).getAllByRole("radio");
    expect(chips.map((chip) => chip.textContent)).toEqual([
      "6",
      "6.5",
      "7",
      "7.5",
      "8",
      "8.5",
      "9",
      "9.5",
      "10",
    ]);
    expect(
      chips.every((chip) => chip.getAttribute("aria-checked") === "false")
    ).toBe(true);
    fireEvent.click(chips[4]);
    expect(chips[4]).toHaveAttribute("aria-checked", "true");
    expect(
      chips.filter((chip) => chip.getAttribute("aria-checked") === "true")
    ).toHaveLength(1);
  });

  it("supports keyboard selection and clearing an accidental effort before saving", async () => {
    const log = openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 60,
      sets: 1,
    });
    fireEvent.click(screen.getByRole("button", { name: "Effort (RPE)" }));
    const row = rpeRow("Set 1");
    const first = within(row).getByRole("radio", { name: "6" });
    first.focus();
    fireEvent.keyDown(first, { key: "End" });
    expect(within(row).getByRole("radio", { name: "10" })).toHaveFocus();
    expect(within(row).getByRole("radio", { name: "10" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Clear RPE for set 1" })
    );
    expect(first).toHaveFocus();
    expect(
      within(row)
        .getAllByRole("radio")
        .every((chip) => chip.getAttribute("aria-checked") === "false")
    ).toBe(true);
    logOutstandingSet(-1);
    await screen.findByRole("button", { name: "Save workout" });
    fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(log.mock.calls[0][1]?.setLogs?.[0][0]).not.toHaveProperty("rpe");
  });

  it("saves a half-point effort chosen with the keyboard", async () => {
    const log = openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 60,
      sets: 1,
    });
    fireEvent.click(screen.getByRole("button", { name: "Effort (RPE)" }));
    const row = rpeRow("Set 1");
    const first = within(row).getByRole("radio", { name: "6" });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(within(row).getByRole("radio", { name: "6.5" })).toHaveFocus();
    logOutstandingSet(-1);
    await screen.findByRole("button", { name: "Save workout" });
    fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(log.mock.calls[0][1]?.setLogs?.[0][0].rpe).toBe(6.5);
  });
});

/* Lift4 (6): "no 'try X kg' chip". An effort says how many reps were left
   and nothing about the next set's weight: the plan moves the weight. A
   low or a top rating used to offer "Apply 62.5 kg to next set", and a
   10 on the last set of an isolation, which Lift4 (5) asks for, answered
   "Max effort: watch form". */
describe("an effort rating names the reps left and no weight", () => {
  it("offers no next-set weight after an easy set", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 60,
      sets: 3,
    });
    fireEvent.click(screen.getByRole("button", { name: "Effort (RPE)" }));
    const row = rpeRow("Set 1");
    fireEvent.click(within(row).getByRole("radio", { name: "6" }));
    expect(screen.getByText(/4\+ to spare/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /next set/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/next set/i)).not.toBeInTheDocument();
  });

  it("says nothing more after a set taken to the limit", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "lateral-raise",
      name: "Lateral Raise",
      weight: 8,
      sets: 3,
    });
    fireEvent.click(screen.getByRole("button", { name: "Effort (RPE)" }));
    // Each rated set says what it leaves inside its own RPE row.
    for (const set of [1, 3]) {
      const row = rpeRow(`Set ${set}`);
      fireEvent.click(within(row).getByRole("radio", { name: "10" }));
      expect(
        within(row.closest<HTMLElement>("[data-rpe-row]")!).getAllByText(
          /nothing left/
        )
      ).toHaveLength(1);
    }
    // Set 1 keeps its rating once another set is rated.
    expect(
      within(rpeRow("Set 1")).getByRole("radio", { name: "10" })
    ).toHaveAttribute("aria-checked", "true");
    expect(screen.getAllByText(/nothing left/)).toHaveLength(2);
    expect(
      screen.queryByRole("button", { name: /next set/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/watch form/i)).not.toBeInTheDocument();
  });
});

/* One warm-up ramp on one screen (Lift4 (5)): the plate sheet plates up
   the warm-up sets the session lists for the lift, and works out none of
   its own. For 100 kg × 8 the session lists bar × 10, 50 × 5 and 70 × 3;
   the sheet used to list bar × 8, 50 × 5, 70 × 3 and 85 × 1 over it. */
describe("the plate sheet's warm-ups are the session's", () => {
  it("hands the sheet the warm-up sets the session lists", async () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 100,
      reps: 8,
      sets: 3,
    });
    const sessionRamp = [1, 2, 3].map(
      (n) => setField(`Warm-up ${n}`, "weight").value
    );
    expect(sessionRamp).toEqual(["20", "50", "70"]);
    plateSheet.props = null;
    fireEvent.click(screen.getByRole("button", { name: "Plate calculator" }));
    await vi.waitFor(() => expect(plateSheet.props).not.toBeNull());
    // Read through a cast: the assignment above narrows it to null.
    const handed = plateSheet.props as {
      warmups?: { weight: number; reps: number }[];
    } | null;
    expect(handed?.warmups).toEqual([
      { weight: 20, reps: 10 },
      { weight: 50, reps: 5 },
      { weight: 70, reps: 3 },
    ]);
  });
});

/* "Add 2.5 kg each side" is true only of plates that were on the bar, and a
   weight does not say which made it. So the sheet is told of them only when
   it loaded them, and the set after was done at that load (§14bd). */
describe("the plate sheet is told of the last set's plates only when known", () => {
  type Sheet = {
    lastBar?: { weightKg: number };
    onLoaded?: (bar: unknown) => void;
    onClose?: () => void;
  };
  /** The first warm-up's load, the bar alone. */
  const barAlone = { weightKg: 20, unit: "kg", bar: 20, perSide: [] };
  const openSheet = async (): Promise<Sheet> => {
    plateSheet.props = null;
    fireEvent.click(screen.getByRole("button", { name: "Plate calculator" }));
    await vi.waitFor(() => expect(plateSheet.props).not.toBeNull());
    return plateSheet.props as unknown as Sheet;
  };
  const start = () =>
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 100,
      reps: 8,
      sets: 3,
    });

  it("hands them back for the set after", async () => {
    start();
    const sheet = await openSheet();
    expect(sheet.lastBar).toBeUndefined();
    act(() => {
      sheet.onLoaded?.(barAlone);
      sheet.onClose?.();
    });
    // On the bar, but no set done with it yet.
    expect((await openSheet()).lastBar).toBeUndefined();
    act(() => (plateSheet.props as unknown as Sheet).onClose?.());
    logOutstandingSet(0);
    expect((await openSheet()).lastBar).toEqual(barAlone);
  });

  it("keeps quiet when the set was done at another weight", async () => {
    start();
    const sheet = await openSheet();
    act(() => {
      sheet.onLoaded?.({ ...barAlone, weightKg: 30 });
      sheet.onClose?.();
    });
    logOutstandingSet(0);
    expect((await openSheet()).lastBar).toBeUndefined();
  });
});

describe("the plan's lines sit where they are used", () => {
  /* What to do is under the exercise's name, once; what to load is under
     the set table, between its last row of buttons and the note. */
  it("puts the target under the name and the plates under the table", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      weight: 62.5,
    });
    chooseSet("Set 1");
    const target = screen.getByText("3 × 8 · 62.5 kg");
    const plates = screen.getByText(/a side/);
    const note = screen.getByRole("textbox", { name: "Exercise notes" });
    const row = document.querySelector("[data-set-row]")!;
    expect(follows(screen.getByRole("heading", { level: 2 }), target)).toBe(
      true
    );
    expect(follows(target, row)).toBe(true);
    expect(
      follows(screen.getByRole("button", { name: "Effort (RPE)" }), plates)
    ).toBe(true);
    expect(follows(plates, note)).toBe(true);
    expect(note).toHaveAttribute("placeholder", "Add a note for next time");
  });
});

describe("the stretched line (Pgm7 A3)", () => {
  it("says under the target how far the reps go before the next weight", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "lateral-raise",
      name: "Lateral Raise",
      weight: 10,
      reps: 16,
      baseReps: 12,
      repRangeMax: 15,
      progressionType: "double",
      stretched: {
        exerciseId: "lateral-raise",
        weight: 10,
        next: 12.5,
        ceiling: 19,
      },
    });
    expect(screen.getByText(/^Up to/)).toHaveTextContent(
      "Up to 19 reps on 10 kg: 12.5 kg is a big jump"
    );
  });
});

describe("push-ups and pull-ups with an easier step (H5)", () => {
  const pushUps = (over: Partial<ProgramExercise> = {}) =>
    openSession(writer(), vi.fn(), {
      exerciseId: "push-ups",
      name: "Push-Ups",
      movementCategory: "horizontal_push",
      reps: 12,
      baseReps: 8,
      repRangeMax: 12,
      ...over,
    });

  it("logs a 0 typed on a bodyweight lift, and names the step below", () => {
    pushUps();
    fireEvent.change(setField("Set 1", "reps"), { target: { value: "0" } });
    expect(setField("Set 1", "reps")).toHaveValue(0);
    logOutstandingSet(0);
    expect(h.error).not.toHaveBeenCalled();
    expect(outstandingChips()).toHaveLength(2);
    expect(h.message).toHaveBeenCalledWith(
      "Logged. Knee Push-Up is one step easier."
    );
    // The way to it is there at once, above the sets.
    const swap = screen.getByRole("button", { name: "Swap to Knee Push-Up" });
    expect(
      swap.compareDocumentPosition(setField("Set 2", "reps")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    fireEvent.click(swap);
    expect(
      screen.getByRole("heading", { level: 2, name: "Knee Push-Up" })
    ).toBeVisible();
    expect(outstandingChips()).toHaveLength(3);
  });

  it("never swaps away the reps of a set done before the one missed", () => {
    pushUps();
    logOutstandingSet(0);
    fireEvent.change(setField("Set 2", "reps"), { target: { value: "0" } });
    logOutstandingSet(0);
    expect(h.message).toHaveBeenCalledWith(
      "Logged. Knee Push-Up is one step easier."
    );
    expect(screen.queryByRole("button", { name: /^Swap to/ })).toBeNull();
  });

  it("asks for a count when the field is emptied", () => {
    pushUps();
    expect(screen.getByRole("button", { name: /^Log set/ })).toHaveTextContent(
      "Log set 1 · 12 reps"
    );
    fireEvent.change(setField("Set 1", "reps"), { target: { value: "" } });
    // An empty field is no count, so the button names none.
    expect(
      screen.getByRole("button", { name: /^Log set/ }).textContent?.trim()
    ).toBe("Log set 1");
    h.error.mockReturnValueOnce("refused");
    logOutstandingSet(0);
    expect(h.error).toHaveBeenCalledWith("Enter a rep count.");
    expect(outstandingChips()).toHaveLength(3);
    // And the reason goes once a number is typed.
    fireEvent.change(setField("Set 1", "reps"), { target: { value: "9" } });
    expect(h.dismiss).toHaveBeenCalledWith("refused");
  });

  it("refuses a 0 on a loaded lift", () => {
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      // The empty bar, so the sets have no warm-up before them.
      weight: 20,
    });
    fireEvent.change(setField("Set 1", "reps"), { target: { value: "0" } });
    logOutstandingSet(0);
    expect(h.error).toHaveBeenCalledWith(
      "Log at least one rep to complete the set."
    );
  });

  it("offers the step the last session earned, and swaps to it at the bottom of the range", () => {
    h.profile = { equipment: "no_equipment" };
    pushUps({ stepOffer: { exerciseId: "push-ups", way: "easier" } });
    expect(
      screen.getByText(
        "Try these with your knees down. Same push, less weight."
      )
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Swap to Knee Push-Up" })
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Knee Push-Up" })
    ).toBeVisible();
    expect(setField("Set 1", "reps")).toHaveValue(8);
    expect(screen.queryByRole("button", { name: /^Swap to/ })).toBeNull();
  });

  it("stops offering once a set is done", () => {
    pushUps({ stepOffer: { exerciseId: "push-ups", way: "easier" } });
    logOutstandingSet(0);
    expect(screen.queryByRole("button", { name: /^Swap to/ })).toBeNull();
  });
});

describe("WorkoutSession — the rest after a warm-up", () => {
  /* A warm-up is light, so it is briefly rested: the plan's session length
     counts a minute for one, reps and rest. A working set's full rest after
     each warm-up put minutes on every main lift that the plan never
     counted. */
  const restLabel = () =>
    screen.getByRole("group", { name: "Rest timer" }).textContent ?? "";

  it("rests 45 seconds after a warm-up and the lift's full rest after a working set", () => {
    // A 5-rep bench is a heavy main lift: 3 minutes between working sets.
    openSession(writer(), vi.fn(), {
      exerciseId: "bench-press",
      name: "Bench Press",
      reps: 5,
      weight: 20,
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Set 1. Change set type" })
    );
    fireEvent.click(screen.getByRole("button", { name: /^W?Warm-up/ }));
    logOutstandingSet(0);
    expect(restLabel()).toContain("0:45");

    fireEvent.click(screen.getByRole("button", { name: "Skip rest" }));
    logOutstandingSet(0);
    expect(restLabel()).toContain("3:00");
  });
});

/* Reconstructed regressions for records restored from a draft or loaded
   after lifting begins. The saved best must include every completed set. */
describe("records across resume and delayed history", () => {
  const path = "users/pr-user/stats/prMap";
  const storedMap = {
    "Test exercise": {
      "1rm": null,
      "3rm": null,
      "5rm": null,
      "8rm": { weight: 100, reps: 8, date: "2026-07-01" },
      "10rm": null,
    },
  };
  function seedBaseline() {
    h.user = { uid: "pr-user" };
    seedFirestore({
      [path]: {
        map: storedMap,
        sessionCounts: { "Test exercise": 5 },
        volumeBest: {},
        revision: 3,
        invalidated: false,
      },
    });
  }
  function setWeight(set: number, weight: number) {
    fireEvent.change(setField(`Set ${set}`, "weight"), {
      target: { value: String(weight) },
    });
  }
  function completeNextSet() {
    logOutstandingSet(0);
  }
  async function releaseHistory() {
    expect(pendingReads().length).toBeGreaterThan(0);
    await act(async () => {
      resumeReads();
      releaseAllReads();
    });
  }

  it.each([
    {
      name: "resumed first-set best",
      weights: [120, 100, 100],
      completed: 1,
      best: 120,
    },
    {
      name: "fresh first-set best",
      weights: [120, 100, 100],
      completed: 0,
      best: 120,
    },
    // The draft stores rows, not the order they were lifted. Its strongest
    // row remains the best even when another completed row follows it.
    {
      name: "resumed out-of-row-order best",
      weights: [140, 120, 100],
      completed: 2,
      best: 140,
    },
    {
      name: "fresh later-set best",
      weights: [120, 140, 100],
      completed: 0,
      best: 140,
    },
  ])(
    "preserves the $name in the saved records",
    async ({ weights, completed, best }) => {
      seedBaseline();
      if (completed > 0) {
        h.load.mockReturnValueOnce({
          dayIndex: 0,
          dayName: "Test lift",
          identity: "test",
          completionId: "resumed-records",
          completionCommandId: "resumed-records",
          startedAt: Date.now() - 120_000,
          elapsedSeconds: 120,
          currentExIndex: 0,
          exerciseNotes: {},
          setLogs: [
            weights.map((weight, index) => ({
              reps: 8,
              weight,
              completed: index < completed,
              type: "working",
            })),
          ],
        } as never);
      }
      const complete = writer();
      await act(async () => {
        openSession(complete, vi.fn(), {}, { resumeDraft: true });
      });
      if (completed > 0) {
        expect(bestChips().length).toBeGreaterThan(0);
      }
      for (let index = completed; index < weights.length; index++) {
        setWeight(index + 1, weights[index]);
        completeNextSet();
        if (index < weights.length - 1) {
          expect(bestChips().length).toBeGreaterThan(0);
        }
      }
      expect(
        await screen.findByRole("heading", { name: /New bests/ })
      ).toBeInTheDocument();
      fireEvent.click(
        await screen.findByRole("button", { name: "Save workout" })
      );
      await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
      expect(
        complete.mock.calls[0][1]?.setLogs?.[0].map((set) => set.weight)
      ).toEqual(weights);
      await vi.waitFor(() =>
        expect(readDoc(path)).toMatchObject({
          revision: 4,
          invalidated: false,
          map: { "Test exercise": { "8rm": { weight: best } } },
        })
      );
    }
  );

  it("replays a set logged before the history read finishes", async () => {
    seedBaseline();
    deferReads();
    openSession();
    setWeight(1, 120);
    completeNextSet();
    expect(doneChip("Set 1")).toBeInTheDocument();
    expect(bestChips()).toHaveLength(0);
    await releaseHistory();
    await vi.waitFor(() =>
      expect(doneChip("Set 1")).toHaveAccessibleDescription("Best")
    );
  });

  it("invalidates the cache when Finish saves before history is loaded", async () => {
    seedBaseline();
    deferReads();
    const complete = openSession();
    setWeight(1, 120);
    completeNextSet();
    expect(pendingReads().length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Finish workout" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Save workout" })
    );
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(readDoc(path)).toMatchObject({
        revision: 4,
        invalidated: true,
        map: storedMap,
      })
    );
    await releaseHistory();
  });

  it("keeps the original map stale when history arrives during the Finish save", async () => {
    seedBaseline();
    deferReads();
    let resolveSave!: (saved: LiftCompletionReceipt) => void;
    const complete = vi.fn<CompleteDay>(
      () =>
        new Promise<LiftCompletionReceipt>((resolve) => {
          resolveSave = resolve;
        })
    );
    openSession(complete);
    setWeight(1, 120);
    completeNextSet();
    fireEvent.click(screen.getByRole("button", { name: "Finish workout" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Save workout" })
    );
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    // History finishes after Finish captured its inputs but before the
    // writer returns. It must not authorize committing that stale map.
    await releaseHistory();
    expect(
      await screen.findByRole("heading", { name: /New bests/ })
    ).toBeInTheDocument();
    expect(readDoc(path)).toMatchObject({ revision: 3, invalidated: false });
    await act(async () => resolveSave(receipt()));
    await vi.waitFor(() =>
      expect(readDoc(path)).toMatchObject({
        revision: 4,
        invalidated: true,
      })
    );
    expect(readDoc(path)?.map).toEqual(storedMap);
  });
});
