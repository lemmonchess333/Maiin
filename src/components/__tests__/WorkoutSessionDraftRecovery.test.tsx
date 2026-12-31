import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { StrictMode, useState, type ComponentProps } from "react";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { BackDismissProvider } from "@/lib/BackDismissProvider";
import { useBackDismiss, useBackDismissController } from "@/lib/backDismiss";
import type { Workout } from "@/lib/savedWorkouts";
import {
  resetFirestore,
  readDoc,
  seedFirestore,
  failNextFirestore,
  allPaths,
} from "@/test/firestoreHarness";

const h = vi.hoisted(() => ({
  user: { uid: "strength-audit" },
  signedIn: true,
  error: vi.fn(),
  success: vi.fn(),
  message: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: {
    get currentUser() {
      return h.signedIn ? h.user : null;
    },
  },
}));
vi.mock("@/lib/auth", () => {
  const getProfile = () => ({
    uid: h.user.uid,
    weight: 80,
    experience: "beginner",
    autoRestTimer: false,
  });
  return {
    useAuth: () => ({
      user: h.user,
      profile: getProfile(),
    }),
    useProfileSelector: (sel: (p: ReturnType<typeof getProfile>) => unknown) =>
      sel(getProfile()),
    useUidForStorageKey: () => h.user.uid,
    useUid: () => h.user.uid,
  };
});
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({}),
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
vi.mock("@/lib/restTimerNotification", () => ({
  restNotificationDelaySeconds: () => 0,
  scheduleRestEndNotification: vi.fn(),
  cancelRestEndNotification: vi.fn(),
}));
vi.mock("@/components/workout/PlateCalculatorSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/workout/SessionShareRow", () => ({
  default: () => null,
}));

