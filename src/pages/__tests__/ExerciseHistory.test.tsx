/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

// framer-motion → plain elements
vi.mock("framer-motion", () => {
  const motionProxy = new Proxy(
    {},
    {
      get: (_t: any, prop: string) => (props: any) => {
        const {
          initial: _i,
          animate: _a,
          exit: _e,
          transition: _tr,
          onAnimationStart: _os,
          onAnimationComplete: _oc,
          ...rest
        } = props;
        const Tag = prop === "create" ? "div" : prop;
        return <Tag {...rest} />;
      },
    }
  );
  return {
    m: motionProxy,
    motion: motionProxy,
    AnimatePresence: ({ children }: any) => <>{children}</>,
    useReducedMotion: () => false,
    LazyMotion: ({ children }: any) => <>{children}</>,
    domAnimation: {},
    domMax: {},
  };
});
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/subscription", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/subscription")>()),
  useSubscription: () => ({ isPro: true }),
}));

// useWorkouts — empty + loaded for both empty-state branches. Spy so we can
// assert ExerciseHistory opts into COMPLETE lifetime coverage (packet 16).
const workoutsMock = vi.hoisted(() => ({
  value: { workouts: [], loading: false },
  spy: vi.fn(),
}));
vi.mock("@/hooks/useWorkouts", () => ({
  useWorkouts: (opts?: unknown) => {
    workoutsMock.spy(opts);
    return workoutsMock.value;
  },
}));

vi.mock("@/components/ExerciseFormContent", () => ({
  default: () => <div>Exercise guidance ready</div>,
}));
vi.mock("firebase/firestore");
// Whoever is signed in can add to their own exercises, and to no one else's.
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "history-owner" } },
}));
import ExerciseHistory from "../ExerciseHistory";
import { localDateString } from "@/lib/dateHelpers";
import { AuthUidContext } from "@/lib/auth";
import { createCustomExercise } from "@/lib/customExercises";
import { categoryFigureUri } from "@/lib/muscleFigureSvg";

/**
 * A session date inside the page's DEFAULT range pill.
 *
 * The two fixtures below used to carry a literal ("2026-07-20") and the
 * page opens on "3M", so they were only ever inside the window while the
 * clock happened to be within 90 days of that literal. Measured rather
 * than reasoned about: with the process clock shifted forward, both
 * tests pass on 2026-10-17 and fail on 2026-10-18 — exactly 90 days
 * after the literal — with "expected length 2, got 1" and "unable to
 * find BW × 10", neither of which reads as a date problem.
 *
 * Neither test is about the range filter; they are about how a timed
 * hold and a bodyweight set RENDER. So the fixture is pinned to the
 * clock instead of to a day, and the window can never expire out from
 * under them.
 */
const RECENT_SESSION_DATE = localDateString(
  new Date(Date.now() - 7 * 86_400_000)
);

function renderAt(name: string, tab?: "form", uid?: string) {
  return render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: `/history/exercise/${encodeURIComponent(name)}`,
          state: tab ? { initialTab: tab } : undefined,
        },
      ]}
    >
      <Routes>
        <Route
          path="/history/exercise/:name"
          element={
            <AuthUidContext.Provider value={uid}>
              <ExerciseHistory />
            </AuthUidContext.Provider>
          }
        />
      </Routes>
    </MemoryRouter>
  );
}

/** The list at the foot of the page. The row under the chart is the chosen
 *  session's own, and says the same of it. */
const rows = () =>
  within(screen.getByRole("region", { name: "Recent sessions" }));

