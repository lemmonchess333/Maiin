/**
 * "Swap for today" and "Skip" in each exercise's menu, and the one question
 * Finish asks about a swap (Lift4 (11)), through the real session screen.
 * What the plan does with the answer is `sessionSwapCompletion.test.ts`'s.
 */
import {
  deferReads,
  readsAt,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
} from "@/test/firestoreHarness";
vi.mock("@/components/workout/SessionShareRow", () => ({
  default: () => null,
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

const h = vi.hoisted(() => ({
  user: null as { uid: string } | null,
  load: vi.fn(() => null),
  save: vi.fn(),
  clear: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: h.user, profile: null }),
  useUidForStorageKey: () => "test",
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: null },
}));
vi.mock("firebase/firestore");
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({ streakWithDay: () => 1 }),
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
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("@/components/workout/PlateCalculatorSheet", () => ({
  default: () => null,
}));
vi.mock("@/lib/restTimerNotification", () => ({
  restNotificationDelaySeconds: () => 0,
  scheduleRestEndNotification: vi.fn(),
  cancelRestEndNotification: vi.fn(),
}));
/* The exercise list is its own component, with its own tests; here it
   only has to hand back a choice. */
vi.mock("@/components/program/ExercisePicker", () => ({
  default: (props: {
    headerTitle?: string;
    pickAction?: string;
    onSelect: (exercise: { id: string; name: string }) => void;
  }) => (
    <div
      role="dialog"
      aria-label={props.headerTitle}
      data-pick-action={props.pickAction}
    >
      <button
        type="button"
        onClick={() =>
          props.onSelect({ id: "db-bench", name: "Dumbbell Bench Press" })
        }
      >
        Pick Dumbbell Bench Press
      </button>
      <button
        type="button"
        onClick={() => props.onSelect({ id: "pec-deck", name: "Pec Deck" })}
      >
        Pick Pec Deck
      </button>
    </div>
  ),
}));
import WorkoutSession from "../WorkoutSession";
import { LiftUnitContext } from "@/hooks/useLiftUnit";
import type { LiftUnit } from "@/lib/liftLoad";
import { lbToKg } from "@/lib/weightUnits";
import { WORKOUT } from "@/test/journeyScreens";
import {
  logButton,
  logOutstandingSet,
  outstandingChips,
  setField,
} from "@/test/workoutScreen";

type CompleteDay = ComponentProps<typeof WorkoutSession>["onCompleteDay"];
const receipt = (): LiftCompletionReceipt => ({
  workoutId: "programme-test",
  share: {
    uid: "test",
    type: "workout",
    source: { kind: "workout", id: "programme-test" },
    post: async () => ({ status: "declined" }),
  },
  syncStatus: "synced",
  sync: Promise.resolve("synced"),
});

const lift = (over: Partial<ProgramExercise>) =>
  ({
    sets: 2,
    reps: 8,
    // Both lifts here are loaded, and a loaded lift can't be logged at 0 kg.
    weight: 15,
    restSeconds: 0,
    ...over,
  }) as ProgramExercise;

/** The session, its bench planned at `benchKg`: where a plan that follows
 *  what was lifted stands after last time's sets. */
function openSession(
  benchKg = 15,
  unit: LiftUnit = "kg",
  over: Partial<ComponentProps<typeof WorkoutSession>> = {}
) {
  const complete = vi.fn<CompleteDay>(async () => receipt());
  render(
    <LiftUnitContext value={unit}>
      <WorkoutSession
        day={{
          dayName: "Push",
          dayType: "upper",
          completed: false,
          exercises: [
            lift({
              exerciseId: "bench-press",
              name: "Bench Press",
              instanceId: "bench-1",
              weight: benchKg,
            }),
            lift({
              exerciseId: "cable-fly",
              name: "Cable Fly",
              instanceId: "fly-1",
            }),
          ],
        }}
        planLifts={[
          { exerciseId: "bench-press", instanceId: "bench-1" },
          { exerciseId: "bench-press", instanceId: "bench-light" },
        ]}
        dayIndex={0}
        onCompleteDay={complete}
        onClose={vi.fn()}
        plan={{
          settings: { autoProgression: true, smallPlates: false },
          currentPhase: "progression",
        }}
        {...over}
      />
    </LiftUnitContext>
  );
  return complete;
}