import WorkoutSession from "@/components/WorkoutSession";
import Routine from "@/pages/Routine";
import { completeLift, liftSessionDay } from "@/lib/liftCompletion";
import { toSessionProgression } from "@/features/program/sessionCompletion";
import { advanceWeek } from "@/features/program/programEngine";
import {
  normalizeProgramState,
  type ProgramState,
} from "@/features/program/programTypes";
import { workoutCompletionDayIdentity } from "@/lib/workoutCompletion";
import { addLocalDays, localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { openLiftActivity } from "@/lib/liftActivityLink";
import { listWorkoutDrafts } from "@/hooks/useWorkoutDraft";
import { resumableWorkout, workoutInProgress } from "@/lib/sessionsInFlight";
import { sessionDayContext } from "@/features/program/sessionDay";
import { flushQueue, getQueueLength, unsyncedCounts } from "@/lib/offlineQueue";
import {
  doneChip,
  logButton,
  logNamedSet,
  logOutstandingSet,
  setField,
} from "@/test/workoutScreen";

const day: ComponentProps<typeof WorkoutSession>["day"] = {
  dayName: "Audit strength",
  dayType: "upper",
  completed: false,
  exercises: [
    {
      exerciseId: "audit-press",
      instanceId: "audit-press-1",
      name: "Audit press",
      movementCategory: "horizontal_push",
      sets: 3,
      reps: 8,
      weight: 0,
      restSeconds: 0,
      progressionType: "linear",
      lastSuccessfulWeight: 0,
      lastAttemptedWeight: 0,
      consecutiveFailures: 0,
      plateauCount: 0,
      performanceHistory: [],
      lastPerformance: { sets: 3, reps: 8, weight: 0, completed: false },
    },
  ],
};
const props = {
  day,
  dayIndex: -1,
  draftScope: "routine:audit",
  draftEpoch: 0,
  onClose: vi.fn(),
  onCompleteDay: vi.fn<ComponentProps<typeof WorkoutSession>["onCompleteDay"]>(
    async (_index, done) =>
      completeLift({
        uid: h.user.uid,
        author: {},
        source: "routine",
        completionId: done.completionId,
        startedAt: done.startedAt,
        ran: done.prescription?.exercises ?? day.exercises,
        setLogs: done.setLogs,
        exerciseNotes: done.exerciseNotes,
        durationMinutes: done.durationMinutes,
        bodyweightKg: 80,
        title: day.dayName,
        notes: day.dayName,
      })
  ),
};
/** Discard deletes the kept sets, so it is asked twice. */
function startFresh() {
  fireEvent.click(screen.getByRole("button", { name: "Discard workout…" }));
  confirmAfterReading("Delete and start fresh");
}

function confirmAfterReading(name: string) {
  const read = performance.now() + 1000;
  const clock = vi.spyOn(performance, "now").mockReturnValue(read);
  try {
    fireEvent.click(screen.getByRole("button", { name }));
  } finally {
    clock.mockRestore();
  }
}

async function open(
  overrides: Partial<ComponentProps<typeof WorkoutSession>> = {}
) {
  let session: ReturnType<typeof render>;
  await act(async () => {
    session = render(<WorkoutSession {...props} {...overrides} />);
  });
  return session!;
}
function draft() {
  const key = Object.keys(localStorage).find((key) =>
    key.startsWith("tropos_workout_draft:v2:")
  );
  return key ? JSON.parse(localStorage.getItem(key)!) : null;
}
/** Logs every set still to do, one at a time by the screen's button,
 *  until the finish screen is up. */
function logRemainingSets() {
  for (let guard = 0; guard < 10; guard++) {
    if (screen.queryByRole("button", { name: "Save workout" })) break;
    if (!screen.queryByRole("button", { name: /^Log (set|warm-up)\b/ })) break;
    fireEvent.click(logButton());
  }
}
async function finishRemaining() {
  logRemainingSets();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save workout" })).toBeVisible()
  );
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Done" })).toBeVisible()
  );
  const done = props.onCompleteDay.mock.calls.at(-1)![1];
  const saved = readDoc(
    `users/${h.user.uid}/workouts/routine-${done.completionId}`
  );
  expect(saved).toBeDefined();
  return saved as unknown as Workout;
}
beforeEach(() => {
  cleanup();
  localStorage.clear();
  resetFirestore();
  vi.clearAllMocks();
  h.signedIn = true;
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

it("can retry a failed online empty workout after leaving its finish screen", async () => {
  const complete: ComponentProps<
    typeof WorkoutSession
  >["onCompleteDay"] = async (_index, done) =>
    completeLift({
      uid: h.user.uid,
      author: {},
      source: "free",
      completionId: done.completionId,
      startedAt: done.startedAt,
      ran: done.prescription?.exercises ?? day.exercises,
      setLogs: done.setLogs,
      exerciseNotes: done.exerciseNotes,
      durationMinutes: done.durationMinutes,
      bodyweightKg: 80,
      title: "Workout",
      notes: "Workout",
    });
  const view = await open({
    draftScope: "empty:failed-free-session",
    dayIndex: -2,
    onCompleteDay: complete,
  });
  expect(navigator.onLine).toBe(true);
  failNextFirestore("commit", { code: "unavailable" });
  for (let i = 0; i < 3; i++) logOutstandingSet(0);
  const save = await screen.findByRole("button", { name: "Save workout" });
  await act(async () => {
    fireEvent.click(save);
  });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Retry sync" })).toBeVisible()
  );
  const retained = draft();
  expect(retained.completionPending).toBe(true);
  expect(getQueueLength(h.user.uid)).toBe(1);
  expect(unsyncedCounts(h.user.uid).failed).toBe(1);
  view.unmount();
  // Global retry needs no old URL or mutable plan/routine reconstruction.
  await act(async () => {
    await flushQueue({} as never, h.user.uid);
  });
  expect(
    readDoc(`users/${h.user.uid}/workouts/free-${retained.completionId}`)
  ).toMatchObject({
    source: "free",
    completionId: retained.completionId,
    notes: "Workout",
    exercises: [{ sets: [{ reps: 8 }, { reps: 8 }, { reps: 8 }] }],
  });
  expect(getQueueLength(h.user.uid)).toBe(0);
  expect(readDoc(`users/${h.user.uid}/stats/prMap`)?.invalidated).toBe(true);
  expect(draft()).toBeNull();
  await flushQueue({} as never, h.user.uid);
  expect(allPaths().filter((path) => path.includes("/workouts/"))).toHaveLength(
    1
  );
});

it("requires an explicit recovery choice and safely leaves the workout on modal dismissal", async () => {
  const session = await open();
  fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
  await waitFor(() => expect(draft()?.setLogs[0][0].completed).toBe(true));
  session.unmount();
  const preserved = draft();
  const onClose = vi.fn(() => resumed.unmount());
  const resumed = await open({ onClose });

  const prompt = screen.getByRole("dialog", { name: /^Resume .+\?$/ });
  // Nothing behind it can be reached until it is answered.
  expect(screen.queryByRole("button", { name: "Close workout" })).toBeNull();
  // How far it got, then the set it goes back to.
  expect(prompt).toHaveAccessibleDescription(/^1\/\d+ sets · \d+:\d\d/);
  expect(prompt).toHaveTextContent(/Next · set 2 of \d/);
  expect(
    within(prompt).getByRole("button", { name: "Resume workout" })
  ).toHaveFocus();
  // Mount refreshes the checkpoint timestamp without changing the workout.
  expect(draft()).toEqual({ ...preserved, savedAt: expect.any(Number) });
  const beforeDismissal = draft();

  fireEvent.keyDown(document, { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(draft()).toEqual(beforeDismissal);
  expect(props.onCompleteDay).not.toHaveBeenCalled();
});

/* Leaving keeps a workout that has a draft, and says so: Home and Train
   offer it back with Resume, a programme day's and a routine's alike,
   which carries on without asking again. */
const KEPT = [
  "Workout kept",
  { id: "workout-kept", description: "Resume it from Home or Train." },
] as const;
/** Open the workout as a page does: leaving it takes the screen away. */
async function openLeaving(
  overrides: Partial<ComponentProps<typeof WorkoutSession>> = {}
) {
  const view: { current?: ReturnType<typeof render> } = {};
  view.current = await open({
    ...overrides,
    onClose: () => view.current?.unmount(),
  });
}
/** The "Workout kept" toasts so far. */
function keptSaid() {
  return h.message.mock.calls.filter(([title]) => title === "Workout kept");
}
/** Let what the screen says as it goes land. */
async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
async function doFirstSet() {
  fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
  await waitFor(() => expect(draft()?.setLogs[0][0].completed).toBe(true));
}

it("says the workout is kept when it is closed with a set done, and only then", async () => {
  await openLeaving();
  fireEvent.click(screen.getByRole("button", { name: "Close workout" }));
  await settle();
  expect(screen.queryByRole("button", { name: "Close workout" })).toBeNull();
  expect(keptSaid()).toEqual([]);

  await openLeaving();
  await doFirstSet();
  fireEvent.click(screen.getByRole("button", { name: "Close workout" }));
  await waitFor(() => expect(keptSaid()).toEqual([KEPT]));
  expect(draft()?.setLogs[0][0].completed).toBe(true);

  // A programme day's workout says the same.
  h.message.mockClear();
  await openLeaving({ draftScope: "programme", dayIndex: 0 });
  await doFirstSet();
  fireEvent.click(screen.getByRole("button", { name: "Close workout" }));
  await waitFor(() => expect(keptSaid()).toEqual([KEPT]));
});

describe("every way out of a kept workout says so, once", () => {
  let back: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    window.history.replaceState({}, "", "/program");
    // The browser answers the provider's own Back with a popstate, which
    // it must not take for the person's.
    back = vi
      .spyOn(window.history, "back")
      .mockImplementation(() =>
        window.dispatchEvent(new PopStateEvent("popstate"))
      );
  });
  afterEach(() => back.mockRestore());

  /** Train: the session is opened over the page, and Back closes it. */
  function Train(sessionProps: Partial<ComponentProps<typeof WorkoutSession>>) {
    const [open, setOpen] = useState(true);
    const close = () => setOpen(false);
    useBackDismiss(open, close);
    const { dispatchBack } = useBackDismissController();
    return (
      <>
        {/* What the Android back button calls. */}
        <button type="button" onClick={() => dispatchBack()}>
          Android back
        </button>
        {open ? (
          <WorkoutSession
            {...props}
            draftScope="programme"
            dayIndex={0}
            {...sessionProps}
            onClose={close}
          />
        ) : (
          <p>Train</p>
        )}
      </>
    );
  }
  async function openTrain() {
    await act(async () => {
      render(
        <BackDismissProvider>
          <Train />
        </BackDismissProvider>
      );
    });
  }

  it("Train's Back in the browser", async () => {
    await openTrain();
    await doFirstSet();
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(await screen.findByText("Train")).toBeInTheDocument();
    await waitFor(() => expect(keptSaid()).toEqual([KEPT]));
    await settle();
    expect(keptSaid()).toHaveLength(1);
  });

  it("Close, which goes back over its own history entry", async () => {
    await openTrain();
    await doFirstSet();
    fireEvent.click(screen.getByRole("button", { name: "Close workout" }));
    expect(await screen.findByText("Train")).toBeInTheDocument();
    await waitFor(() => expect(back).toHaveBeenCalledOnce());
    await settle();
    expect(keptSaid()).toEqual([KEPT]);
  });

  it("the Android back button", async () => {
    await openTrain();
    await doFirstSet();
    fireEvent.click(screen.getByRole("button", { name: "Android back" }));
    expect(await screen.findByText("Train")).toBeInTheDocument();
    await waitFor(() => expect(keptSaid()).toEqual([KEPT]));
  });

  it("Back from a routine's page, which leaves the page", async () => {
    function DeviceBack() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate(-1)}>
          Device back
        </button>
      );
    }
    await act(async () => {
      render(
        <MemoryRouter initialEntries={["/program", "/routine/audit"]}>
          <DeviceBack />
          <Routes>
            <Route path="/program" element={<p>Train</p>} />
            <Route
              path="/routine/:routineId"
              element={<WorkoutSession {...props} />}
            />
          </Routes>
        </MemoryRouter>
      );
    });
    await doFirstSet();
    fireEvent.click(screen.getByRole("button", { name: "Device back" }));
    expect(await screen.findByText("Train")).toBeInTheDocument();
    await waitFor(() => expect(keptSaid()).toEqual([KEPT]));
  });

  it("nothing for a workout finished, or started afresh with nothing done", async () => {
    await openLeaving();
    await doFirstSet();
    await finishRemaining();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await settle();
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
    expect(keptSaid()).toEqual([]);

    // Kept, then opened again and started afresh.
    const first = await open();
    await doFirstSet();
    first.unmount();
    await waitFor(() => expect(keptSaid()).toEqual([KEPT]));
    h.message.mockClear();
    await openLeaving();
    startFresh();
    expect(draft()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close workout" }));
    await settle();
    expect(screen.queryByRole("button", { name: "Close workout" })).toBeNull();
    expect(keptSaid()).toEqual([]);
  });

  it("nothing on opening a kept workout, though development sets every effect up twice", async () => {
    const first = await open();
    await doFirstSet();
    first.unmount();
    await waitFor(() => expect(keptSaid()).toHaveLength(1));
    h.message.mockClear();

    let resumed: ReturnType<typeof render>;
    await act(async () => {
      resumed = render(
        <StrictMode>
          <WorkoutSession {...props} resumeDraft />
        </StrictMode>
      );
    });
    await settle();
    expect(
      screen.getByRole("button", { name: "Edit completed set 1" })
    ).toBeInTheDocument();
    expect(keptSaid()).toEqual([]);
    resumed!.unmount();
    await waitFor(() => expect(keptSaid()).toEqual([KEPT]));
  });

  it("takes the toast away when Resume opens the workout again", async () => {
    const first = await open();
    await doFirstSet();
    first.unmount();
    await waitFor(() => expect(keptSaid()).toEqual([KEPT]));
    h.dismiss.mockClear();

    // Resume within the toast's few seconds: it would sit over Log.
    await act(async () => {
      render(<WorkoutSession {...props} resumeDraft />);
    });
    expect(h.dismiss).toHaveBeenCalledWith(KEPT[1].id);
    expect(
      screen.getByRole("button", { name: "Edit completed set 1" })
    ).toBeInTheDocument();
  });

  it("nothing once the account has signed out", async () => {
    const first = await open();
    await doFirstSet();
    h.signedIn = false;
    first.unmount();
    await settle();
    expect(draft()?.setLogs[0][0].completed).toBe(true);
    expect(keptSaid()).toEqual([]);
  });
});

