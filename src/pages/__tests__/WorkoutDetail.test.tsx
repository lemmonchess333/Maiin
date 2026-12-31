/**
 * `/workout/:id` — the surface that made a saved lift session reachable.
 *
 * Before it existed, nothing in Tropos showed you one saved workout:
 * History's lifting section is aggregates only, its per-entry list was
 * removed by product call (2026-07-04), and Home's day card tapped through
 * for runs but not lifts. The consequence that bites is sharing — the
 * completion screen was the only surface that could share a workout and it
 * unmounts on save, so a session missed in that moment was unshareable
 * forever. Worse once a stored share default exists: a user whose default is
 * "never" has `compose()` decline every session silently, and this page is
 * the only way they can ever post one.
 *
 * So the tests pin reachability and the dedupe, not layout:
 *   - the sets are actually rendered (this is the only place they appear);
 *   - a session already in the feed does NOT offer to post again, because
 *     `postActivity` addDocs a fresh activity on every call and would put
 *     one workout in the feed twice.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  waitFor,
  act,
  fireEvent,
  within,
} from "@testing-library/react";
import {
  MemoryRouter,
  Routes,
  Route,
  createMemoryRouter,
  RouterProvider,
} from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: { displayName: "Alex", uid: "u1" },
  }),
  useUid: () => "u1",
}));
// The share-card sheet pulls in html-to-image + the full renderer; the page's
// contract with it is "opens with this workout's numbers", which the feed
// sheet already covers structurally. Stub so this file tests the page.
const shared = vi.hoisted(() => ({ data: null as unknown }));
vi.mock("@/components/share/ShareCardSheet", () => ({
  default: ({ data }: { data: unknown }) => {
    shared.data = data;
    return null;
  },
}));
vi.mock("@/components/social/CircleShareSheet", () => ({
  default: () => null,
}));

import WorkoutDetail from "../WorkoutDetail";
import { workoutTonnageKg } from "@/hooks/useWorkouts";
import {
  seedFirestore,
  resetFirestore,
  failNextFirestore,
  unfiredFailures,
  allPaths,
  readDoc,
} from "@/test/firestoreHarness";

const SAVED = {
  date: "2026-08-01",
  notes: "Push — Chest Focus — Programme Week 3",
  durationMinutes: 52,
  totalCalories: 310,
  exercises: [
    {
      exerciseId: "bench-press",
      exerciseName: "Barbell Bench Press",
      category: "push",
      caloriesBurned: 0,
      sets: [
        { setNumber: 1, reps: 10, weightKg: 40, type: "warmup" },
        { setNumber: 2, reps: 8, weightKg: 60, type: "working" },
        { setNumber: 3, reps: 8, weightKg: 60, type: "working" },
      ],
    },
  ],
};

function renderAt(id: string) {
  return render(
    <MemoryRouter initialEntries={[`/workout/${id}`]}>
      <Routes>
        <Route path="/workout/:workoutId" element={<WorkoutDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  resetFirestore();
});
afterEach(cleanup);

describe("WorkoutDetail", () => {
  it("is dated by the day it started, not the day it was saved (Lift3)", async () => {
    // A session started on the 1st and saved on the 3rd: past midnight,
    // offline, or with its start said to be earlier (Mob2 call 12).
    const { Timestamp } = await import("firebase/firestore");
    seedFirestore({
      "users/u1/workouts/w1": {
        ...SAVED,
        createdAt: Timestamp.fromDate(new Date(2026, 7, 3, 9, 0)),
      },
    });
    renderAt("w1");
    expect(
      await screen.findByText("Saturday 1 August 2026")
    ).toBeInTheDocument();
  });

  /* The headline is now per-state. This case used to assert "Workout not
     found" for BOTH, which is the conflation the split fixed: a failed
     read reported the user's session as possibly deleted, or the link as
     someone else's. What the case is FOR — the previous workout must not
     survive the navigation — is unchanged and is the half that matters,
     since stale data reads as data rather than as an error. */
  it.each([
    ["missing", "Workout not found"],
    ["failed", "Couldn’t load this workout"],
  ])(
    "clears the previous workout when the next record is %s",
    async (state, headline) => {
      seedFirestore({ "users/u1/workouts/w1": SAVED });
      const router = createMemoryRouter(
        [{ path: "/workout/:workoutId", element: <WorkoutDetail /> }],
        { initialEntries: ["/workout/w1"] }
      );
      render(<RouterProvider router={router} />);
      expect(await screen.findByText("Barbell Bench Press")).toBeTruthy();
      if (state === "failed") {
        failNextFirestore("getDoc", { path: "users/u1/workouts/w2" });
      }
      await act(async () => {
        await router.navigate("/workout/w2");
      });
      expect(await screen.findByText(headline)).toBeTruthy();
      expect(screen.queryByText("Barbell Bench Press")).toBeNull();
      expect(
        screen.queryByRole("button", { name: /share to feed/i })
      ).toBeNull();
      expect(unfiredFailures()).toHaveLength(0);
    }
  );

  it("renders the session's working sets — the only surface that shows them", async () => {
    seedFirestore({ "users/u1/workouts/w1": SAVED });
    renderAt("w1");

    expect(await screen.findByText("Push A")).toBeTruthy();
    expect(screen.getByText("Barbell Bench Press")).toBeTruthy();
    // Two working sets at 60kg. The 40kg warm-up is NOT work and must not
    // appear — counting it inflates every set total on the page, the same
    // boundary SessionCompleteScreen's sets figure enforces.
    expect(screen.getByText("2 × 60 kg × 8")).toBeTruthy();
    expect(screen.queryByText("40 kg × 10")).toBeNull();
    expect(screen.getByText("2 sets")).toBeTruthy();
    // Numbered among the sets that count, as the workout screen numbered
    // them, and named in words for a screen reader.
    expect(screen.getByText("Sets 1 and 2: 60 kg, 8 reps")).toBeTruthy();
  });

  it("says equal sets in a row once, and keeps any set that differs", async () => {
    /* Five sets were five lines of the same figures (audit, 23 December
       2026). A logged effort is its own figure, so it splits a run. */
    const set = (weightKg: number, reps: number, extra = {}) => ({
      setNumber: 1,
      weightKg,
      reps,
      type: "working",
      ...extra,
    });
    seedFirestore({
      "users/u1/workouts/w1": {
        ...SAVED,
        exercises: [
          {
            ...SAVED.exercises[0],
            sets: [
              set(70, 8),
              set(70, 8),
              set(70, 8, { rpe: 9 }),
              set(70, 7),
              set(70, 8),
              set(50, 12, { type: "dropset" }),
            ],
          },
        ],
      },
    });
    const { container } = renderAt("w1");
    await screen.findByText("2 × 70 kg × 8");
    expect(
      [...container.querySelectorAll("ol li")].map(
        (row) => row.querySelector(".sr-only")?.textContent
      )
    ).toEqual([
      "Sets 1 and 2: 70 kg, 8 reps",
      "Set 3: 70 kg, 8 reps, RPE 9",
      "Set 4: 70 kg, 7 reps",
      "Set 5: 70 kg, 8 reps",
      "Set 6, drop set: 50 kg, 12 reps",
    ]);
    expect(screen.getByText("6 sets")).toBeTruthy();
  });

  it("marks a drop set and a set to failure as the workout screen did", async () => {
    seedFirestore({
      "users/u1/workouts/w1": {
        ...SAVED,
        exercises: [
          {
            ...SAVED.exercises[0],
            sets: [
              { setNumber: 1, reps: 8, weightKg: 80, type: "working" },
              // Saved before set types were recorded: a working set.
              { setNumber: 2, reps: 8, weightKg: 80 },
              { setNumber: 3, reps: 10, weightKg: 60, type: "dropset" },
              { setNumber: 4, reps: 6, weightKg: 45, type: "failure" },
            ],
          },
        ],
      },
    });
    const { container } = renderAt("w1");
    expect(await screen.findByText("Barbell Bench Press")).toBeTruthy();
    expect(
      [...container.querySelectorAll("[data-set-type]")].map(
        (chip) => `${chip.getAttribute("data-set-type")} ${chip.textContent}`
      )
    ).toEqual(["dropset D", "failure F"]);
    expect(screen.getByText("2 × 80 kg × 8")).toBeTruthy();
    expect(screen.getByText("Set 3, drop set: 60 kg, 10 reps")).toBeTruthy();
    expect(screen.getByText("Set 4, to failure: 45 kg, 6 reps")).toBeTruthy();
  });

  it("writes a hold in seconds and a bodyweight set in reps", async () => {
    seedFirestore({
      "users/u1/workouts/w1": {
        ...SAVED,
        exercises: [
          {
            exerciseId: "plank",
            exerciseName: "Plank",
            category: "core",
            repUnit: "seconds",
            caloriesBurned: 0,
            sets: [{ setNumber: 1, reps: 60, weightKg: 0 }],
          },
          {
            exerciseId: "pull-ups",
            exerciseName: "Pull-Ups",
            category: "pull",
            caloriesBurned: 0,
            sets: [{ setNumber: 1, reps: 1, weightKg: 0 }],
          },
        ],
      },
    });
    renderAt("w1");
    expect(await screen.findByText("60 s")).toBeTruthy();
    expect(screen.getByText("Set 1: 60 seconds")).toBeTruthy();
    expect(screen.getByText("1 rep")).toBeTruthy();
    // No load the app can weigh, so the session's work is its reps, as on
    // the finish screen; the hold's seconds are not reps.
    expect(screen.getByText("rep")).toBeTruthy();
    expect(screen.queryByText("kg lifted")).toBeNull();
  });

  it("leads with the finish screen's three figures", async () => {
    seedFirestore({ "users/u1/workouts/w1": SAVED });
    renderAt("w1");
    const minutesUnit = await screen.findByText("minutes");
    const figureStrip = minutesUnit.parentElement!.parentElement!;
    const figure = (unit: string) =>
      within(figureStrip).getByText(unit).previousElementSibling?.textContent;
    expect(figure("minutes")).toBe("52");
    expect(figure("sets")).toBe("2");
    expect(figure("kg lifted")).toBe(
      workoutTonnageKg(SAVED as never).toLocaleString("en-GB")
    );
  });

  it("shows a not-found state rather than crashing on a missing workout", async () => {
    // Deep-linkable route: a deleted session, or another account's id.
    renderAt("does-not-exist");

    // The page's heading, for focus to go to.
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Workout not found",
      })
    ).toBeTruthy();
  });

  it("offers a feed share for a session that hasn't been posted", async () => {
    seedFirestore({ "users/u1/workouts/w1": SAVED });
    renderAt("w1");

    expect(
      await screen.findByRole("button", { name: /share to feed/i })
    ).toBeTruthy();
  });

  it("does NOT offer to post a session that is already in the feed", async () => {
    // `postActivity` addDocs unconditionally, so a second post here would
    // put one workout in the feed twice. The marker is written by whichever
    // path posted it — the post-save composer or this page.
    seedFirestore({
      "users/u1/workouts/w1": { ...SAVED, sharedActivityId: "act-1" },
    });
    renderAt("w1");

    expect(await screen.findByText("Shared to your feed")).toBeTruthy();
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: /share to feed/i })
      ).toBeNull();
    });
  });

  it("saves the session's own work as a routine, never posted", async () => {
    seedFirestore({ "users/u1/workouts/w1": SAVED });
    renderAt("w1");
    fireEvent.click(
      await screen.findByRole("button", { name: "Save as routine" })
    );
    // Named after the session, as the post's save names it.
    expect(await screen.findByLabelText("Name")).toHaveValue("Push A");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(
        allPaths().filter((path) => path.startsWith("users/u1/savedRoutines/"))
      ).toHaveLength(1)
    );
    const [path] = allPaths().filter((p) =>
      p.startsWith("users/u1/savedRoutines/")
    );
    const routine = readDoc(path);
    expect(routine).toMatchObject({
      name: "Push A",
      sourceAuthorId: "u1",
      sourceAuthorName: "Alex",
    });
    // Never posted: no post to point back to.
    expect(routine).not.toHaveProperty("sourceActivityId");
    // The work done, at the lifter's own loads; the warm-up is not work.
    expect(routine?.exercises).toEqual([
      expect.objectContaining({
        name: "Barbell Bench Press",
        exerciseId: "bench-press",
        setCount: 2,
        targetReps: 8,
        targetWeightKg: 60,
      }),
    ]);
  });

  it("offers no routine for a session with no set done", async () => {
    seedFirestore({
      "users/u1/workouts/w1": {
        ...SAVED,
        exercises: [{ ...SAVED.exercises[0], sets: [] }],
      },
    });
    renderAt("w1");
    expect(await screen.findByText("Barbell Bench Press")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Correct workout" })
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Save as routine" })
    ).toBeNull();
  });

  it("shows the exercises done in a superset, and which one", async () => {
    seedFirestore({
      "users/u1/workouts/w1": {
        ...SAVED,
        exercises: [
          { ...SAVED.exercises[0], superset: 1 },
          {
            exerciseId: "cable-fly",
            exerciseName: "Cable Fly",
            category: "push",
            caloriesBurned: 0,
            superset: 1,
            sets: [{ setNumber: 1, reps: 12, weightKg: 20 }],
          },
          {
            exerciseId: "overhead-press",
            exerciseName: "Overhead Press",
            category: "push",
            caloriesBurned: 0,
            sets: [{ setNumber: 1, reps: 8, weightKg: 35 }],
          },
        ],
      },
    });
    renderAt("w1");
    const card = async (name: RegExp) =>
      within(await screen.findByRole("link", { name }));
    expect(
      (await card(/Barbell Bench Press/)).getByText("Superset A")
    ).toBeTruthy();
    expect((await card(/Cable Fly/)).getByText("Superset A")).toBeTruthy();
    expect((await card(/Overhead Press/)).queryByText(/^Superset/)).toBeNull();
  });

  it("each exercise opens its own history", async () => {
    seedFirestore({ "users/u1/workouts/w1": SAVED });
    renderAt("w1");
    const link = await screen.findByRole("link", {
      name: /Barbell Bench Press/,
    });
    expect(link).toHaveAttribute(
      "href",
      "/history/exercise/Barbell%20Bench%20Press"
    );
  });
});