const heading = () => screen.getByRole("heading", { level: 2 }).textContent;
/** Opens an exercise's menu, which loads on its first opening. */
const menu = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: `More for ${name}` }));
  await screen.findByRole("dialog");
};
/** Picks a choice in the open sheet and waits for the sheet to close. */
const choose = async (label: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: label }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};
/** The exercise and the set in hand, as the screen names them. */
const inHand = () =>
  `${screen
    .queryAllByRole("heading", { level: 2 })
    .map((h2) => h2.textContent)
    .join()} · ${
    screen.queryByRole("button", { name: WORKOUT.logSet })?.textContent
  }`;
/** Every set left, the next exercise's too: the last set moves on. */
function completeCurrent(ready: () => void = () => {}) {
  for (;;) {
    if (outstandingChips().length === 0) return;
    ready();
    const before = inHand();
    fireEvent.click(logButton());
    // A set the validator refuses stays in hand: fail rather than spin.
    if (inHand() === before) throw new Error("A set did not complete");
  }
}

/* The finish screen loads beside the workout screen. Waited for here, so a
   busy machine's first load of it is not a test's own second to find it. */
beforeAll(async () => {
  await import("@/components/workout/SessionCompleteScreen");
  await import("@/components/workout/KeepSwapSheet");
}, 60_000);
beforeEach(() => {
  vi.clearAllMocks();
  h.user = null;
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
  cleanup();
  vi.unstubAllGlobals();
});

describe("Skip", () => {
  it("leaves an exercise out of today's session and moves on", async () => {
    const complete = openSession();
    await menu("Bench Press");
    await choose(/^Skip/);
    expect(heading()).toBe("Cable Fly");
    expect(
      screen.getByRole("button", { name: "Bench Press, skipped" })
    ).toBeInTheDocument();
    completeCurrent();
    fireEvent.click(
      await screen.findByRole("button", { name: "Save workout" })
    );
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const data = complete.mock.calls[0][1];
    expect(data.setLogs[0]).toEqual([]);
    expect(data.setLogs[1]).toHaveLength(2);
    // Nothing to ask: no swap.
    expect(data.prescription?.swaps ?? []).toEqual([]);
  });

  it("brings the sets back with Don’t skip", async () => {
    openSession();
    await menu("Bench Press");
    await choose(/^Skip/);
    fireEvent.click(
      screen.getByRole("button", { name: "Bench Press, skipped" })
    );
    expect(screen.getByText("Skipped today")).toBeInTheDocument();
    await menu("Bench Press");
    await choose(/^Don’t skip/);
    expect(screen.queryByText("Skipped today")).toBeNull();
    expect(outstandingChips()).toHaveLength(2);
  });
});