it("opened from Resume, carries on with the draft without asking", async () => {
  const session = await open();
  fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
  await waitFor(() => expect(draft()?.setLogs[0][0].completed).toBe(true));
  session.unmount();
  await open({ resumeDraft: true });
  expect(
    screen.queryByRole("dialog", { name: /^Resume .+\?$/ })
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Edit completed set 1" })
  ).toBeInTheDocument();
});

it.each(["active", "paused", "expired"])(
  "opens the right set on a cold Lock Screen tap with an %s rest",
  async (state) => {
    const session = await open();
    fireEvent.click(logButton());
    fireEvent.click(screen.getByRole("button", { name: "Start rest timer" }));
    if (state === "paused") {
      fireEvent.click(
        screen.getByRole("button", { name: /Rest time remaining/ })
      );
      fireEvent.click(screen.getByRole("button", { name: "Pause timer" }));
    }
    const saved = draft();
    session.unmount();
    localStorage.setItem(
      "tropos.liftActivity:" + h.user.uid,
      saved.completionId
    );
    const now = vi
      .spyOn(Date, "now")
      .mockReturnValue(
        saved.restStartedAt +
          (state === "active" ? 500 : saved.restTarget * 1000 + 10_000)
      );
    try {
      expect(await openLiftActivity(h.user.uid, () => true)).toBe(
        "/routine/audit?resume=1"
      );
      await open({ resumeDraft: true });
      if (state === "expired") {
        expect(
          screen.queryByRole("dialog", { name: "Between sets" })
        ).toBeNull();
        expect(
          screen.getByRole("button", { name: /^Log set 2/ })
        ).toBeInTheDocument();
      } else {
        const dial = within(
          screen.getByRole("dialog", { name: "Between sets" })
        );
        expect(
          dial.getByRole("button", {
            name: state === "paused" ? "Resume timer" : "Pause timer",
          })
        ).toBeInTheDocument();
      }
      expect(draft().setLogs).toEqual(saved.setLogs);
      expect(draft().restStartedAt).toBe(saved.restStartedAt);
    } finally {
      now.mockRestore();
    }
  }
);

