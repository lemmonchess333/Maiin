import { useSyncExternalStore } from "react";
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
import {
  createMemoryRouter,
  RouterProvider,
  useLocation,
  useNavigate,
} from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "history-owner" },
    profile: { preferredDistanceUnit: "km" },
  }),
  useAuthUser: () => ({ uid: "history-owner" }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useLocalDateKey", () => ({
  useLocalDateKey: () => "2026-10-29",
}));

import TrainingHistory from "../TrainingHistory";
import {
  failNextFirestore,
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { savedRunDoc, savedWorkoutDoc } from "@/test/sessionFixtures";
import { queueDurableWrite } from "@/lib/offlineQueue";
import { SAVED_RUNS } from "@/lib/savedRuns";
import { SAVED_WORKOUTS } from "@/lib/savedWorkouts";
import * as savedSessions from "@/hooks/useSavedSessions";
import * as stallWatch from "@/hooks/useStallWatch";

function Detail() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>Back to saved list</button>;
}
function open(query = "") {
  const router = createMemoryRouter(
    [
      { path: "/history/sessions", element: <TrainingHistory /> },
      { path: "/workout/:id", element: <Detail /> },
      { path: "/run/:id", element: <Detail /> },
    ],
    { initialEntries: [`/history/sessions${query}`] }
  );
  render(<RouterProvider router={router} />);
  return router;
}
function PlanProbe() {
  const location = useLocation();
  return (
    <p data-testid="plan">{`${location.search} ${JSON.stringify(location.state)}`}</p>
  );
}
function sessionLinks() {
  return within(
    screen.getByRole("region", { name: "Saved sessions" })
  ).queryAllByRole("link");
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  seedFirestore({
    "users/history-owner/workouts/lift": savedWorkoutDoc("2026-10-28", {
      notes: "Full body B — Programme Week 1",
    }),
    "users/history-owner/runs/run": savedRunDoc("2026-10-27", {
      activityType: "tempo",
    }),
    "users/history-owner/runs/older": savedRunDoc("2026-08-01"),
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Training history", () => {
  it("sends a new account, with nothing saved yet, to Train", async () => {
    resetFirestore();
    open();
    // Another date range would find nothing either.
    expect(await screen.findByText("No sessions yet")).toBeInTheDocument();
    expect(
      screen.getByText("Your lifts and runs show here once you finish one.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change dates" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Go to Train" })
    ).toBeInTheDocument();
  });

  it("takes a returning account to its last session", async () => {
    resetFirestore();
    seedFirestore({
      "users/history-owner/runs/older": savedRunDoc("2026-08-01"),
    });
    open();
    fireEvent.click(
      await screen.findByRole("button", { name: "Jump to your last session" })
    );
    await waitFor(() => expect(sessionLinks()).toHaveLength(1));
    expect(sessionLinks()[0]).toHaveAttribute(
      "href",
      expect.stringContaining("/run/older")
    );
  });

  it("marks a lift that set a new best", async () => {
    resetFirestore();
    const squat = (id: string, date: string, kg: number) => [
      `users/history-owner/workouts/${id}`,
      savedWorkoutDoc(date, {
        notes: id,
        exercises: [
          {
            exerciseId: "barbell-back-squat",
            exerciseName: "Barbell Back Squat",
            sets: [{ weightKg: kg, reps: 5, type: "working" }],
          },
        ],
      }),
    ];
    seedFirestore(
      Object.fromEntries([
        squat("first", "2026-10-20", 60),
        squat("second", "2026-10-22", 60),
        squat("third", "2026-10-24", 60),
        squat("heavier", "2026-10-26", 80),
      ])
    );
    open("?sport=lifts");
    await waitFor(() => expect(sessionLinks()).toHaveLength(4));
    await waitFor(() =>
      expect(
        sessionLinks().filter((link) => link.textContent?.includes("Best"))
      ).toHaveLength(1)
    );
    expect(
      sessionLinks().find((link) => link.textContent?.includes("Best"))
    ).toHaveAttribute("href", expect.stringContaining("heavier"));
  });

  it("reads thirty sessions at a time, and thirty more on Show more", async () => {
    const read = vi.spyOn(savedSessions, "useSavedSessions");
    seedFirestore(
      Object.fromEntries(
        Array.from({ length: 35 }, (_, i) => [
          `users/history-owner/workouts/many-${i}`,
          savedWorkoutDoc("2026-10-20"),
        ])
      )
    );
    open("?sport=lifts");
    await waitFor(() => expect(sessionLinks()).toHaveLength(30));
    expect(read).toHaveBeenCalledWith(
      expect.anything(),
      "history-owner",
      expect.objectContaining({ cap: 30 })
    );
    expect(read).not.toHaveBeenCalledWith(
      expect.anything(),
      "history-owner",
      expect.objectContaining({ cap: 60 })
    );
    fireEvent.click(screen.getByRole("button", { name: "Show more sessions" }));
    await waitFor(() => expect(sessionLinks()).toHaveLength(36));
    expect(read).toHaveBeenCalledWith(
      expect.anything(),
      "history-owner",
      expect.objectContaining({ cap: 60 })
    );
    expect(
      screen.queryByRole("button", { name: "Show more sessions" })
    ).toBeNull();
  });

  it("finds a search's match older than the first thirty sessions", async () => {
    seedFirestore({
      ...Object.fromEntries(
        Array.from({ length: 35 }, (_, i) => [
          `users/history-owner/workouts/upper-${i}`,
          savedWorkoutDoc("2026-10-20", { notes: "Upper A" }),
        ])
      ),
      "users/history-owner/workouts/deadlift": savedWorkoutDoc("2026-10-02", {
        notes: "Deadlift day",
      }),
    });
    open("?sport=lifts&q=deadlift");
    await waitFor(() => expect(sessionLinks()).toHaveLength(1));
    expect(sessionLinks()[0]).toHaveAttribute(
      "href",
      expect.stringContaining("/workout/deadlift")
    );
    expect(screen.queryByText("No matching sessions")).toBeNull();
  });

  it("counts the sessions on screen, not every one read", async () => {
    seedFirestore({
      ...Object.fromEntries(
        Array.from({ length: 35 }, (_, i) => [
          `users/history-owner/workouts/many-${i}`,
          savedWorkoutDoc("2026-10-20"),
        ])
      ),
      ...Object.fromEntries(
        Array.from({ length: 35 }, (_, i) => [
          `users/history-owner/runs/many-${i}`,
          savedRunDoc("2026-10-21"),
        ])
      ),
    });
    open();
    await waitFor(() => expect(sessionLinks()).toHaveLength(30));
    expect(screen.getByText("30 sessions shown")).toBeInTheDocument();
  });

  it("jumps a Runs view to the last run, not to a later lift", async () => {
    resetFirestore();
    seedFirestore({
      "users/history-owner/runs/older": savedRunDoc("2026-08-01"),
      "users/history-owner/workouts/later": savedWorkoutDoc("2026-09-15"),
    });
    open("?sport=runs");
    fireEvent.click(
      await screen.findByRole("button", { name: "Jump to your last session" })
    );
    await waitFor(() => expect(sessionLinks()).toHaveLength(1));
    expect(sessionLinks()[0]).toHaveAttribute(
      "href",
      expect.stringContaining("/run/older")
    );
  });

  it("returns to the plan with the review it came from, not a fresh plan", async () => {
    const planState = { returnTo: "/review", resetFeel: "a_bit_much" };
    const router = createMemoryRouter(
      [
        { path: "/history/sessions", element: <TrainingHistory /> },
        { path: "/program/plan", element: <PlanProbe /> },
      ],
      {
        initialEntries: [
          {
            pathname: "/history/sessions",
            state: {
              returnTo: "/program/plan?reset=1",
              returnState: planState,
            },
          },
        ],
      }
    );
    render(<RouterProvider router={router} />);
    fireEvent.click(await screen.findByRole("link", { name: /Your plan/ }));
    expect(await screen.findByTestId("plan")).toHaveTextContent(
      `?reset=1 ${JSON.stringify(planState)}`
    );
    // Back did not stack a second plan on top of the first.
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("shows an unanswered retry as loading even if a previous query had failed", () => {
    vi.spyOn(savedSessions, "useSavedSessions").mockReturnValue({
      items: [],
      loading: true,
      answered: false,
      failed: true,
      readFailed: false,
      evidenceReady: false,
      settled: false,
      refresh: vi.fn(),
    });
    open();
    expect(screen.getByText("Loading sessions…")).toBeInTheDocument();
    expect(
      screen.queryByText("This period isn’t fully loaded")
    ).not.toBeInTheDocument();
    expect(screen.queryByText("0 sessions shown")).not.toBeInTheDocument();
  });
  it("does not treat an empty local-cache answer as proof of no saved sessions", async () => {
    // Offline, when this phone's copy is all there will be for a while.
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.spyOn(savedSessions, "useSavedSessions").mockReturnValue({
      items: [],
      loading: false,
      answered: true,
      failed: false,
      readFailed: false,
      evidenceReady: false,
      settled: false,
      refresh: vi.fn(),
    });
    open("?q=tempo");
    await screen.findByText("This period isn’t fully loaded");
    expect(screen.queryByText("No matching sessions")).not.toBeInTheDocument();
    expect(
      screen.queryByText("No saved sessions in this period")
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" })
    ).toBeInTheDocument();
  });
  it("combines real reader results and pins the selected local period in the URL", async () => {
    const router = open();
    expect(screen.queryByText("0 sessions")).not.toBeInTheDocument();
    await screen.findByText("2 sessions");
    expect(sessionLinks().map((row) => row.textContent)).toEqual([
      expect.stringContaining("Full body B"),
      expect.stringContaining("Tempo run"),
    ]);
    expect(router.state.location.search).toBe("?from=2026-09-30&to=2026-10-29");
    expect(screen.queryByText("Easy run")).not.toBeInTheDocument();
  });

  it("keeps more than 50 same-day records reachable without skipping any at a page boundary", async () => {
    resetFirestore();
    seedFirestore(
      Object.fromEntries(
        Array.from({ length: 70 }, (_, i) => [
          `users/history-owner/workouts/same-day-${i}`,
          savedWorkoutDoc("2026-10-28", { notes: `Saved lift ${i}` }),
        ])
      )
    );
    open("?sport=lifts");
    // Thirty read at a time: the period's total is known once read.
    await screen.findByText("30 lifts shown");
    expect(sessionLinks()).toHaveLength(30);
    fireEvent.click(screen.getByRole("button", { name: "Show more sessions" }));
    await waitFor(() => expect(sessionLinks()).toHaveLength(60));
    fireEvent.click(screen.getByRole("button", { name: "Show more sessions" }));
    await waitFor(() => expect(sessionLinks()).toHaveLength(70));
    expect(screen.getByText("70 lifts")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Show more sessions" })
    ).not.toBeInTheDocument();
  });

  it("preserves sport, search and dates after opening a run and going Back", async () => {
    const router = open();
    await screen.findByText("2 sessions");
    fireEvent.click(screen.getByRole("radio", { name: "Runs" }));
    await screen.findByText("1 run");
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "tempo" },
    });
    const before = router.state.location.search;
    fireEvent.click(sessionLinks()[0]);
    expect(router.state.location).toMatchObject({
      pathname: "/run/run",
      state: { trainingHistoryReturnTo: `/history/sessions${before}` },
    });
    fireEvent.click(screen.getByRole("button", { name: "Back to saved list" }));
    await screen.findByText("1 run");
    expect(router.state.location.search).toBe(before);
    expect(screen.getByRole("radio", { name: "Runs" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    expect(screen.getByRole("searchbox")).toHaveValue("tempo");
  });

  it("retains available lifts when runs fail and retries the missing source", async () => {
    failNextFirestore("onSnapshot", { path: "users/history-owner/runs" });
    open();
    await screen.findByText("Run history couldn’t load");
    expect(unfiredFailures()).toEqual([]);
    expect(screen.getByText("Full body B")).toBeInTheDocument();
    expect(screen.getByText("1 session shown")).toBeInTheDocument();
    expect(screen.queryByText(/No saved sessions/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("2 sessions");
    expect(
      screen.queryByText("Run history couldn’t load")
    ).not.toBeInTheDocument();
  });

  it("never calls a failed run history an empty search result", async () => {
    failNextFirestore("onSnapshot", { path: "users/history-owner/runs" });
    open("?sport=runs&q=tempo");
    await screen.findByText("Run history couldn’t load");
    expect(unfiredFailures()).toEqual([]);
    expect(screen.getByText("History unavailable")).toBeInTheDocument();
    expect(screen.queryByText("No matching sessions")).not.toBeInTheDocument();
  });

  it("shows an unsynced invalid run without calling its local queue a complete history", async () => {
    // Offline, as a run that is waiting to sync was saved.
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    queueDurableWrite(
      "history-owner",
      "users/history-owner/runs",
      "queued",
      savedRunDoc("2026-10-29", { activityType: "long", savedAnyway: true })
    );
    open("?sport=runs");
    await screen.findByText("Saved on this device · Waiting to sync");
    expect(screen.getByText("Saved · Not counted")).toBeInTheDocument();
    await screen.findByText("2 runs shown");
    expect(
      screen.getByText(/This period may be incomplete/)
    ).toBeInTheDocument();
  });

  it("clears a no-match search without losing the sport or dates", async () => {
    const router = open("?from=2026-10-20&to=2026-10-29&sport=lifts&q=missing");
    await screen.findByText("No matching sessions");
    fireEvent.click(screen.getAllByRole("button", { name: "Clear search" })[0]);
    await screen.findByText("1 lift");
    expect(router.state.location.search).toBe(
      "?from=2026-10-20&to=2026-10-29&sport=lifts"
    );
  });

  it("offers Search all time when a narrowed search has no matches and widens the date range", async () => {
    const router = open("?from=2026-10-20&to=2026-10-29&sport=lifts&q=missing");
    await screen.findByText("No matching sessions");
    fireEvent.click(screen.getByRole("button", { name: "Search all time" }));
    expect(router.state.location.search).toContain("from=2021-10-30");
    expect(router.state.location.search).toContain("to=2026-10-29");
    expect(router.state.location.search).toContain("q=missing");
  });

  it("cancels date changes and prevents a reversed range from being applied", async () => {
    const router = open("?from=2026-10-20&to=2026-10-29");
    await screen.findByText("2 sessions");
    const before = router.state.location.search;
    fireEvent.click(screen.getByRole("button", { name: /20 Oct 2026/ }));
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "2026-10-30" },
    });
    expect(screen.getByRole("button", { name: "Apply dates" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(router.state.location.search).toBe(before);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
  });

  it("loads an older period selected in the date sheet", async () => {
    open();
    await screen.findByText("2 sessions");
    fireEvent.click(screen.getByRole("button", { name: "Last 30 days" }));
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "2026-08-01" },
    });
    fireEvent.change(screen.getByLabelText("To"), {
      target: { value: "2026-08-01" },
    });
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Apply dates" }))
    );
    await screen.findByText("1 session");
    expect(screen.getByText("Easy run")).toBeInTheDocument();
    expect(screen.queryByText("Full body B")).not.toBeInTheDocument();
  });

  it("moves backward by 30 days at a time while keeping the run filter", async () => {
    seedFirestore({
      "users/history-owner/runs/september": savedRunDoc("2026-09-15", {
        activityType: "long",
      }),
    });
    const router = open("?sport=runs");
    await screen.findByText("1 run");
    fireEvent.click(screen.getByRole("button", { name: "Last 30 days" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous 30 days" }));
    expect(screen.getByLabelText("From")).toHaveValue("2026-08-31");
    expect(screen.getByLabelText("To")).toHaveValue("2026-09-29");
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Apply dates" }))
    );
    await screen.findByText("Long run");
    expect(router.state.location.search).toBe(
      "?from=2026-08-31&to=2026-09-29&sport=runs"
    );

    fireEvent.click(screen.getByRole("button", { name: /31 Aug 2026/ }));
    fireEvent.click(screen.getByRole("button", { name: "Previous 30 days" }));
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Apply dates" }))
    );
    await screen.findByText("Easy run");
    expect(router.state.location.search).toBe(
      "?from=2026-08-01&to=2026-08-30&sport=runs"
    );
    expect(screen.queryByText("Long run")).not.toBeInTheDocument();
  });
});

/* What the page draws between asking and the server's answer. The sync
   notice came and went on every open with a connection (the phone's copy
   answers a moment before the server), "Updating this period…" added a
   line and took it away, and one source's rows were drawn before the
   other's and then pushed apart by them. */
describe("Training history while its reads are out", () => {
  const WORKOUTS = "users/history-owner/workouts";
  const RUNS = "users/history-owner/runs";
  const notice = () => screen.queryByText(/This period may be incomplete/);
  const readingLine = () => screen.getByTestId("sessions-reading");
  const fromThisPhone = (fromCache: boolean) => {
    setSnapshotMetadata(WORKOUTS, { fromCache });
    setSnapshotMetadata(RUNS, { fromCache });
  };

  type Read = ReturnType<typeof savedSessions.useSavedSessions>;
  const read = (items: unknown[], answered: boolean): Read => ({
    items,
    loading: !answered,
    answered,
    failed: false,
    readFailed: false,
    evidenceReady: answered,
    settled: answered,
    refresh: vi.fn(),
  });
  const NOT_ASKED = read([], false);
  /** The page's two period reads, each answering in its own time. The
   *  page draws again when one does, as it does for the real hook. */
  function readsOf(reads: { lifts: Read; runs: Read }, query = "") {
    const redraw = new Set<() => void>();
    let answers = 0;
    vi.spyOn(savedSessions, "useSavedSessions").mockImplementation(((
      source: unknown,
      _uid: unknown,
      window: unknown
    ) => {
      useSyncExternalStore(
        (draw) => {
          redraw.add(draw);
          return () => redraw.delete(draw);
        },
        () => answers
      );
      return window === null || "latest" in (window as object)
        ? NOT_ASKED
        : source === SAVED_WORKOUTS
          ? reads.lifts
          : reads.runs;
    }) as unknown as typeof savedSessions.useSavedSessions);
    open(query);
    return {
      answer(next: Partial<typeof reads>) {
        Object.assign(reads, next);
        answers += 1;
        act(() => redraw.forEach((draw) => draw()));
      },
    };
  }
  const lift = (id: string, day: string) =>
    SAVED_WORKOUTS.parseDocs([{ id, data: () => savedWorkoutDoc(day) }]);
  const run = (id: string, day: string) =>
    SAVED_RUNS.parseDocs([{ id, data: () => savedRunDoc(day) }]);

  it("does not call the period incomplete while the server is about to answer", async () => {
    fromThisPhone(true);
    open();
    await screen.findByText("2 sessions shown");
    expect(notice()).toBeNull();
    fromThisPhone(false);
    await screen.findByText("2 sessions");
    expect(notice()).toBeNull();
  });

  it("says the period may be incomplete at once when the phone is offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fromThisPhone(true);
    open();
    await screen.findByText("2 sessions shown");
    expect(notice()).not.toBeNull();
  });

  it("says it with a connection only once the server has been silent for the stall watch's own wait", async () => {
    let silent = false;
    const watch = vi
      .spyOn(stallWatch, "useStallWatch")
      .mockImplementation((sources) =>
        silent ? Object.keys(sources).filter((name) => sources[name]) : []
      );
    fromThisPhone(true);
    open();
    await screen.findByText("2 sessions shown");
    expect(notice()).toBeNull();
    // One argument: the wait is the watch's, not a second number here.
    expect(watch).toHaveBeenLastCalledWith({ trainingHistoryServer: true });
    silent = true;
    // Any redraw: the watch's own timer makes one when it trips.
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "full" },
    });
    await waitFor(() => expect(notice()).not.toBeNull());
    // The server's answer ends the wait and the notice.
    silent = false;
    fromThisPhone(false);
    await waitFor(() => expect(notice()).toBeNull());
    expect(watch).toHaveBeenLastCalledWith({ trainingHistoryServer: false });
  });

  it("keeps the placeholder for a period this phone holds nothing for until the server answers", async () => {
    resetFirestore();
    seedFirestore({
      "users/history-owner/runs/older": savedRunDoc("2026-08-01"),
    });
    fromThisPhone(true);
    open();
    // The phone's empty copy has answered: neither empty state can be said.
    await waitFor(() =>
      expect(
        screen.getByRole("region", { name: "Saved sessions" })
      ).toHaveAttribute("aria-busy", "true")
    );
    await act(async () => {});
    expect(screen.getByText("Loading sessions…")).toBeInTheDocument();
    expect(screen.queryByText("This period isn’t fully loaded")).toBeNull();
    expect(screen.queryByText("No saved sessions in this period")).toBeNull();
    expect(notice()).toBeNull();
    fromThisPhone(false);
    await screen.findByText("No saved sessions in this period");
    expect(screen.queryByText("Loading sessions…")).toBeNull();
  });

  it("returns to All from a filter without the notice or a second load", async () => {
    open();
    await screen.findByText("2 sessions");
    fireEvent.click(screen.getByRole("radio", { name: "Lifts" }));
    await screen.findByText("1 lift");
    // The runs are asked for again, and this phone's copy answers first.
    setSnapshotMetadata(RUNS, { fromCache: true });
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(sessionLinks()).toHaveLength(2);
    expect(screen.queryByText("Loading sessions…")).toBeNull();
    await screen.findByText("2 sessions shown");
    expect(notice()).toBeNull();
    expect(sessionLinks()).toHaveLength(2);
    setSnapshotMetadata(RUNS, { fromCache: false });
    await screen.findByText("2 sessions");
    expect(notice()).toBeNull();
  });

  it("keeps the placeholder until every source on show has answered", () => {
    const reads = readsOf({
      lifts: read(lift("lift", "2026-10-28"), true),
      runs: read([], false),
    });
    // The lifts have answered alone: drawn now, the run would push them apart.
    expect(sessionLinks()).toHaveLength(0);
    expect(screen.getByText("Loading sessions…")).toBeInTheDocument();
    // Said once, in the count: the line under it stays empty.
    expect(readingLine()).toBeEmptyDOMElement();
    reads.answer({ runs: read(run("run", "2026-10-29"), true) });
    expect(sessionLinks().map((row) => row.getAttribute("href"))).toEqual([
      "/run/run",
      "/workout/lift",
    ]);
    expect(screen.getByText("2 sessions")).toBeInTheDocument();
  });

  it("keeps the rows it had while a new question is out, and says so in the line under the count", () => {
    const lifts = lift("lift", "2026-10-28");
    const runs = run("run", "2026-10-27");
    const reads = readsOf({ lifts: read(lifts, true), runs: read(runs, true) });
    expect(sessionLinks()).toHaveLength(2);
    // The line is there at rest, empty: its words move nothing when they come.
    expect(readingLine()).toBeEmptyDOMElement();
    expect(readingLine().className).toContain("min-h-4");

    // Asked again (Try again, a filter, Show more): the lifts answer first.
    const moreLifts = [...lift("newer", "2026-10-29"), ...lifts];
    reads.answer({ lifts: read(moreLifts, true), runs: read(runs, false) });
    expect(sessionLinks().map((row) => row.getAttribute("href"))).toEqual([
      "/workout/lift",
      "/run/run",
    ]);
    expect(readingLine()).toHaveTextContent("Updating this period…");
    expect(screen.getByText("2 sessions shown")).toBeInTheDocument();

    reads.answer({ runs: read(runs, true) });
    expect(sessionLinks().map((row) => row.getAttribute("href"))).toEqual([
      "/workout/newer",
      "/workout/lift",
      "/run/run",
    ]);
    expect(readingLine()).toBeEmptyDOMElement();
  });

  it("does not draw one sport's rows alone when a view adds the other", () => {
    const reads = readsOf(
      { lifts: read(lift("lift", "2026-10-28"), true), runs: read([], false) },
      "?sport=lifts"
    );
    expect(sessionLinks()).toHaveLength(1);
    // All: the runs have never been read on this visit.
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(sessionLinks()).toHaveLength(0);
    expect(screen.getByText("Loading sessions…")).toBeInTheDocument();
    reads.answer({ runs: read(run("run", "2026-10-29"), true) });
    expect(sessionLinks()).toHaveLength(2);
  });
});