describe("Swap for today", () => {
  async function swapBench(from = "Bench Press", to = "Dumbbell Bench Press") {
    if (from !== "Bench Press")
      fireEvent.click(screen.getByRole("button", { name: from }));
    await menu(from);
    fireEvent.click(screen.getByRole("button", { name: /^Swap for today/ }));
    const pick = await screen.findByRole("button", {
      name: `Pick ${to}`,
    });
    // One exercise, named by the action: the picker's add-many mode read
    // "1 exercise selected — Add to workout" and swapped once per tick.
    expect(
      screen.getByRole("dialog", { name: `Swap ${from} for today` })
    ).toHaveAttribute("data-pick-action", "Swap for today");
    fireEvent.click(pick);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(heading()).toBe(to);
  }

  /** Every set done, and Save pressed. */
  async function save() {
    // This profile has no bodyweight to seed the swapped-in lift from, so
    // it starts with no weight, and a loaded lift needs one to be logged.
    completeCurrent(() => {
      for (const field of screen.getAllByRole("textbox", {
        name: /weight$/,
      }) as HTMLInputElement[]) {
        if (!field.value && !field.disabled)
          fireEvent.change(field, { target: { value: "20" } });
      }
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Save workout" })
    );
  }

  /** The question, by its title: Finish asks before it saves. */
  async function finish(
    complete: ReturnType<typeof openSession>,
    title = "Keep Dumbbell Bench Press in Push?"
  ) {
    await save();
    const question = await screen.findByRole("dialog", { name: title });
    expect(complete).not.toHaveBeenCalled();
    return within(question);
  }
  const swapsSaved = (complete: ReturnType<typeof openSession>) =>
    complete.mock.calls[0][1].prescription!.swaps;

  it("keeps the plan's lift when the answer is just for today", async () => {
    const complete = openSession();
    await swapBench();
    await finish(complete);
    fireEvent.click(screen.getByRole("button", { name: /^Just for today/ }));
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const prescription = complete.mock.calls[0][1].prescription!;
    expect(prescription.exercises[0]).toMatchObject({
      exerciseId: "db-bench",
      instanceId: "bench-1",
    });
    expect(prescription.progressionBaseline[0].exerciseId).toBe("bench-press");
    expect(prescription.swaps).toEqual([{ index: 0, keep: false }]);
  });

  it("carries a kept swap to the plan", async () => {
    const complete = openSession();
    await swapBench();
    await finish(complete);
    fireEvent.click(
      screen.getByRole("button", { name: /^Keep it in my plan/ })
    );
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(complete.mock.calls[0][1].prescription!.swaps).toEqual([
      { index: 0, keep: true },
    ]);
  });

  /* Closing it left a finished workout unsaved behind the sheet. */
  it.each([
    [
      "the close button",
      () => fireEvent.click(screen.getByRole("button", { name: /^Close/ })),
    ],
    [
      "Escape",
      () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }),
    ],
  ])("saves the workout when it is closed with %s", async (_, close) => {
    const complete = openSession();
    await swapBench();
    await finish(complete);
    close();
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(swapsSaved(complete)).toEqual([{ index: 0, keep: false }]);
    expect(complete.mock.calls[0][1].setLogs[0]).toHaveLength(2);
  });

  /* Nothing was stored until the question was answered, so a phone put away
     on it kept the workout out of the history. */
  describe("the app is put away with the question up", () => {
    const putAway = () => {
      const state = vi
        .spyOn(document, "visibilityState", "get")
        .mockReturnValue("hidden");
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      state.mockRestore();
    };

    it("saves the workout, and leaves the plan as it was", async () => {
      const complete = openSession();
      await swapBench();
      await finish(complete);
      putAway();
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
      expect(swapsSaved(complete)).toEqual([{ index: 0, keep: false }]);
      expect(complete.mock.calls[0][1].setLogs[0]).toHaveLength(2);
      expect(
        screen.queryByText(/in Push\?$/)?.closest("[role=dialog]") ?? null
      ).not.toHaveAttribute("data-state", "open");
      // Once: a second sign that the app is going saves nothing more.
      act(() => {
        window.dispatchEvent(new Event("pagehide"));
      });
      expect(complete).toHaveBeenCalledOnce();
    });

    it("leaves every swap of several for today", async () => {
      const complete = openSession();
      await swapBench();
      await swapBench("Cable Fly", "Pec Deck");
      await finish(complete, "Which swaps stay in Push?");
      putAway();
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
      expect(swapsSaved(complete)).toEqual([
        { index: 0, keep: false },
        { index: 1, keep: false },
      ]);
    });

    it("does nothing in the middle of a workout", async () => {
      const complete = openSession();
      await swapBench();
      putAway();
      expect(complete).not.toHaveBeenCalled();
      expect(
        screen.getByRole("heading", { name: "Dumbbell Bench Press" })
      ).toBeInTheDocument();
    });
  });

  it("says where the swap would start in the plan", async () => {
    const complete = openSession();
    await swapBench();
    const question = await finish(complete);
    expect(question.getByText(/^Starts at/)).toHaveTextContent(
      /^Starts at 2\d(\.5)? kg × \d+$/
    );
  });

  /* A line that can't be worked out must not cost the save. */
  it("asks without the start when the plan isn't known", async () => {
    const complete = openSession(15, "kg", { plan: undefined });
    await swapBench();
    const question = await finish(complete);
    expect(question.queryByText(/^Starts at/)).toBeNull();
    fireEvent.click(question.getByRole("button", { name: "Just for today" }));
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
  });

  describe("two swaps", () => {
    const TITLE = "Which swaps stay in Push?";
    async function askBoth() {
      const complete = openSession();
      await swapBench();
      await swapBench("Cable Fly", "Pec Deck");
      return { complete, question: await finish(complete, TITLE) };
    }
    const boxes = (question: ReturnType<typeof within>) =>
      question.getAllByRole("checkbox");

    it("opens with both ticked, and keeps both", async () => {
      const { complete, question } = await askBoth();
      for (const box of boxes(question)) expect(box).toBeChecked();
      fireEvent.click(
        question.getByRole("button", { name: "Keep both swaps" })
      );
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
      expect(swapsSaved(complete)).toEqual([
        { index: 0, keep: true },
        { index: 1, keep: true },
      ]);
    });

    it("gives each its own answer", async () => {
      const { complete, question } = await askBoth();
      fireEvent.click(boxes(question)[0]);
      expect(question.getByText("Today only")).toBeInTheDocument();
      fireEvent.click(question.getByRole("button", { name: "Keep 1 swap" }));
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
      expect(swapsSaved(complete)).toEqual([
        { index: 0, keep: false },
        { index: 1, keep: true },
      ]);
    });

    it("reads Keep original plan with none ticked, and asks once", async () => {
      const { complete, question } = await askBoth();
      for (const box of boxes(question)) fireEvent.click(box);
      // Hidden with its room kept, so the sheet doesn't jump.
      expect(
        question.getByRole("button", { name: "Just for today" })
      ).toHaveClass("invisible");
      fireEvent.click(
        question.getByRole("button", { name: "Keep original plan" })
      );
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
      expect(swapsSaved(complete)).toEqual([
        { index: 0, keep: false },
        { index: 1, keep: false },
      ]);
    });
  });

  /* The answer went nowhere there: a routine's finish has its own question,
     Update saved routine. */
  it("isn't asked about in a saved routine", async () => {
    const complete = openSession(15, "kg", { draftScope: "routine:legs" });
    await swapBench();
    await save();
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(screen.queryByText(/in Push\?$/)).toBeNull();
  });

  /* Batch 5: a swap made three sessions running is asked about as a change
     to the plan, once. */
  describe("three sessions running", () => {
    /** Saved sessions, newest first, with the dumbbells in bench's place. */
    function seedSwaps(uid: string, swaps: Record<string, unknown>[]) {
      h.user = { uid };
      seedFirestore(
        Object.fromEntries(
          swaps.map((swap, i) => [
            `users/${uid}/workouts/s${i}`,
            {
              date: `2026-09-${String(20 - i * 3).padStart(2, "0")}`,
              completionId: `s${i}`,
              exercises: [
                {
                  exerciseId: "db-bench",
                  exerciseName: "Dumbbell Bench Press",
                  sets: [{ weightKg: 20, reps: 8 }],
                },
              ],
              programmeCompletion: {
                context: {
                  progression: {
                    prescription: {
                      exercises: [
                        { exerciseId: "db-bench", instanceId: "bench-1" },
                      ],
                      progressionBaseline: [
                        { exerciseId: "bench-press", instanceId: "bench-1" },
                      ],
                      swaps: [{ index: 0, keep: false, ...swap }],
                    },
                    setLogs: [
                      {
                        sets: [
                          {
                            weight: 20,
                            reps: 8,
                            completed: true,
                            type: "working",
                          },
                        ],
                      },
                    ],
                  },
                },
              },
            },
          ])
        )
      );
    }
    async function toFinish(uid: string, swaps: Record<string, unknown>[]) {
      seedSwaps(uid, swaps);
      const complete = openSession();
      await vi.waitFor(() =>
        expect(readsAt(`users/${uid}/workouts`).length).toBeGreaterThan(0)
      );
      await swapBench();
      for (const field of screen.getAllByRole("textbox", {
        name: /weight$/,
      }) as HTMLInputElement[]) {
        if (!field.value && !field.disabled)
          fireEvent.change(field, { target: { value: "20" } });
      }
      completeCurrent();
      completeCurrent();
      fireEvent.click(
        await screen.findByRole("button", { name: "Save workout" })
      );
      return complete;
    }
    const swapsSaved = (complete: ReturnType<typeof openSession>) =>
      complete.mock.calls[0][1].prescription!.swaps;

    it("asks to change the plan, says what changes, and puts the lift in it", async () => {
      const complete = await toFinish("three-a", [{}, {}]);
      expect(
        await screen.findAllByText("Put Dumbbell Bench Press in your plan?")
      ).not.toHaveLength(0);
      expect(
        screen.getByText(
          "You’ve done it in place of Bench Press the last 3 times. Swapped for the day, it starts where you left it. In your plan, it moves up as you do."
        )
      ).toBeInTheDocument();
      expect(complete).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: /^Change my plan/ }));
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
      expect(swapsSaved(complete)).toEqual([{ index: 0, keep: true }]);
    });

    it("closing a recurring swap saves today without permanently declining it", async () => {
      const complete = await toFinish("three-close", [{}, {}]);
      await screen.findByRole("button", { name: /^Keep my plan/ });
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
      expect(swapsSaved(complete)).toEqual([{ index: 0, keep: false }]);
    });

    it("Keep my plan saves the session and is stored with it", async () => {
      const complete = await toFinish("three-b", [{}, {}]);
      fireEvent.click(
        await screen.findByRole("button", { name: /^Keep my plan/ })
      );
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
      expect(swapsSaved(complete)).toEqual([
        { index: 0, keep: false, planKept: true },
      ]);
    });

    it("saves with no question once the plan was kept", async () => {
      const complete = await toFinish("three-c", [{ planKept: true }, {}, {}]);
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
      expect(swapsSaved(complete)).toEqual([
        { index: 0, keep: false, planKept: true },
      ]);
      expect(screen.queryByText(/in your plan\?$/)).toBeNull();
    });

    // The saved sessions landed between the question and the tap, the
    // question was worked out again, and "Just for today" was stored as
    // "Keep my plan", for good.
    it("answers the question on screen, whatever arrives while it is open", async () => {
      seedSwaps("three-late", [{}, {}]);
      deferReads();
      const complete = openSession();
      await swapBench();
      await finish(complete);
      releaseAllReads();
      resumeReads();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      fireEvent.click(screen.getByRole("button", { name: /^Just for today/ }));
      await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
      expect(swapsSaved(complete)).toEqual([{ index: 0, keep: false }]);
    });

    it("the second time asks the usual question", async () => {
      await toFinish("three-d", [{}]);
      expect(
        await screen.findAllByText("Keep Dumbbell Bench Press in Push?")
      ).not.toHaveLength(0);
    });
  });

  it("goes back to the planned exercise from the same menu", async () => {
    openSession();
    await swapBench();
    await menu("Dumbbell Bench Press");
    await choose(/^Back to Bench Press/);
    expect(heading()).toBe("Bench Press");
  });

  it.each([
    { own: 50, other: 30 },
    { own: 30, other: 50 },
  ])(
    "restores its $own kg slot after swapping back, not the $other kg day",
    async ({ own, other }) => {
      h.user = { uid: "slot-user" };
      const session = (
        slot: string,
        date: string,
        weight: number,
        reps: number
      ) => ({
        date,
        exercises: [
          {
            exerciseId: "bench-press",
            exerciseName: "Bench Press",
            sets: [
              { weightKg: weight, reps },
              { weightKg: weight - 5, reps },
            ],
          },
        ],
        programmeCompletion: {
          context: {
            progression: {
              prescription: {
                exercises: [{ exerciseId: "bench-press", instanceId: slot }],
              },
            },
          },
        },
      });
      seedFirestore({
        "users/slot-user/workouts/light": session(
          "bench-light",
          "2026-09-03",
          other,
          12
        ),
        "users/slot-user/workouts/heavy": session(
          "bench-1",
          "2026-09-01",
          own,
          8
        ),
      });
      openSession(own);
      await vi.waitFor(() =>
        expect(setField("Set 2", "weight")).toHaveValue(String(own - 5))
      );
      await swapBench();
      await menu("Dumbbell Bench Press");
      await choose(/^Back to Bench Press/);
      expect(setField("Set 2", "weight")).toHaveValue(String(own - 5));
      expect(setField("Set 2", "reps")).toHaveValue(8);
    }
  );

  it("reads last time's sessions once, and not again for the swap", async () => {
    h.user = { uid: "read-once" };
    seedFirestore({
      "users/read-once/workouts/last": {
        completionId: "last",
        date: "2026-09-01",
        createdAt: { seconds: 1, nanoseconds: 0 },
        exercises: [
          {
            exerciseId: "bench-press",
            exerciseName: "Bench Press",
            sets: [
              { weightKg: 40, reps: 8 },
              { weightKg: 35, reps: 8 },
            ],
          },
        ],
      },
    });
    openSession(40);
    await vi.waitFor(() =>
      expect(setField("Set 2", "weight")).toHaveValue("35")
    );
    const before = readsAt("users/read-once/workouts").length;
    expect(before).toBeGreaterThan(0);

    await swapBench();
    await menu("Dumbbell Bench Press");
    await choose(/^Back to Bench Press/);
    // Back on the planned lift, its sets still start from last time.
    expect(setField("Set 2", "weight")).toHaveValue("35");
    expect(readsAt("users/read-once/workouts")).toHaveLength(before);
  });

  /* Engine audit, 30 November 2026, S13: a swapped-in lift was given the
     ramp of a day's first lift for its muscle, wherever it stood. */
  describe("warms up as the session's place for it does", () => {
    function openWithDumbbellHistory() {
      h.user = { uid: "warm-user" };
      seedFirestore({
        "users/warm-user/workouts/last": {
          completionId: "last",
          date: "2026-09-01",
          createdAt: { seconds: 1, nanoseconds: 0 },
          exercises: [
            {
              exerciseId: "db-bench",
              exerciseName: "Dumbbell Bench Press",
              sets: [
                { weightKg: 30, reps: 8 },
                { weightKg: 30, reps: 8 },
              ],
            },
          ],
        },
      });
      openSession(60);
    }
    /** The active set row's line, counted within its kind: "Warm-up 1 of 2". */
    const setLine = () => {
      const rows = Array.from(
        document.querySelectorAll<HTMLElement>("[data-set-row]")
      );
      const active = rows.find(
        (row) => row.getAttribute("data-set-active") === "true"
      );
      if (!active) return null;
      const label = within(active)
        .getByRole("button", { name: /\. Change set type$/ })
        .getAttribute("aria-label")
        ?.split(".")[0]
        ?.split(",")[0];
      if (!label) return null;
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
    async function swap(name: string) {
      await vi.waitFor(() =>
        expect(readsAt("users/warm-user/workouts").length).toBeGreaterThan(0)
      );
      await menu(name);
      fireEvent.click(screen.getByRole("button", { name: /^Swap for today/ }));
      fireEvent.click(
        await screen.findByRole("button", { name: "Pick Dumbbell Bench Press" })
      );
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(heading()).toBe("Dumbbell Bench Press");
    }

    it("in the day's first place for the chest, with a ramp", async () => {
      openWithDumbbellHistory();
      await swap("Bench Press");
      expect(setLine()).toMatch(/^Warm-up 1 of/);
    });

    it("after the chest is warm, straight onto its working sets", async () => {
      openWithDumbbellHistory();
      fireEvent.click(screen.getByRole("button", { name: "Cable Fly" }));
      await swap("Cable Fly");
      expect(setLine()).toMatch(/^Set 1 of 2/);
    });
  });

  /* Race week had the dumbbells at half. Saved as their own weight, the
     next swap took them for it, and a lighter slot a share of them. */
  it("starts a lift last done in a lighter week from its own weight", async () => {
    h.user = { uid: "race-user" };
    seedFirestore({
      "users/race-user/workouts/last": {
        completionId: "last",
        date: "2026-09-01",
        createdAt: { seconds: 1, nanoseconds: 0 },
        exercises: [
          {
            exerciseId: "db-bench",
            exerciseName: "Dumbbell Bench Press",
            sets: [1, 2].map(() => ({ weightKg: 16, reps: 8 })),
            lighterThan: { weightKg: 32, reps: 8 },
          },
        ],
      },
    });
    openSession(60);
    await vi.waitFor(() =>
      expect(readsAt("users/race-user/workouts").length).toBeGreaterThan(0)
    );
    await swapBench();
    expect(
      screen
        .getAllByRole("textbox", { name: /weight$/ })
        .map((field) => (field as HTMLInputElement).value)
    ).toContain("32");
  });

  /* Audit H18: the swapped-in lift's weight, moved to the slot's reps,
     lands on the lifter's own kit. An lb lifter with no body weight on
     their profile had it on kg steps: 40 lb x 5 for 8 reps came in at
     17.5 kg, 38.6 lb, a dumbbell no rack has. */
  it("lands an lb lifter's swapped-in dumbbells on their rack", async () => {
    h.user = { uid: "lb-user" };
    seedFirestore({
      "users/lb-user/workouts/last": {
        completionId: "last",
        date: "2026-09-01",
        createdAt: { seconds: 1, nanoseconds: 0 },
        exercises: [
          {
            exerciseId: "db-bench",
            exerciseName: "Dumbbell Bench Press",
            sets: [1, 2, 3].map(() => ({ weightKg: lbToKg(40), reps: 5 })),
          },
        ],
      },
    });
    openSession(lbToKg(135), "lbs");
    await vi.waitFor(() =>
      expect(readsAt("users/lb-user/workouts").length).toBeGreaterThan(0)
    );
    await swapBench();
    expect(setField("Set 1", "weight")).toHaveValue("35");
  });

  it("is offered only before a set of the exercise is done", async () => {
    openSession();
    logOutstandingSet(0);
    await menu("Bench Press");
    expect(
      screen.queryByRole("button", { name: /^Swap for today/ })
    ).toBeNull();
    // One line a choice: the label says it is for today.
    expect(
      screen.getByRole("button", { name: "Skip today" })
    ).toHaveTextContent(/^Skip today$/);
  });
});