it("recovers the paused dial and its logged set, even after the old deadline", async () => {
  const session = await open();
  fireEvent.click(logButton());
  const launch = () => {
    fireEvent.click(
      screen.getByRole("button", { name: /Rest time remaining/ })
    );
    return within(screen.getByRole("dialog", { name: "Between sets" }));
  };
  fireEvent.click(screen.getByRole("button", { name: "Start rest timer" }));
  fireEvent.click(launch().getByRole("button", { name: "Pause timer" }));
  const frozen = draft();
  expect(frozen.restPausedAt).toEqual(expect.any(Number));
  expect(frozen.restSavedSet).toMatchObject({ exIdx: 0, setIdx: 0 });
  const time = screen.getByRole("timer", {
    name: "Rest time remaining",
  }).textContent;
  session.unmount();
  const now = vi
    .spyOn(Date, "now")
    .mockReturnValue(frozen.restPausedAt + 300000);
  try {
    await open({ resumeDraft: true });
    const resumed = launch();
    expect(resumed.getByRole("timer")).toHaveTextContent(time!);
    expect(
      resumed.getByRole("button", { name: /Set 1 logged.*Edit/ })
    ).toBeEnabled();
    fireEvent.click(resumed.getByRole("button", { name: "Resume timer" }));
    expect(draft().restStartedAt).toBe(frozen.restStartedAt + 300000);
    expect(draft().restPausedAt).toBeUndefined();
  } finally {
    now.mockRestore();
  }
});

it("keeps a failed correction in the editor, then updates only the original set", async () => {
  await open();
  fireEvent.click(logButton());
  fireEvent.click(screen.getByRole("button", { name: "Start rest timer" }));
  const initial = draft();
  fireEvent.click(screen.getByRole("button", { name: /Rest time remaining/ }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Between sets" })).getByRole(
      "button",
      { name: /Set 1 logged.*Edit/ }
    )
  );
  const reps = await screen.findByRole("textbox", { name: "Reps" });
  fireEvent.change(reps, { target: { value: "6" } });
  const save = () =>
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Full");
  });
  try {
    save();
    expect(
      await screen.findByText(/Couldn’t save this correction/)
    ).toBeInTheDocument();
    expect(reps).toHaveValue("6");
    expect(draft().setLogs).toEqual(initial.setLogs);
  } finally {
    full.mockRestore();
  }
  save();
  await waitFor(() => expect(draft().setLogs[0][0].reps).toBe(6));
  expect(draft().setLogs[0].slice(1)).toEqual(initial.setLogs[0].slice(1));
  expect(draft().restStartedAt).toBe(initial.restStartedAt);
  expect(draft().restTarget).toBe(initial.restTarget);
});