describe("ExerciseHistory — empty states (shared hexagon EmptyState)", () => {
  beforeEach(() => {
    workoutsMock.value = { workouts: [], loading: false };
    workoutsMock.spy.mockClear();
  });

  it("requests COMPLETE lifetime workout coverage (packet 16)", () => {
    renderAt("Bench Press");
    expect(workoutsMock.spy).toHaveBeenCalledWith({ coverage: "complete" });
  });

  it("uses a renamed lift's verified muscles only for the account that created it", () => {
    const lift = createCustomExercise("history-owner", {
      name: "Low cable pull",
      category: "Back",
      equipment: "Cable Machine",
    });
    expect(lift).not.toBeNull();
    const name = "My old row";
    workoutsMock.value = {
      loading: false,
      workouts: [
        {
          id: "w1",
          date: RECENT_SESSION_DATE,
          exercises: [
            {
              exerciseName: name,
              exerciseId: lift?.id,
              category: "Full Body",
              sets: [{ weightKg: 30, reps: 8 }],
            },
          ],
        },
      ],
    } as any;
    const owner = renderAt(name, undefined, "history-owner");
    const figure = 'img[src^="data:image/svg+xml"]';
    expect(owner.container.querySelector(figure)).toHaveAttribute(
      "src",
      categoryFigureUri("Back")
    );
    owner.unmount();
    const other = renderAt(name, undefined, "different-account");
    expect(other.container.querySelector(figure)).toBeNull();
  });

  it("keeps released artwork for a catalogue lift logged under another name", () => {
    workoutsMock.value = {
      loading: false,
      workouts: [
        {
          id: "w1",
          date: RECENT_SESSION_DATE,
          exercises: [
            {
              exerciseName: "Back Squat",
              exerciseId: "squat",
              sets: [{ weightKg: 60, reps: 8 }],
            },
          ],
        },
      ],
    } as any;
    const { container } = renderAt("Back Squat");
    expect(
      container.querySelector('img[src$="form-art/squat.webp"]')
    ).toBeTruthy();
  });

  it("not-found: a name absent from logs AND the DB renders the hexagon EmptyState with a Browse-exercises action", () => {
    const { container } = renderAt("Totally Made Up Lift");
    expect(screen.getByText("Exercise not found")).toBeInTheDocument();
    expect(
      screen.getByText(/isn’t in your logs or the exercise library/i)
    ).toBeInTheDocument();
    // Single action — the shared primitive's button (no separate top Back).
    expect(
      screen.getByRole("button", { name: "Browse exercises" })
    ).toBeInTheDocument();
    // Brand hexagon present.
    expect(container.querySelector("polygon")).toBeTruthy();
  });

  it("no-history: a real DB exercise with zero logged sessions renders the hexagon EmptyState routing to Train", () => {
    // "Bench Press" exists in the EXERCISES DB; no workouts logged for it.
    renderAt("Bench Press");
    expect(screen.getByText("No sessions logged yet")).toBeInTheDocument();
    expect(
      screen.getByText(/Log Bench Press on a workout/i)
    ).toBeInTheDocument();
    const cta = screen.getByRole("link", { name: "Go to Train" });
    expect(cta).toHaveAttribute("href", "/program");
  });

  it("a failed read says so, offers Try again, and claims no empty history", () => {
    const refresh = vi.fn();
    workoutsMock.value = {
      workouts: [],
      loading: false,
      failed: true,
      refresh,
    } as any;
    renderAt("Bench Press");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t load your sessions"
    );
    expect(screen.queryByText("No sessions logged yet")).toBeNull();
    expect(screen.queryByText("Exercise not found")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("renders the loading skeleton (neither empty state) while workouts load", () => {
    workoutsMock.value = { workouts: [], loading: true } as any;
    renderAt("Bench Press");
    expect(screen.queryByText("No sessions logged yet")).toBeNull();
    expect(screen.queryByText("Exercise not found")).toBeNull();
  });

  it("opens Form immediately while workout history is still loading", async () => {
    workoutsMock.value = { workouts: [], loading: true };
    renderAt("Bench Press", "form");
    expect(await screen.findByText("Exercise guidance ready")).toBeVisible();
    expect(screen.queryByText("Sessions")).toBeNull();
    expect(screen.queryByText("Best weight")).toBeNull();
  });

  it("renders a timed hold in seconds instead of as repetition PRs", () => {
    workoutsMock.value = {
      loading: false,
      workouts: [
        {
          id: "w1",
          date: RECENT_SESSION_DATE,
          exercises: [
            {
              exerciseId: "plank",
              exerciseName: "Plank",
              category: "core",
              repUnit: "seconds",
              sets: [
                { setNumber: 1, reps: 30, weightKg: 0 },
                { setNumber: 2, reps: 45, weightKg: 0 },
              ],
              caloriesBurned: 0,
            },
          ],
          totalCalories: 0,
          durationMinutes: 5,
          notes: "",
        },
      ],
    } as any;
    renderAt("Plank");
    expect(screen.getByText(/^Longest hold, /)).toBeInTheDocument();
    expect(screen.getByTestId("exercise-figure")).toHaveTextContent(/^45 s$/);
    expect(rows().getByText("2 sets · top 45 s")).toBeInTheDocument();
    expect(screen.queryByText("Bests by reps")).toBeNull();
  });

  it("keeps the highest-rep bodyweight set when opening saved history", () => {
    workoutsMock.value = {
      loading: false,
      workouts: [
        {
          id: "bodyweight-session",
          date: RECENT_SESSION_DATE,
          exercises: [
            {
              exerciseId: "push-ups",
              exerciseName: "Push-Ups",
              sets: [
                { setNumber: 1, reps: 6, weightKg: 0 },
                { setNumber: 2, reps: 10, weightKg: 0 },
              ],
            },
          ],
          totalCalories: 0,
          durationMinutes: 5,
          notes: "",
        },
      ],
    } as any;
    renderAt("Push-Ups");
    expect(rows().getByText("2 sets · top 10 reps")).toBeInTheDocument();
  });
});

describe("ExerciseHistory — a session leads back to its workout", () => {
  it("each recent session opens the saved workout it was part of", () => {
    const bench = (id: string, weightKg: number) => ({
      id,
      date: RECENT_SESSION_DATE,
      exercises: [
        {
          exerciseId: "bench-press",
          exerciseName: "Bench Press",
          category: "push",
          sets: [{ setNumber: 1, reps: 8, weightKg }],
          caloriesBurned: 0,
        },
      ],
      totalCalories: 0,
      durationMinutes: 40,
      notes: "",
    });
    // Two sessions on one day: each row is its own workout, not the day's.
    workoutsMock.value = {
      loading: false,
      workouts: [bench("w-morning", 60), bench("w-evening", 62.5)],
    } as any;
    renderAt("Bench Press");
    const hrefs = rows()
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"))
      .filter((href) => href?.startsWith("/workout/"));
    expect(hrefs.sort()).toEqual(["/workout/w-evening", "/workout/w-morning"]);
    const morning = rows()
      .getAllByRole("link")
      .find((link) => link.getAttribute("href") === "/workout/w-morning");
    expect(morning).toHaveTextContent("60 kg × 8");
  });
});

describe("ExerciseHistory — one line a session", () => {
  const session = (
    id: string,
    hour: number,
    weightKg: number,
    reps: number,
    exerciseName = "Bench Press",
    extra: Record<string, unknown> = {}
  ) => ({
    id,
    date: RECENT_SESSION_DATE,
    createdAt: new Date(
      `${RECENT_SESSION_DATE}T${String(hour).padStart(2, "0")}:00:00`
    ),
    exercises: [{ exerciseName, sets: [{ weightKg, reps }], ...extra }],
  });

  function row(id: string) {
    const link = rows()
      .getAllByRole("link")
      .find((node) => node.getAttribute("href") === `/workout/${id}`);
    if (!link) throw new Error(`Missing session ${id}`);
    return link;
  }

  it("orders same-day sessions by their timestamp and marks the best alone", () => {
    workoutsMock.value = {
      loading: false,
      workouts: [
        session("evening", 18, 60, 6),
        session("first", 8, 60, 8),
        session("morning", 10, 62.5, 8),
      ],
    } as any;
    renderAt("Bench Press");
    expect(
      rows()
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"))
        .filter((href) => href?.startsWith("/workout/"))
    ).toEqual(["/workout/evening", "/workout/morning", "/workout/first"]);
    expect(within(row("evening")).queryByText("Best")).toBeNull();
    expect(within(row("morning")).getByText("Best")).toBeVisible();
  });

  it("leaves warm-ups out of the sets it counts and the sessions it lists", () => {
    workoutsMock.value = {
      loading: false,
      workouts: [
        session("working", 10, 60, 3, "Bench Press", {
          sets: [
            { weightKg: 55, reps: 15, type: "warmup" },
            { weightKg: 60, reps: 3, type: "working" },
          ],
        }),
        session("warmup-only", 8, 70, 10, "Bench Press", {
          sets: [{ weightKg: 70, reps: 10, type: "warmup" }],
        }),
      ],
    } as any;
    renderAt("Bench Press");
    expect(within(row("working")).getByText("60 kg × 3")).toBeVisible();
    expect(screen.queryByRole("link", { name: /70 kg × 10/ })).toBeNull();
  });

  it.each([
    [
      "Bench Press",
      undefined,
      80,
      "3 sets · 80 kg × 8",
      "3 sets of 80 kg, 8 reps",
    ],
    ["Push-Ups", undefined, 0, "3 sets · 8 reps", "3 sets of 8 reps"],
    ["Plank", "seconds", 0, "3 sets · 8 s", "3 sets of 8 seconds"],
  ])("says %s's equal sets once", (name, repUnit, weightKg, shown, spoken) => {
    const sets = Array.from({ length: 3 }, () => ({ weightKg, reps: 8 }));
    workoutsMock.value = {
      loading: false,
      workouts: [session("w", 8, 0, 0, name, { repUnit, sets })],
    } as any;
    renderAt(name);
    expect(within(row("w")).getByText(shown)).toBeVisible();
    expect(within(row("w")).getByText(spoken)).toBeTruthy();
    // Its volume is the chart's to show, and the last session is the row
    // below.
    expect(row("w")).not.toHaveTextContent(/volume|total|Last:/);
  });

  it("shows Bests by reps once there is more than one", () => {
    const at = (reps: number[]) =>
      ({
        loading: false,
        workouts: [
          session("w", 8, 0, 0, "Bench Press", {
            sets: reps.map((r) => ({ weightKg: 80, reps: r })),
          }),
        ],
      }) as any;
    workoutsMock.value = at([8, 8, 8]);
    const { unmount } = renderAt("Bench Press");
    expect(screen.queryByText("Bests by reps")).toBeNull();
    unmount();
    workoutsMock.value = at([8, 5]);
    renderAt("Bench Press");
    expect(screen.getByText("Bests by reps")).toBeVisible();
  });
});