/* Hist7 call 2: the saved workout's muscles, main work and helping, in
   the week it was done. */
describe("WorkoutDetail — the muscles it worked", () => {
  it("names the main work and puts each muscle in its week, the session counted once", async () => {
    seedFirestore({
      "users/u1/workouts/w1": SAVED,
      // The Tuesday of the same week (Monday 27 July to Sunday 2 August).
      "users/u1/workouts/w0": { ...SAVED, date: "2026-07-28" },
      // The week before, which is not this session's.
      "users/u1/workouts/w-1": { ...SAVED, date: "2026-07-26" },
    });
    renderAt("w1");
    const card = within(
      (await screen.findByRole("heading", { name: "Muscles worked" })).closest(
        "section"
      )!
    );
    expect(card.getByTestId("session-muscle-sentence")).toHaveTextContent(
      /^Chest did the main work\. .+ helped\.$/
    );
    // Two working sets here and two on the Tuesday; the warm-ups and the
    // week before are left out. The week is over, so it is "that week".
    expect(
      await card.findByText(
        /^Chest: 2 main sets this session\. 4 that week, .+, of a range of \d+ to \d+\.$/
      )
    ).toBeInTheDocument();
  });

  it("leaves the card out of a session it cannot read a muscle from", async () => {
    seedFirestore({
      "users/u1/workouts/w1": {
        ...SAVED,
        exercises: [
          {
            exerciseId: "my-own-thing",
            exerciseName: "Something I made up",
            category: "push",
            caloriesBurned: 0,
            sets: [{ setNumber: 1, reps: 8, weightKg: 20, type: "working" }],
          },
        ],
      },
    });
    renderAt("w1");
    expect(await screen.findByText("Something I made up")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Muscles worked" })
    ).toBeNull();
  });
});