it("control: a corrected completed set survives real remount and reaches the actual saved workout", async () => {
  const session = await open();
  fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
  await waitFor(() => expect(draft()?.setLogs[0][0].completed).toBe(true));
  fireEvent.click(screen.getByRole("button", { name: "Edit completed set 1" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Reps" }), {
    target: { value: "6" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(draft()?.setLogs[0][0].reps).toBe(6));
  session.unmount();
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Resume workout" }));
  expect(doneChip("Set 1")).toBeInTheDocument();
  expect(setField("Set 1", "reps")).toHaveValue(6);
  const saved = await finishRemaining();
  expect(
    saved.exercises[0].sets.map((set: { reps: number }) => set.reps)
  ).toEqual([6, 8, 8]);
  expect(draft()).toBeNull();
});

it("undoing the only completed set must not resurrect that unperformed set in the saved workout after interruption", async () => {
  const session = await open();
  fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
  await waitFor(() => expect(draft()?.setLogs[0][0].completed).toBe(true));
  fireEvent.click(screen.getByRole("button", { name: "Undo last set" }));
  expect(setField("Set 1", "reps")).toBeEnabled();
  session.unmount();
  await open();
  const resumed = screen.queryByRole("button", { name: "Resume workout" });
  if (resumed) fireEvent.click(resumed);
  // Perform only sets 2 and 3: set 1 was explicitly undone and never done.
  logNamedSet("Set 2");
  logNamedSet("Set 3");
  const finish = screen.queryByRole("button", {
    name: "Finish workout",
  });
  if (finish) fireEvent.click(finish);
  const saved = await finishRemaining();
  expect(saved.exercises[0].sets).toHaveLength(2);
});

it("counter-control: Undo persists correctly while a different completed set remains", async () => {
  const session = await open();
  fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
  fireEvent.click(screen.getByRole("button", { name: /^Log set 2\b/ }));
  await waitFor(() =>
    expect(
      draft()?.setLogs[0].filter((set: { completed: boolean }) => set.completed)
    ).toHaveLength(2)
  );
  fireEvent.click(screen.getByRole("button", { name: "Undo last set" }));
  await waitFor(() =>
    expect(
      draft()?.setLogs[0].map((set: { completed: boolean }) => set.completed)
    ).toEqual([true, false, false])
  );
  session.unmount();
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Resume workout" }));
  expect(doneChip("Set 1")).toBeInTheDocument();
  expect(setField("Set 2", "reps")).toBeEnabled();
});

it("keeps entered values before completing the first set", async () => {
  const session = await open();
  fireEvent.change(setField("Set 1", "weight"), {
    target: { value: "12.5" },
  });
  fireEvent.change(setField("Set 1", "reps"), {
    target: { value: "6" },
  });
  await waitFor(() => expect(draft()?.setLogs[0][0].weight).toBe(12.5));
  expect(draft().setLogs[0][0]).toMatchObject({ reps: 6, completed: false });
  session.unmount();
  await open({ resumeDraft: true });
  expect(setField("Set 1", "weight")).toHaveValue("12.5");
  expect(setField("Set 1", "reps")).toHaveValue(6);
  expect(screen.queryByRole("dialog", { name: /^Resume .+\?$/ })).toBeNull();
});

it("keeps a note entered before completing any set", async () => {
  const session = await open();
  fireEvent.change(screen.getByRole("textbox", { name: "Exercise notes" }), {
    target: { value: "Rack pin 4" },
  });
  await waitFor(() => expect(draft()?.exerciseNotes[0]).toBe("Rack pin 4"));
  session.unmount();
  await open({ resumeDraft: true });
  expect(screen.getByRole("textbox", { name: "Exercise notes" })).toHaveValue(
    "Rack pin 4"
  );
});

it("debounces rapid note typing and flushes synchronously when the tab hides", async () => {
  const session = await open();
  await doFirstSet();
  const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
  const originalVisibility = Object.getOwnPropertyDescriptor(
    document,
    "visibilityState"
  );
  try {
    const notes = screen.getByRole("textbox", { name: "Exercise notes" });
    fireEvent.change(notes, { target: { value: "P" } });
    fireEvent.change(notes, { target: { value: "Pi" } });
    fireEvent.change(notes, { target: { value: "Pin 5" } });
    // Typing alone does not write synchronously on every keystroke.
    expect(setItemSpy).not.toHaveBeenCalled();

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(draft()?.exerciseNotes[0]).toBe("Pin 5");
  } finally {
    if (originalVisibility) {
      Object.defineProperty(document, "visibilityState", originalVisibility);
    } else {
      delete (document as { visibilityState?: unknown }).visibilityState;
    }
    setItemSpy.mockRestore();
    session.unmount();
  }
});

it("keeps an added set before completing any set", async () => {
  const session = await open();
  fireEvent.click(screen.getByRole("button", { name: "Add set" }));
  await waitFor(() => expect(draft()?.setLogs[0]).toHaveLength(4));
  session.unmount();
  await open({ resumeDraft: true });
  expect(setField("Set 4", "reps")).toHaveValue(8);
});

it("keeps entered values after undoing the last completion, and Start fresh still retires that draft", async () => {
  const session = await open();
  fireEvent.click(screen.getByRole("button", { name: /^Log set 1\b/ }));
  await waitFor(() => expect(draft()?.setLogs[0][0].completed).toBe(true));
  fireEvent.click(screen.getByRole("button", { name: "Undo last set" }));
  fireEvent.change(setField("Set 1", "weight"), {
    target: { value: "12.5" },
  });
  fireEvent.change(setField("Set 1", "reps"), {
    target: { value: "6" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Exercise notes" }), {
    target: { value: "Machine pin 4" },
  });
  session.unmount();
  const resumed = await open();
  fireEvent.click(screen.getByRole("button", { name: "Resume workout" }));
  expect(setField("Set 1", "reps")).toBeEnabled();
  expect(setField("Set 1", "reps")).toHaveValue(6);
  expect(setField("Set 1", "weight")).toHaveValue("12.5");
  expect(screen.getByRole("textbox", { name: "Exercise notes" })).toHaveValue(
    "Machine pin 4"
  );
  resumed.unmount();
  await open();
  startFresh();
  expect(draft()).toBeNull();
  expect(setField("Set 1", "weight")).toHaveValue("");
  expect(setField("Set 1", "weight")).toHaveAttribute("placeholder", "0");
  expect(setField("Set 1", "reps")).toHaveValue(8);
  expect(screen.getByRole("textbox", { name: "Exercise notes" })).toHaveValue(
    ""
  );
  fireEvent.change(setField("Set 1", "reps"), {
    target: { value: "7" },
  });
  await waitFor(() => expect(draft()?.setLogs[0][0].reps).toBe(7));
});

/* Owner, 26 December 2026: one tap on "Start fresh", beside Resume, deleted a
   whole workout. It asks first, and every way out of the question keeps it. */
it("asks before Discard deletes anything, and keeps the workout unless told twice", async () => {
  const session = await open();
  await doFirstSet();
  session.unmount();
  await open();
  const ask = () =>
    fireEvent.click(screen.getByRole("button", { name: "Discard workout…" }));

  ask();
  expect(
    screen.getByRole("alertdialog", { name: /^Delete .+\?$/ })
  ).toHaveTextContent(
    "The set you logged will be deleted. This can’t be undone."
  );
  expect(draft()?.setLogs[0][0].completed).toBe(true);
  // The answer that keeps it is the one a stray Enter gives.
  expect(screen.getByRole("button", { name: "Keep workout" })).toHaveFocus();

  fireEvent.click(screen.getByRole("button", { name: "Keep workout" }));
  expect(
    screen.getByRole("dialog", { name: /^Resume .+\?$/ })
  ).toBeInTheDocument();
  expect(draft()?.setLogs[0][0].completed).toBe(true);

  ask();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(
    screen.getByRole("dialog", { name: /^Resume .+\?$/ })
  ).toBeInTheDocument();
  expect(draft()?.setLogs[0][0].completed).toBe(true);

  // A stray second tap on Discard must leave the draft untouched.
  ask();
  fireEvent.click(
    screen.getByRole("button", { name: "Delete and start fresh" })
  );
  expect(
    screen.getByRole("alertdialog", { name: /^Delete .+\?$/ })
  ).toBeInTheDocument();
  expect(draft()?.setLogs[0][0].completed).toBe(true);
  confirmAfterReading("Delete and start fresh");
  expect(draft()).toBeNull();
  expect(screen.queryByRole("dialog", { name: /^Resume .+\?$/ })).toBeNull();
});

it.each(["closing", "reopened"])(
  "protects kept sets from a second tap when the question is %s",
  async (state) => {
    const session = await open();
    await doFirstSet();
    session.unmount();
    await open();
    const ask = () =>
      fireEvent.click(screen.getByRole("button", { name: "Discard workout…" }));
    const remove = () =>
      screen.getByRole("button", { name: "Delete and start fresh" });
    const start = performance.now();
    const clock = vi.spyOn(performance, "now").mockReturnValue(start);
    try {
      ask();
      const oldButton = remove();
      // Read the first question, choose Keep, then tap during its exit.
      clock.mockReturnValue(start + 1000);
      fireEvent.click(screen.getByRole("button", { name: "Keep workout" }));
      clock.mockReturnValue(start + 1040);
      if (state === "reopened") ask();
      clock.mockReturnValue(start + 1160);
      fireEvent.click(state === "closing" ? oldButton : remove());
      expect(draft()?.setLogs[0][0].completed).toBe(true);
      if (state === "reopened") {
        clock.mockReturnValue(start + 2040);
        fireEvent.click(remove());
        expect(draft()).toBeNull();
      }
    } finally {
      clock.mockRestore();
    }
  }
);

/* Another workout left half done, as this one is opened over it: two can be
   under way at once, so none of the answers loses one but Discard. */
describe("a workout opened over another left unfinished", () => {
  const push = { draftScope: "programme", dayIndex: 0, dayLabel: "Push A" };
  const legs = {
    draftScope: "programme",
    dayIndex: 1,
    day: { ...props.day, dayName: "Legs — Quad Focus" },
    dayLabel: "Legs A",
  };
  const kept = () => listWorkoutDrafts(h.user.uid);
  async function openOver(answer?: string) {
    const first = await open(push);
    await doFirstSet();
    first.unmount();
    const onResumeOther = vi.fn();
    const onClose = vi.fn();
    await open({ ...legs, onResumeOther, onClose });
    const sheet = screen.getByRole("dialog", { name: "Resume Push A?" });
    if (answer)
      fireEvent.click(within(sheet).getByRole("button", { name: answer }));
    return { onResumeOther, onClose };
  }
  const gone = () =>
    waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Resume Push A?" })
      ).toBeNull()
    );

  it("goes back to the other, at its own address", async () => {
    const { onResumeOther } = await openOver("Resume workout");
    expect(onResumeOther).toHaveBeenCalledExactlyOnceWith(
      "/program?day=0&resume=1"
    );
  });

  it("starts this one with the other kept", async () => {
    await openOver("Start Legs A");
    await gone();
    expect(kept()).toHaveLength(1);
  });

  it("deletes the other only when told twice, and starts this one", async () => {
    await openOver("Discard workout…");
    expect(
      screen.getByRole("alertdialog", { name: "Delete Push A?" })
    ).toBeInTheDocument();
    expect(kept()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Delete workout" }));
    expect(kept()).toHaveLength(1);
    confirmAfterReading("Delete workout");
    await gone();
    expect(kept()).toHaveLength(0);
  });

  it("does not ask with nothing done in the other, or on Resume", async () => {
    const first = await open(push);
    first.unmount();
    const second = await open({ ...legs, onResumeOther: vi.fn() });
    expect(screen.queryByRole("dialog")).toBeNull();
    second.unmount();
    const again = await open(push);
    await doFirstSet();
    again.unmount();
    await open({ ...legs, onResumeOther: vi.fn(), resumeDraft: true });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not offer a day of another plan week, which Resume could not open", async () => {
    const first = await open({ ...push, draftEpoch: 11 });
    await doFirstSet();
    first.unmount();
    await open({ ...legs, draftEpoch: 12, onResumeOther: vi.fn() });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("goes back to where the person was from the close button", async () => {
    const { onClose, onResumeOther } = await openOver("Close sheet");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onResumeOther).not.toHaveBeenCalled();
    expect(kept()).toHaveLength(1);
  });
});

/* A routine's workout under way. Home's and Train's strip offers it from
   the draft the routine's page kept, and its Resume opens the page, which
   carries on without asking again. The page and the reader both build the
   session from `routineSession.ts`; this pins that they agree. */
describe("a routine's workout, resumed from the In progress strip", () => {
  const ROUTINE = {
    name: "Audit routine",
    sourceActivityId: "a1",
    sourceAuthorId: h.user.uid,
    sourceAuthorName: "Me",
    exercises: [
      {
        name: "Audit press",
        exerciseId: "audit-press",
        summary: "3×8",
        setCount: 3,
        targetReps: 8,
        targetWeightKg: 0,
      },
    ],
  };
  function Address() {
    const { pathname, search } = useLocation();
    return <p data-testid="address">{pathname + search}</p>;
  }
  async function openRoutinePage(at: string) {
    await act(async () => {
      render(
        <MemoryRouter initialEntries={["/", at]}>
          <Address />
          <Routes>
            <Route path="/" element={<p>Home</p>} />
            <Route path="/program" element={<p>Train</p>} />
            <Route path="/routine/:routineId" element={<Routine />} />
          </Routes>
        </MemoryRouter>
      );
    });
    // Hidden while the question about an unfinished one is over it.
    await screen.findByRole("button", { name: "Close workout", hidden: true });
  }
  /** What Home and Train offer from the drafts on this phone. */
  function offered() {
    const workout = resumableWorkout(
      listWorkoutDrafts(h.user.uid),
      null,
      sessionDayContext(null, null),
      new Map([["r1", { id: "r1", ...ROUTINE }]])
    );
    return workout?.kind === "routine"
      ? workoutInProgress(workout, () => "")
      : null;
  }

  beforeEach(() => {
    seedFirestore({ [`users/${h.user.uid}/savedRoutines/r1`]: ROUTINE });
  });

  it("carries on with the routine's draft without asking, and takes the flag off the address", async () => {
    await openRoutinePage("/routine/r1");
    expect(offered()).toBeNull();
    await doFirstSet();
    fireEvent.click(screen.getByRole("button", { name: "Close workout" }));
    expect(await screen.findByText("Train")).toBeInTheDocument();
    await waitFor(() => expect(keptSaid()).toEqual([KEPT]));
    cleanup();

    const strip = offered();
    expect(strip).toEqual({
      sport: "lift",
      name: "Audit routine",
      sets: 1,
      totalSets: 3,
      elapsedSeconds: expect.any(Number),
      next: expect.objectContaining({ place: "Set 2 of 3" }),
      resumeTarget: "/routine/r1?resume=1",
    });

    await openRoutinePage(strip!.resumeTarget);
    expect(
      screen.queryByRole("dialog", { name: /^Resume .+\?$/ })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit completed set 1" })
    ).toBeInTheDocument();
    // A reload or a Back to the page asks again.
    await waitFor(() =>
      expect(screen.getByTestId("address")).toHaveTextContent(/^\/routine\/r1$/)
    );
  });

  it("opened from the routine's own row instead, asks first", async () => {
    await openRoutinePage("/routine/r1");
    await doFirstSet();
    cleanup();
    expect(offered()).not.toBeNull();

    await openRoutinePage("/routine/r1");
    expect(
      screen.getByRole("dialog", { name: /^Resume .+\?$/ })
    ).toBeInTheDocument();
  });
});

/* Audit H14 (1 December 2026): a week the rollover moved on from untrained
   keeps its number, block and days, so a lift kept on Sunday is still that
   day's on Monday and is offered back. Finished against Sunday's calendar
   week, which had gone, it saved but ticked no day and stepped no weight
   (`completionLandsOn`), resumed or started afresh alike. */
describe("a lift kept before the week rolled on untrained", () => {
  const thisWeek = localWeekKey();
  const lastWeek = localWeekKey(addLocalDays(parseLocalDate(thisWeek), -7));
  const planPath = `users/${h.user.uid}/programState/current`;
  const asDoc = (state: ProgramState) =>
    state as unknown as Record<string, unknown>;
  const lastWeeksPlan = (): ProgramState =>
    normalizeProgramState({
      weekNumber: 2,
      liftWeekKey: lastWeek,
      goal: "recomp",
      currentPhase: "progression",
      splitType: "full_body",
      workouts: [
        {
          dayName: "Full body",
          dayType: "full_body",
          completed: false,
          exercises: [
            {
              instanceId: "audit-press-1",
              exerciseId: "audit-press",
              name: "Audit press",
              movementCategory: "horizontal_push",
              sets: 3,
              reps: 5,
              weight: 0,
              restSeconds: 0,
              progressionType: "linear",
            },
          ],
        },
      ],
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      updatedAt: 0,
    } as unknown as ProgramState);

  /** Train's session of the plan's first day (`LiftSessionOverlays`),
   *  saved as `useProgram` saves it: the plan moves in the transaction
   *  that saves the workout, when the session lands on it. */
  function trainSession(
    state: ProgramState
  ): Partial<ComponentProps<typeof WorkoutSession>> {
    const stored = state.workouts[0];
    return {
      day: stored,
      dayIndex: 0,
      draftScope: "programme",
      draftEpoch: state.weekNumber,
      progressionBaseline: stored.exercises,
      programmeContext: {
        weekNumber: state.weekNumber,
        dayIndex: 0,
        dayIdentity: workoutCompletionDayIdentity(stored) ?? "",
        trainingBlockId: state.trainingBlock?.id,
        ...(state.liftWeekKey ? { liftWeekKey: state.liftWeekKey } : {}),
      },
      onCompleteDay: vi.fn<
        ComponentProps<typeof WorkoutSession>["onCompleteDay"]
      >(async (_index, done) => {
        const progression = toSessionProgression({
          ...done,
          date: liftSessionDay(done.startedAt),
        });
        return completeLift({
          uid: h.user.uid,
          author: {},
          source: "programme",
          completionId: done.completionId,
          startedAt: done.startedAt,
          ran: done.prescription?.exercises ?? stored.exercises,
          setLogs: done.setLogs,
          durationMinutes: done.durationMinutes,
          bodyweightKg: 80,
          title: stored.dayName,
          notes: stored.dayName,
          completion: done.programmeContext && {
            ...done.programmeContext,
            ...(progression ? { progression } : {}),
          },
        });
      }),
    };
  }

  /** A set done on Sunday, the app closed, and the week rolled on with
   *  nothing finished: its number held, its calendar week moved. */
  async function keptOnSunday(): Promise<ProgramState> {
    seedFirestore({ [planPath]: asDoc(lastWeeksPlan()) });
    const sunday = await open(trainSession(lastWeeksPlan()));
    await doFirstSet();
    sunday.unmount();
    const rolled = advanceWeek(lastWeeksPlan(), "beginner", thisWeek);
    expect(rolled).toMatchObject({ weekNumber: 2, liftWeekKey: thisWeek });
    seedFirestore({ [planPath]: asDoc(rolled) });
    return rolled;
  }

  async function saveEverySet() {
    logRemainingSets();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save workout" })).toBeVisible()
    );
    fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Done" })).toBeVisible()
    );
  }

  function landed(workoutId: string) {
    const plan = readDoc(planPath) as unknown as ProgramState;
    const day = plan.workouts[0];
    expect(day).toMatchObject({
      completed: true,
      completedWorkoutId: workoutId,
    });
    // Its progression: the session's record on the lift.
    expect(day.exercises[0].performanceHistory?.length).toBe(1);
    expect(readDoc(`users/${h.user.uid}/workouts/${workoutId}`)).toHaveProperty(
      "programmeCompletion"
    );
  }

  it("resumed, still lands: the day is ticked and its progression applied, and it stays dated by its start", async () => {
    await keptOnSunday();
    const kept = draft();
    const session = trainSession(readDoc(planPath) as unknown as ProgramState);
    await open(session);
    fireEvent.click(screen.getByRole("button", { name: "Resume workout" }));
    await saveEverySet();
    const done = vi.mocked(session.onCompleteDay!).mock.calls[0][1];
    expect(done.completionId).toBe(kept.completionId);
    expect(done.startedAt).toBe(kept.startedAt);
    landed(`programme-${kept.completionId}`);
    expect(
      readDoc(`users/${h.user.uid}/workouts/programme-${kept.completionId}`)
    ).toMatchObject({ date: liftSessionDay(kept.startedAt) });
  });

  it("finished on Sunday and waiting on the server, keeps Sunday's week (C9)", async () => {
    const rolled = await keptOnSunday();
    // Finished before the rollover, its save not yet acknowledged.
    const key = Object.keys(localStorage).find((k) =>
      k.startsWith("tropos_workout_draft:v2:")
    )!;
    const finished = { ...draft(), completionPending: true };
    localStorage.setItem(key, JSON.stringify(finished));
    const session = trainSession(rolled);
    await open(session);
    fireEvent.click(await screen.findByRole("button", { name: /Retry/ }));
    await waitFor(() => expect(session.onCompleteDay).toHaveBeenCalled());
    const done = vi.mocked(session.onCompleteDay!).mock.calls[0][1];
    expect(done.programmeContext?.liftWeekKey).toBe(lastWeek);
    await waitFor(() =>
      expect(
        readDoc(
          `users/${h.user.uid}/workouts/programme-${finished.completionId}`
        )
      ).toBeDefined()
    );
    expect(readDoc(planPath)).toEqual(rolled);
  });

  it("started afresh, lands on the week it is done in", async () => {
    await keptOnSunday();
    const session = trainSession(readDoc(planPath) as unknown as ProgramState);
    await open(session);
    startFresh();
    await saveEverySet();
    const done = vi.mocked(session.onCompleteDay!).mock.calls[0][1];
    expect(done.programmeContext?.liftWeekKey).toBe(thisWeek);
    landed(`programme-${done.completionId}`);
  });
});

/* Audit H15 (1 December 2026): the bests a resumed draft's sets set are
   scored into the session's records as it opens. Started afresh, the
   session kept them, so the map saved at Finish and the post's moments
   held a set nobody saved. */
it("started afresh, keeps no best from the draft it set aside", async () => {
  const exercise = { ...day.exercises[0], reps: 5, sets: 2 };
  const fiveRep = { ...day, exercises: [exercise] };
  const write = vi.fn<ComponentProps<typeof WorkoutSession>["onCompleteDay"]>(
    async (_index, done) =>
      completeLift({
        uid: h.user.uid,
        author: {},
        source: "routine",
        completionId: done.completionId,
        startedAt: done.startedAt,
        ran: done.prescription?.exercises ?? fiveRep.exercises,
        setLogs: done.setLogs,
        durationMinutes: done.durationMinutes,
        bodyweightKg: 80,
        title: fiveRep.dayName,
        notes: fiveRep.dayName,
        moments: done.moments,
      })
  );
  const recordsPath = `users/${h.user.uid}/stats/prMap`;
  const stored = {
    "Audit press": {
      "1rm": null,
      "3rm": null,
      "5rm": { weight: 60, reps: 5, date: "2026-07-01" },
      "8rm": null,
      "10rm": null,
    },
  };
  seedFirestore({
    [recordsPath]: {
      revision: 3,
      map: stored,
      sessionCounts: { "Audit press": 5 },
      volumeBest: {},
    },
  });
  // A 70 x 5 done, then the app closed.
  const first = await open({ day: fiveRep, onCompleteDay: write });
  fireEvent.change(setField("Set 1", "weight"), {
    target: { value: "70" },
  });
  fireEvent.change(setField("Set 1", "reps"), {
    target: { value: "5" },
  });
  await doFirstSet();
  first.unmount();

  // Opened again: the draft's 70 is scored as the records load.
  await open({ day: fiveRep, onCompleteDay: write });
  await waitFor(() =>
    expect(screen.getAllByText("Best").length).toBeGreaterThan(0)
  );
  startFresh();
  for (const set of [1, 2]) {
    fireEvent.change(setField(`Set ${set}`, "weight"), {
      target: { value: "50" },
    });
    fireEvent.change(setField(`Set ${set}`, "reps"), {
      target: { value: "5" },
    });
  }
  logRemainingSets();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save workout" })).toBeVisible()
  );
  fireEvent.click(screen.getByRole("button", { name: "Save workout" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Done" })).toBeVisible()
  );
  expect(write.mock.calls.at(-1)![1].moments?.prs).toEqual([]);
  await waitFor(() =>
    expect(readDoc(recordsPath)?.revision).toBeGreaterThan(3)
  );
  expect(
    (readDoc(recordsPath)?.map as typeof stored)["Audit press"]["5rm"]
  ).toEqual({ weight: 60, reps: 5, date: "2026-07-01" });
});
