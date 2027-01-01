/**
 * A lift's own page (`/program/lift/:day`, TrainWk1 call 2): the session
 * Train's Lift tab shows under its day strip, alone, with everything a
 * person could do to it there. It reads the engine the `/program` route
 * holds (`useProgramEngine`), mocked here.
 */
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ComponentProps } from "react";
import type WorkoutSessionType from "@/components/WorkoutSession";
import { generateProgram } from "@/features/program/programEngine";
import type { ProgramState } from "@/features/program/programTypes";
import { APPLIED, declined } from "@/features/program/programOutcome";
import { ToastProvider } from "@/components/ToastProvider";
import { liftWeekDayNames } from "@/lib/liftDayLabel";
import { WORKOUT } from "@/test/journeyScreens";

type SessionProps = ComponentProps<typeof WorkoutSessionType>;
const h = vi.hoisted(() => ({
  session: null as SessionProps | null,
  engine: null as Record<string, unknown> | null,
}));

vi.mock("@/features/program/useProgramEngine", () => ({
  useProgramEngine: () => h.engine,
}));
vi.mock("@/components/WorkoutSession", () => ({
  default: (props: SessionProps) => {
    h.session = props;
    return <div>Workout for {props.dayLabel}</div>;
  },
}));
// The picker's own suite is its own; here only that the page offers it.
vi.mock("@/components/program/ExercisePicker", () => ({
  default: ({ open, headerTitle }: { open: boolean; headerTitle: string }) =>
    open ? <div role="dialog" aria-label={headerTitle} /> : null,
}));
vi.mock("@/components/program/ProgramOfflineBanner", () => ({
  default: () => null,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: { uid: "u1", experience: "intermediate" },
    refreshProfile: vi.fn(),
  }),
  useUid: () => "u1",
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1" } },
}));
vi.mock("@/hooks/useWorkouts", () => ({
  useWorkouts: () => ({ workouts: [], loading: false }),
}));
vi.mock("@/hooks/useSessionsInFlight", () => ({
  useSessionsInFlight: () => ({
    drafts: [],
    run: null,
    routines: new Map(),
    refresh: vi.fn(),
  }),
}));
vi.mock("@/features/program/useEasierTodayRecommendation", () => ({
  useHardRunBefore: () => () => false,
  useEasierTodayRecommendation: () => null,
}));

import LiftSession from "../LiftSession";

/** The address the page is at, as the test can read it. */
function Address() {
  const location = useLocation();
  return (
    <p data-testid="address">{`${location.pathname}${location.search}`}</p>
  );
}

function plan(): ProgramState {
  const { workouts, splitType } = generateProgram(3, undefined, "hypertrophy");
  return {
    weekNumber: 2,
    workouts,
    splitType,
    currentPhase: "progression",
  } as unknown as ProgramState;
}

function engine(programState: ProgramState) {
  return {
    programState,
    loading: false,
    readiness: "ready",
    recentLayoff: "none",
    recentRuns: [],
    completeWorkoutDay: vi.fn(),
    setNextWorkout: vi.fn(async () => ({ status: "applied" })),
    skipWorkoutDay: vi.fn(async () => ({ status: "applied" })),
    reorderDayExercises: vi.fn(),
    removeExerciseFromDay: vi.fn(),
    addExercisesToDayCmd: vi.fn(),
    replaceExerciseInDay: vi.fn(),
    restoreRemovedExercise: vi.fn(),
  };
}

const page = (path: string) => (
  <>
    <ToastProvider />
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/program/lift/:day"
          element={
            <>
              <LiftSession />
              <Address />
            </>
          }
        />
        <Route path="/program" element={<Address />} />
      </Routes>
    </MemoryRouter>
  </>
);
function open(path: string) {
  return render(page(path));
}

let state: ProgramState;
beforeEach(() => {
  h.session = null;
  state = plan();
  h.engine = engine(state);
});

const names = () => liftWeekDayNames(state.workouts.map((w) => w.dayName));