describe("WorkoutDetail — the sets that were new bests", () => {
  const bench = (date: string, sets: [number, number][]) => ({
    ...SAVED,
    date,
    exercises: [
      {
        ...SAVED.exercises[0],
        sets: sets.map(([weightKg, reps], i) => ({
          setNumber: i + 1,
          reps,
          weightKg,
          type: "working",
        })),
      },
    ],
  });

  it("marks the set that beat the best before it, in gold, and says so", async () => {
    seedFirestore({
      "users/u1/workouts/a": bench("2026-07-20", [[60, 8]]),
      "users/u1/workouts/b": bench("2026-07-24", [[60, 8]]),
      "users/u1/workouts/c": bench("2026-07-28", [[60, 8]]),
      "users/u1/workouts/w1": bench("2026-08-01", [
        [60, 8],
        [62.5, 8],
      ]),
      // A later, heavier session is not this one's to beat.
      "users/u1/workouts/later": bench("2026-08-05", [[70, 8]]),
    });
    renderAt("w1");
    await screen.findByText("Barbell Bench Press");
    await waitFor(() => expect(screen.getAllByText("Best")).toHaveLength(1));
    expect(screen.getByText("Set 2: 62.5 kg, 8 reps, a new best")).toBeTruthy();
    expect(screen.getByText("Set 1: 60 kg, 8 reps")).toBeTruthy();
  });

  it("shares the card the finish would have: its name, best and drawing", async () => {
    seedFirestore({
      "users/u1/workouts/a": bench("2026-07-20", [[60, 8]]),
      "users/u1/workouts/b": bench("2026-07-24", [[60, 8]]),
      "users/u1/workouts/c": bench("2026-07-28", [[60, 8]]),
      "users/u1/workouts/w1": bench("2026-08-01", [[62.5, 8]]),
    });
    renderAt("w1");
    await screen.findByText("Best");
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() =>
      expect(shared.data).toMatchObject({
        headline: expect.stringMatching(/ done$/),
        prCount: 1,
        prExercise: "Barbell Bench Press",
        tone: "achievement",
        line: expect.stringContaining("a new best"),
        artSrc: expect.any(String),
      })
    );
  });

  it("marks a run of equal sets once when one of them was the best", async () => {
    seedFirestore({
      "users/u1/workouts/a": bench("2026-07-20", [[60, 8]]),
      "users/u1/workouts/b": bench("2026-07-24", [[60, 8]]),
      "users/u1/workouts/c": bench("2026-07-28", [[60, 8]]),
      "users/u1/workouts/w1": bench("2026-08-01", [
        [62.5, 8],
        [62.5, 8],
        [62.5, 8],
      ]),
    });
    renderAt("w1");
    await screen.findByText("3 × 62.5 kg × 8");
    await waitFor(() =>
      expect(
        screen.getByText("Sets 1 to 3: 62.5 kg, 8 reps, a new best")
      ).toBeTruthy()
    );
    expect(screen.getAllByText("Best")).toHaveLength(1);
  });

  it("marks nothing for an exercise without three sessions behind it", async () => {
    const fly = (weightKg: number) => ({
      exerciseId: "cable-fly",
      exerciseName: "Cable Fly",
      category: "push",
      caloriesBurned: 0,
      sets: [{ setNumber: 1, reps: 12, weightKg, type: "working" }],
    });
    const withFly = (
      date: string,
      sets: [number, number][],
      flyKg?: number
    ) => {
      const base = bench(date, sets);
      return flyKg === undefined
        ? base
        : { ...base, exercises: [...base.exercises, fly(flyKg)] };
    };
    seedFirestore({
      "users/u1/workouts/a": withFly("2026-07-20", [[60, 8]], 10),
      "users/u1/workouts/b": bench("2026-07-24", [[60, 8]]),
      "users/u1/workouts/c": bench("2026-07-28", [[60, 8]]),
      "users/u1/workouts/w1": withFly("2026-08-01", [[62.5, 8]], 30),
    });
    renderAt("w1");
    await screen.findByText("Cable Fly");
    // The bench's best is marked, so the history has been read.
    await waitFor(() =>
      expect(
        screen.getByText("Set 1: 62.5 kg, 8 reps, a new best")
      ).toBeTruthy()
    );
    // The fly has one session behind it: far past it, still no best.
    expect(screen.getByText("Set 1: 30 kg, 12 reps")).toBeTruthy();
    expect(screen.getAllByText("Best")).toHaveLength(1);
  });

  it("surfaces logged RPE beside the set result and in the accessible readout", async () => {
    seedFirestore({
      "users/u1/workouts/w-rpe": {
        date: "2026-08-02",
        dayName: "Lower",
        durationMinutes: 45,
        totalVolumeKg: 1500,
        exercises: [
          {
            exerciseId: "barbell-squat",
            exerciseName: "Barbell Back Squat",
            category: "legs",
            caloriesBurned: 0,
            sets: [
              { setNumber: 1, reps: 5, weightKg: 100, type: "working", rpe: 8 },
              {
                setNumber: 2,
                reps: 5,
                weightKg: 105,
                type: "working",
                rpe: 8.5,
              },
              { setNumber: 3, reps: 5, weightKg: 105, type: "working" },
            ],
          },
        ],
      },
    });
    renderAt("w-rpe");
    await screen.findByText("Barbell Back Squat");
    expect(screen.getByText("RPE 8")).toBeTruthy();
    expect(screen.getByText("RPE 8.5")).toBeTruthy();
    expect(screen.getByText("Set 1: 100 kg, 5 reps, RPE 8")).toBeTruthy();
    expect(screen.getByText("Set 2: 105 kg, 5 reps, RPE 8.5")).toBeTruthy();
    expect(screen.getByText("Set 3: 105 kg, 5 reps")).toBeTruthy();
  });
});