describe("a lift's own page", () => {
  it("draws the session as Train does: its card, its exercises, its Start", () => {
    open("/program/lift/0");
    // The card names the session; the page's h1 says the same for a
    // reader landing here, and draws no large title above the card.
    expect(
      screen.getByRole("heading", { level: 1, name: names()[0] })
    ).toHaveClass("sr-only");
    expect(
      screen.getByRole("heading", { level: 2, name: names()[0] })
    ).toBeInTheDocument();
    for (const exercise of state.workouts[0].exercises) {
      expect(
        screen.getByRole("button", {
          name: `More options for ${exercise.name}`,
        })
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole("button", { name: WORKOUT.start })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add exercise" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Manage session" }));
    expect(
      screen.getByRole("button", { name: /Short on time\?/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Skip session/i })
    ).toBeInTheDocument();
  });

  it("promises a shorter version only on a day that has one", () => {
    const line = () =>
      screen.getByRole("button", { name: /Short on time\?/i }).textContent;
    open("/program/lift/0");
    fireEvent.click(screen.getByRole("button", { name: "Manage session" }));
    expect(line()).toBe(
      "Short on time?Do a shorter version, or go easier today"
    );
    cleanup();

    // Two lifts have nothing worth cutting.
    state.workouts[0].exercises = state.workouts[0].exercises.slice(0, 2);
    open("/program/lift/0");
    fireEvent.click(screen.getByRole("button", { name: "Manage session" }));
    expect(line()).toBe("Short on time?Go easier today");
  });

  /* Lift4 (2), (3) and owner call (4): the plan never suggests a swap, and
     a lift stuck inside its range gets nothing said; the rules sheet holds
     "Stuck on a lift? A variation often gets it moving." A lift that had
     stalled twice used to carry "Stalled across a couple of cycles" with a
     Swap variation button under its row. */
  it("says nothing under a lift that has stalled", () => {
    const stalled = state.workouts[0].exercises[0];
    stalled.plateauCount = 3;
    open("/program/lift/0");
    expect(
      screen.getByRole("button", { name: `More options for ${stalled.name}` })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("note", { name: new RegExp(stalled.name) })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Swap variation" })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/stalled/i)).not.toBeInTheDocument();
  });

  it("starts the workout over the page, for its own day", () => {
    open("/program/lift/0");
    fireEvent.click(screen.getByRole("button", { name: WORKOUT.start }));
    expect(screen.getByText(`Workout for ${names()[0]}`)).toBeInTheDocument();
    expect(h.session?.dayIndex).toBe(0);
    expect(h.session?.resumeDraft).toBe(false);
  });

  it("opens the workout at once from a start link, and drops the link", () => {
    open("/program/lift/0?start=1");
    expect(screen.getByText(`Workout for ${names()[0]}`)).toBeInTheDocument();
    expect(screen.getByTestId("address")).toHaveTextContent(
      /^\/program\/lift\/0$/
    );
  });

  it("offers a later session to make next, and makes it next", () => {
    open("/program/lift/1");
    expect(
      screen.queryByRole("button", { name: WORKOUT.start })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Make this next" }));
    expect(h.engine?.setNextWorkout).toHaveBeenCalledWith(1);
  });

  it("skips the session and moves on to the one up next, in its place", async () => {
    open("/program/lift/0");
    fireEvent.click(screen.getByRole("button", { name: "Manage session" }));
    fireEvent.click(screen.getByRole("button", { name: /Skip session/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
    await waitFor(
      () =>
        expect(screen.getByTestId("address")).toHaveTextContent(
          /^\/program\/lift\/1$/
        ),
      { timeout: 20_000 }
    );
    expect(h.engine?.skipWorkoutDay).toHaveBeenCalledWith(0);
  });

  /** A plan change whose answer the test gives. */
  function answered<T>() {
    let answer!: (value: T) => void;
    const promise = new Promise<T>((resolve) => {
      answer = resolve;
    });
    return { change: vi.fn(() => promise), answer };
  }
  const address = () => screen.getByTestId("address").textContent;

  async function skipFirstSession() {
    fireEvent.click(screen.getByRole("button", { name: "Manage session" }));
    fireEvent.click(screen.getByRole("button", { name: /Skip session/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
  }

  it("moves on from a skip before the server has answered", async () => {
    const skip = answered<unknown>();
    h.engine = { ...engine(state), skipWorkoutDay: skip.change };
    open("/program/lift/0");
    await skipFirstSession();
    expect(address()).toBe("/program/lift/1");
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Skip" })).toBeNull()
    );
    await act(async () => skip.answer(APPLIED));
    expect(address()).toBe("/program/lift/1");
  });

  it("comes back to the session when the server refuses the skip", async () => {
    // The writer has said so in a toast of its own.
    const skip = answered<unknown>();
    h.engine = { ...engine(state), skipWorkoutDay: skip.change };
    open("/program/lift/0");
    await skipFirstSession();
    await act(async () => skip.answer(declined(null)));
    expect(address()).toBe("/program/lift/0");
  });

  it("leaves someone who has gone elsewhere where they are", async () => {
    const skip = answered<unknown>();
    h.engine = { ...engine(state), skipWorkoutDay: skip.change };
    open("/program/lift/0");
    await skipFirstSession();
    fireEvent.click(screen.getByRole("link", { name: "Back to Train" }));
    const left = address();
    expect(left).not.toMatch(/lift\/\d/);
    await act(async () => skip.answer(declined(null)));
    expect(address()).toBe(left);
  });

  it("closes an exercise's menu as it is moved, so a second tap moves nothing", async () => {
    const reorder = answered<boolean>();
    h.engine = { ...engine(state), reorderDayExercises: reorder.change };
    open("/program/lift/0");
    const [first, second, ...rest] = state.workouts[0].exercises;
    fireEvent.click(
      screen.getByRole("button", { name: `More options for ${first.name}` })
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Move down" }));
    expect(reorder.change).toHaveBeenCalledExactlyOnceWith(
      0,
      [second, first, ...rest].map((ex) => ex.instanceId)
    );
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await act(async () => reorder.answer(true));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  /** Removals as the plan makes them: each leaves a plan of its own, the
   *  server takes an Undo from the newest alone, and it keeps the last
   *  exercise removed. */
  function removable() {
    let current = state;
    let last: { index: number; exercise: unknown } | null = null;
    const view = open("/program/lift/0");
    const show = (next: ProgramState) => {
      current = next;
      h.engine = withRemovals(next);
      view.rerender(page("/program/lift/0"));
    };
    const withExercises = (
      from: ProgramState,
      exercises: ProgramState["workouts"][number]["exercises"]
    ): ProgramState => ({
      ...from,
      workouts: from.workouts.map((day, i) =>
        i === 0 ? { ...day, exercises } : day
      ),
    });
    const withRemovals = (of: ProgramState) => ({
      ...engine(of),
      removeExerciseFromDay: async (_day: number, instanceId: string) => {
        const exercises = of.workouts[0].exercises;
        const index = exercises.findIndex((e) => e.instanceId === instanceId);
        last = { index, exercise: exercises[index] };
        show(
          withExercises(
            of,
            exercises.filter((_, i) => i !== index)
          )
        );
        return true;
      },
      restoreRemovedExercise: async () => {
        if (of !== current || !last) return false;
        const exercises = [...of.workouts[0].exercises];
        exercises.splice(last.index, 0, last.exercise as (typeof exercises)[0]);
        show(withExercises(of, exercises));
        return true;
      },
    });
    show(state);
  }
  const row = (name: string) =>
    screen.queryByRole("button", { name: `More options for ${name}` });
  const remove = async (name: string) => {
    fireEvent.click(row(name)!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove exercise" }));
    await screen.findByText(`Removed ${name}`);
    expect(row(name)).toBeNull();
  };

  /** Undo, and the toast gone for good. Its timer outlives the page, and
   *  would draw on one that is no longer there if this test were the file's
   *  last. And sonner says it has gone two frames later, by an id the next
   *  test's toast shares, which took that one down on a busy machine. */
  const undo = async (name: string) => {
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(row(name)).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.queryByText(`Removed ${name}`)).toBeNull()
    );
    await act(
      () =>
        new Promise<void>((gone) => {
          requestAnimationFrame(() => requestAnimationFrame(() => gone()));
        })
    );
  };

  it("brings a removed exercise back from the toast's Undo", async () => {
    const { name } = state.workouts[0].exercises[0];
    removable();
    await remove(name);
    await undo(name);
  });

  it("offers Undo for the last exercise removed alone", async () => {
    const [first, second] = state.workouts[0].exercises;
    removable();
    await remove(first.name);
    await remove(second.name);
    await waitFor(() =>
      expect(screen.queryByText(`Removed ${first.name}`)).toBeNull()
    );
    await undo(second.name);
    expect(row(first.name)).toBeNull();
  });

  it("reorders the exercises from its header, and Done ends it", () => {
    open("/program/lift/0");
    const exercise = state.workouts[0].exercises[0].name;
    fireEvent.click(screen.getByRole("button", { name: "Reorder exercises" }));
    // Drag mode: the rows take their handles, and the menus give way.
    expect(
      screen.queryByRole("button", { name: `More options for ${exercise}` })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(
      screen.getByRole("button", { name: `More options for ${exercise}` })
    ).toBeInTheDocument();
  });

  it("opens Add exercise for its own day", () => {
    open("/program/lift/0");
    fireEvent.click(screen.getByRole("button", { name: "Add exercise" }));
    expect(
      screen.getByRole("dialog", { name: "Add exercise" })
    ).toBeInTheDocument();
  });

  it("adapts today's workout non-destructively via Switch gym", async () => {
    open("/program/lift/0");
    const storedIds = state.workouts[0].exercises.map((e) => e.exerciseId);

    fireEvent.click(screen.getByRole("button", { name: "Manage session" }));
    fireEvent.click(screen.getByRole("button", { name: /Switch gym/i }));
    // The gyms are a chunk of their own, which a busy run takes over the
    // default second to load.
    const travelBtn = await screen.findByRole(
      "button",
      { name: /Travel \/ bodyweight/i },
      { timeout: 20_000 }
    );
    fireEvent.click(travelBtn);
    fireEvent.click(
      screen.getByRole("button", { name: "Start at Travel / bodyweight" })
    );

    expect(
      await screen.findByText(`Workout for ${names()[0]}`)
    ).toBeInTheDocument();
    expect(h.session?.draftScope).toBe("gym:travel-bodyweight");
    expect(h.session?.progressionBaseline?.map((e) => e.exerciseId)).toEqual(
      storedIds
    );
    // Stored plan day was never mutated
    expect(state.workouts[0].exercises.map((e) => e.exerciseId)).toEqual(
      storedIds
    );
  });

  it("goes back to Train on that day when it was opened from outside the app", () => {
    open("/program/lift/1");
    fireEvent.click(screen.getByRole("link", { name: "Back to Train" }));
    expect(screen.getByTestId("address")).toHaveTextContent(
      "/program?tab=lift&day=1"
    );
  });

  it("sends a day the plan does not have to Train", () => {
    open("/program/lift/9");
    expect(screen.getByTestId("address")).toHaveTextContent(/^\/program$/);
  });

  it("opens at its top", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    open("/program/lift/0");
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    scrollTo.mockRestore();
  });
});

describe("going back from a lift's page opened from Train", () => {
  /* Home, then Train on that day, then the lift's page, as the app's own
     history holds them: Back goes one step, to Train. */
  const train = "/program?tab=lift&day=1";
  beforeEach(() => {
    // `cameFromInApp`: the router keeps each entry's place on it.
    window.history.replaceState({ idx: 2 }, "");
  });
  afterEach(() => {
    window.history.replaceState(null, "");
  });

  it("goes back one step, to Train, however often Train is tapped", async () => {
    render(
      <MemoryRouter
        initialEntries={["/", train, "/program/lift/1"]}
        initialIndex={2}
      >
        <Routes>
          <Route path="/" element={<Address />} />
          <Route path="/program" element={<Address />} />
          <Route
            path="/program/lift/:day"
            element={
              <>
                <LiftSession />
                <Address />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: "Back to Train" });
    fireEvent.click(link);
    fireEvent.click(link);
    await waitFor(() =>
      expect(screen.getByTestId("address")).toHaveTextContent(train)
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId("address")).toHaveTextContent(train);
  });
});
