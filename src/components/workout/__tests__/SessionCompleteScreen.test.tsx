/**
 * The completion screen's header stats — pinned because they disagreed with
 * each other on a real session.
 *
 * A device screenshot (2026-08-04) showed "Legs — Deadlift Focus" reporting
 * SETS 4 and VOLUME 240kg while the only exercise listed read
 * "Cable Crunch — 10 kg × 12 — 2/2 sets". Three numbers, one session, two
 * different definitions of a set: VOLUME and the per-exercise rows both
 * excluded the auto-generated warm-up ramp, and SETS did not.
 *
 * This file exists because the screen had no test at all, which is how the
 * inconsistency survived — the same reason the old plateau detector and the
 * weekly volume card were untested when their bugs shipped.
 */
import { describe, it, expect, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import SessionCompleteScreen from "../SessionCompleteScreen";
import type { ProgramExercise } from "@/features/program/programTypes";
import type { SetPR } from "@/lib/prTracking";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
/* The three headline figures count up as the screen opens (DS3). These
   tests read the figures, so they run with Reduce Motion on, where each
   is plain text from the first paint; the count itself is pinned in the
   last describe, with motion allowed. */
const motionPref = vi.hoisted(() => ({ reduce: true }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => motionPref.reduce,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    profile: { preferredWeightUnit: "kg" },
    user: { uid: "u1" },
  }),
}));
// Not under test here, and it pulls the streaks provider + Firestore in.

function exercise(name: string, sets: number): ProgramExercise {
  return {
    name,
    exerciseId: "cable-crunch",
    instanceId: `i-${name}`,
    movementCategory: "core",
    sets,
    reps: 12,
    baseReps: 12,
    weight: 10,
    progressionType: "double",
    lastSuccessfulWeight: 10,
    lastAttemptedWeight: 10,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
  } as unknown as ProgramExercise;
}

function renderScreen(
  setLogs: Array<Array<Record<string, unknown>>>,
  exercises: ProgramExercise[] = [exercise("Cable Crunch", 2)]
) {
  return render(
    <SessionCompleteScreen
      dayName="Legs — Deadlift Focus"
      exercises={exercises}
      setLogs={setLogs as never}
      firedPRs={new Map()}
      sessionDurationMinutes={24}
      completing={false}
      onFinish={() => {}}
      onClose={() => {}}
    />
  );
}

/** The display figure: the work done, the screen's one figure (DS4). */
const figure = () => document.querySelector("[data-finish-figure]")!;
/** What the figure counts, and how long the session took. */
const caption = () => document.querySelector("[data-finish-caption]")!;

describe("SessionCompleteScreen — header stats agree with each other", () => {
  it("shows the result before Save without opening Session details", async () => {
    renderScreen([
      [{ reps: 12, weight: 10, completed: true, type: "working" }],
    ]);
    await waitFor(() => expect(figure()).toHaveTextContent("120"));
    expect(figure()).toBeVisible();
    expect(caption()).toHaveTextContent("kg lifted in 24 min");
    expect(caption()).toBeVisible();
    expect(figure().closest("details")).toBeNull();
    expect(
      figure().compareDocumentPosition(
        screen.getByRole("button", { name: "Save workout" })
      ) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("SETS counts working sets only, not the warm-up ramp", () => {
    // The production shape: two warm-up rows the ramp generated, two working
    // sets the user actually prescribed. Pre-fix this rendered SETS 4.
    renderScreen([
      [
        { reps: 10, weight: 5, completed: true, type: "warmup" },
        { reps: 10, weight: 7.5, completed: true, type: "warmup" },
        { reps: 12, weight: 10, completed: true, type: "working" },
        { reps: 12, weight: 10, completed: true, type: "working" },
      ],
    ]);

    // The per-exercise row is the number the user reads as authoritative.
    expect(screen.getByText("2/2 sets")).toBeInTheDocument();
    // The session's count must now say the same thing.
    expect(document.querySelector("[data-session-sets]")).toHaveTextContent(
      "2 sets"
    );
    expect(screen.queryByText("4 sets")).toBeNull();
  });

  it("does not count sets the user never completed", () => {
    renderScreen([
      [
        { reps: 12, weight: 10, completed: true, type: "working" },
        { reps: 12, weight: 10, completed: false, type: "working" },
      ],
    ]);
    expect(screen.getByText("1/2 sets")).toBeInTheDocument();
  });

  it("VOLUME excludes a timed hold, and agrees with what gets saved", () => {
    /* A hold's `reps` is a DURATION, so weight × reps is not a weight
       moved. Every writer excludes timed exercises from the `totalVolume`
       it persists — but this stat FLATTENED `setLogs`, throwing away the
       exercise each set belonged to, and `repUnit` lives on the exercise.
       So the headline the user reads on finishing and the figure saved
       moments later disagreed by the whole hold: 240 vs "1.4k" here. */
    const plank = {
      ...exercise("Weighted Plank", 1),
      exerciseId: "weighted-plank",
      repUnit: "seconds",
    } as unknown as ProgramExercise;

    renderScreen(
      [
        [
          { reps: 12, weight: 10, completed: true, type: "working" },
          { reps: 12, weight: 10, completed: true, type: "working" },
        ],
        [{ reps: 60, weight: 20, completed: true, type: "working" }],
      ],
      [exercise("Cable Crunch", 2), plank]
    );

    expect(screen.getByText("240")).toBeInTheDocument();
    expect(screen.queryByText("1.4k")).toBeNull();
    // The hold still happened: it counts toward SETS (3) and is listed.
    expect(screen.getByText("Weighted Plank")).toBeInTheDocument();
    expect(screen.getByText("20 kg × 60 s")).toBeInTheDocument();
  });

  it("shows the highest completed bodyweight rep count, excluding warm-ups", () => {
    renderScreen(
      [
        [
          { reps: 20, weight: 0, completed: true, type: "warmup" },
          { reps: 6, weight: 0, completed: true, type: "working" },
          { reps: 10, weight: 0, completed: true, type: "working" },
          { reps: 30, weight: 0, completed: false, type: "working" },
        ],
      ],
      [exercise("Push-up", 2)]
    );
    expect(screen.getByText("10 reps")).toBeInTheDocument();
    expect(screen.getByText("2/2 sets")).toBeInTheDocument();
  });

  it("shows the longest completed unweighted hold in seconds", () => {
    renderScreen(
      [
        [
          { reps: 30, weight: 0, completed: true, type: "working" },
          { reps: 60, weight: 0, completed: true, type: "working" },
        ],
      ],
      [{ ...exercise("Plank", 2), repUnit: "seconds" }]
    );
    expect(screen.getByText("60 s")).toBeInTheDocument();
  });

  it("compares timed sets by duration when their loads differ", () => {
    renderScreen(
      [
        [
          { reps: 30, weight: 20, completed: true, type: "working" },
          { reps: 60, weight: 0, completed: true, type: "working" },
          { reps: 90, weight: 0, completed: true, type: "warmup" },
          { reps: 120, weight: 0, completed: false, type: "working" },
        ],
      ],
      [{ ...exercise("Plank", 3), repUnit: "seconds" }]
    );
    expect(screen.getByText("60 s")).toBeInTheDocument();
    expect(screen.queryByText("20 kg × 30 s")).toBeNull();
  });

  it("keeps the loaded best set based on weight times reps", () => {
    renderScreen(
      [
        [
          { reps: 5, weight: 80, completed: true, type: "working" },
          { reps: 10, weight: 60, completed: true, type: "working" },
          { reps: 50, weight: 0, completed: true, type: "working" },
        ],
      ],
      [exercise("Squat", 3)]
    );
    expect(screen.getByText("60 kg × 10")).toBeInTheDocument();
  });

  it("still counts a loaded exercise that is not timed", () => {
    /* The guard keys on repUnit, and the type admits "reps" as an
       explicit value — so a truthiness check would drop ordinary work.
       An exclusion that over-fires costs what the omission did. */
    const repsMarked = {
      ...exercise("Cable Row", 1),
      repUnit: "reps",
    } as unknown as ProgramExercise;

    renderScreen(
      [[{ reps: 10, weight: 50, completed: true, type: "working" }]],
      [repsMarked]
    );
    expect(screen.getByText("500")).toBeInTheDocument();
  });

  it("renders the day name without the raw dayType suffix", () => {
    // Guards the 2026-08-04 fix: this used to render
    // "Legs — Deadlift Focus · legs", and "· full_body" on full-body days.
    renderScreen([
      [{ reps: 12, weight: 10, completed: true, type: "working" }],
    ]);
    expect(
      screen.getByRole("heading", { name: "Review workout" })
    ).toBeInTheDocument();
    // A generated day handed no week is its type (Lift19), named in the
    // kicker before the date.
    expect(screen.getByText(/^Legs · /)).toBeInTheDocument();
    expect(screen.queryByText(/· legs/)).toBeNull();
  });
});

/**
 * No share affordance on this screen — the phantom-post regression pin.
 *
 * Until 2026-08-04 this screen carried "Share Workout" (image card) and
 * "Share to circle". Both fired BEFORE the save, because "Save workout" is a
 * separate button — so "Share to circle" → "Close without saving" published
 * a `session_completed` event for a session that was never written. Sharing
 * moved to `/workout/:id`, where the record exists first and that sequence
 * is impossible.
 *
 * This asserts absence, which is normally a weak test. It earns its place
 * because the thing it forbids is a defect that already shipped once, and
 * the natural instinct when adding a feature here is to put a share button
 * back on the celebration screen.
 */
describe("SessionCompleteScreen — sharing lives on the saved record", () => {
  const twoWorking = [
    [
      { reps: 12, weight: 10, completed: true, type: "working" },
      { reps: 12, weight: 10, completed: true, type: "working" },
    ],
  ];

  it("offers no way to share a session that has not been saved yet", () => {
    renderScreen(twoWorking);

    expect(screen.queryByRole("button", { name: /share/i })).toBeNull();
    expect(screen.queryByText(/share to circle/i)).toBeNull();
  });

  it("still offers exactly Save and Close", () => {
    renderScreen(twoWorking);

    expect(screen.getByRole("button", { name: /save workout/i })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /close without saving/i })
    ).toBeTruthy();
  });
});

describe("save comes before session detail", () => {
  it("labels the unsaved state and keeps details collapsed", () => {
    renderScreen([
      [{ reps: 12, weight: 10, completed: true, type: "working" }],
    ]);
    expect(screen.getByRole("status")).toHaveTextContent("Not saved yet");
    const detail = screen.getByText("Session details").closest("details")!;
    expect(detail.open).toBe(false);
    expect(
      screen
        .getByRole("button", { name: "Save workout" })
        .compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
  it("prevents save and close while persistence is pending", () => {
    const finish = vi.fn(),
      close = vi.fn();
    render(
      <SessionCompleteScreen
        dayName="Upper"
        exercises={[]}
        setLogs={[]}
        firedPRs={new Map()}
        sessionDurationMinutes={20}
        completing
        onFinish={finish}
        onClose={close}
      />
    );
    const save = screen.getByRole("button", { name: /Save workout/ });
    expect(save).toBeDisabled();
    const cancel = screen.getByRole("button", { name: "Close without saving" });
    expect(cancel).toBeDisabled();
    fireEvent.click(save);
    fireEvent.click(cancel);
    expect(finish).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });
});

/**
 * DS3's finish screen: the numbers as plain figures over the words that say
 * what they count, new bests in gold with their drawing, and the muscles the
 * session worked.
 */
describe("SessionCompleteScreen — what the session did (DS3)", () => {
  const benchBest = {
    kind: "best",
    bucket: "8rm",
    weight: 80,
    reps: 8,
    previousBest: { weight: 77.5, reps: 8, date: "2026-09-20" },
    bestBeforeSession: { weight: 77.5, reps: 8, date: "2026-09-20" },
  } as unknown as SetPR;
  const bench = {
    ...exercise("Bench Press", 3),
    exerciseId: "bench-press",
    movementCategory: "horizontal_push",
  } as ProgramExercise;

  function renderWith(
    props: Partial<Parameters<typeof SessionCompleteScreen>[0]>,
    setLogs: Array<Array<Record<string, unknown>>> = [
      [{ reps: 12, weight: 10, completed: true, type: "working" }],
    ],
    exercises: ProgramExercise[] = [exercise("Cable Crunch", 2)]
  ) {
    return render(
      <SessionCompleteScreen
        dayName="Push — Chest Focus"
        exercises={exercises}
        setLogs={setLogs as never}
        firedPRs={new Map()}
        sessionDurationMinutes={24}
        completing={false}
        onFinish={() => {}}
        onClose={() => {}}
        {...props}
      />
    );
  }

  it("names each number by what it counts", () => {
    renderWith({});
    // One figure, its caption saying what it counts and how long it took.
    expect(caption()).toHaveTextContent("kg lifted in 24 min");
    expect(document.querySelector("[data-session-sets]")).toHaveTextContent(
      "1 set"
    );
  });

  it("writes an hour or more as hours and minutes", () => {
    renderWith({ sessionDurationMinutes: 65 });
    expect(caption()).toHaveTextContent("kg lifted in 1 h 5 min");
    expect(screen.queryByText(/hours/)).toBeNull();
  });

  it("gives a bodyweight session its reps rather than 0 kg lifted", () => {
    renderWith({}, [
      [
        { reps: 8, weight: 0, completed: true, type: "working" },
        { reps: 7, weight: 0, completed: true, type: "working" },
      ],
    ]);
    expect(figure()).toHaveTextContent("15");
    expect(caption()).toHaveTextContent("reps in 24 min");
    expect(screen.queryByText(/kg lifted/)).toBeNull();
  });

  it("gives a session of holds alone its sets, having no reps to give", () => {
    renderWith(
      {},
      [
        [
          { reps: 40, weight: 0, completed: true, type: "working" },
          { reps: 35, weight: 0, completed: true, type: "working" },
        ],
      ],
      [{ ...exercise("Plank", 2), repUnit: "seconds" }]
    );
    expect(figure()).toHaveTextContent(/^2$/);
    expect(caption()).toHaveTextContent("sets in 24 min");
  });

  it("puts a new best in gold, with its reviewed drawing", () => {
    renderWith(
      { prResults: new Map([["Bench Press:8rm", benchBest]]) },
      [[{ reps: 8, weight: 80, completed: true, type: "working" }]],
      [bench]
    );
    const heading = screen.getByRole("heading", { name: /New bests/ });
    const card = heading.parentElement!;
    expect(card).toHaveTextContent("Bench Press");
    expect(within(card).getByText("80 kg × 8")).toHaveClass(
      "text-achievement-strong"
    );
    expect(card).toHaveTextContent("Was 77.5 kg × 8");
    expect(card.querySelector('[data-thumb="drawing"]')).not.toBeNull();
  });

  it("shows a new best against the best from before the session", () => {
    // After rising sets in one rep range, the best a set beat is the set
    // before it. The finish sums the session up, and "Was" there reads as
    // the best the lifter came in with, so that is the one it shows.
    const risen = {
      ...benchBest,
      weight: 82.5,
      previousBest: { weight: 80, reps: 8, date: "2026-09-28" },
      bestBeforeSession: { weight: 75, reps: 8, date: "2026-09-20" },
    } as SetPR;
    renderWith(
      { prResults: new Map([["Bench Press:8rm", risen]]) },
      [[{ reps: 8, weight: 82.5, completed: true, type: "working" }]],
      [bench]
    );
    const card = screen.getByRole("heading", {
      name: /New bests/,
    }).parentElement!;
    expect(card).toHaveTextContent("82.5 kg × 8");
    expect(card).toHaveTextContent("Was 75 kg × 8");
    expect(card).not.toHaveTextContent("Was 80 kg × 8");
  });

  it("reports a first set in a rep range without the gold", () => {
    const first = {
      kind: "bucket-first",
      bucket: "3rm",
      weight: 90,
      reps: 3,
      previousBest: { weight: 80, reps: 8, date: "2026-09-20" },
    } as unknown as SetPR;
    renderWith({ prResults: new Map([["Cable Crunch:3rm", first]]) });
    expect(screen.queryByRole("heading", { name: /New bests/ })).toBeNull();
    const line = screen.getByText(/First time at/).closest("p")!;
    expect(line).toHaveTextContent("Cable Crunch · First time at 2–3 reps.");
    expect(line.querySelector(".text-achievement-strong")).toBeNull();
  });

  it("counts working sets by muscle, main work first, warm-ups left out", () => {
    const press = {
      ...exercise("Bench Press", 3),
      exerciseId: "bench-press",
      movementCategory: "horizontal_push",
    } as ProgramExercise;
    const dips = {
      ...exercise("Dips", 2),
      exerciseId: "dips",
      movementCategory: "arms_triceps",
    } as ProgramExercise;
    renderWith(
      {},
      [
        [
          { reps: 10, weight: 40, completed: true, type: "warmup" },
          { reps: 8, weight: 80, completed: true, type: "working" },
          { reps: 8, weight: 80, completed: true, type: "working" },
          { reps: 8, weight: 80, completed: true, type: "working" },
        ],
        [{ reps: 10, weight: 0, completed: true, type: "working" }],
      ],
      [press, dips]
    );
    const heading = screen.getByRole("heading", { name: "Muscles worked" });
    const card = within(heading.closest("section")!);
    expect(card.getByTestId("session-muscle-sentence")).toHaveTextContent(
      "Chest did the main work. Front delts and triceps helped."
    );
    /* Before the save there is no week to read: the rows say the session
       alone. */
    expect(
      card.getByRole("heading", { name: "This session" })
    ).toBeInTheDocument();
    expect(
      card
        .getAllByRole("listitem")
        .map((row) => row.querySelector(".sr-only")?.textContent)
    ).toEqual([
      // Three bench sets and the dip, its warm-up left out.
      "Chest: 4 main sets this session.",
      "Front delts: 4 helping sets this session.",
      "Triceps: 4 helping sets this session.",
    ]);
    /* Bench Press has a released drawing and is the first working lift:
       it is the first screen's object, so the muscles card draws the
       muscles. */
    expect(
      document.querySelector("[data-finish-object] [data-lead-drawing]")
    ).toHaveAttribute("data-lead-drawing", "Bench Press");
    expect(
      within(heading.closest(".\\@container")!).getByRole("img", {
        name: "Muscles trained this session",
      })
    ).toBeInTheDocument();
  });

  it("draws the first lift that got a working set, and the muscles when none is drawn", () => {
    const skipped = {
      ...exercise("Bench Press", 3),
      exerciseId: "bench-press",
      movementCategory: "horizontal_push",
    } as ProgramExercise;
    const custom = {
      ...exercise("My Cable Thing", 2),
      exerciseId: "custom-cable-thing",
      movementCategory: "arms_triceps",
    } as ProgramExercise;
    renderWith(
      {},
      [[], [{ reps: 10, weight: 20, completed: true, type: "working" }]],
      [skipped, custom]
    );
    expect(document.querySelector("[data-lead-drawing]")).toBeNull();
    expect(
      screen.getByRole("img", { name: "Muscles trained this session" })
    ).toBeInTheDocument();
  });
});

describe("SessionCompleteScreen — the figures count up (DS3)", () => {
  it("counts each headline figure up from zero when motion is allowed", async () => {
    motionPref.reduce = false;
    try {
      renderScreen([
        [{ reps: 12, weight: 10, completed: true, type: "working" }],
      ]);
      // Anchored on a positive: it starts at nothing, then lands.
      expect(figure().textContent).toBe("0");
      await waitFor(() => expect(figure().textContent).toBe("120"));
    } finally {
      motionPref.reduce = true;
    }
  });

  it("writes the figure plainly from the first paint under Reduce Motion", () => {
    renderScreen([
      [{ reps: 12, weight: 10, completed: true, type: "working" }],
    ]);
    expect(figure().textContent).toBe("120");
  });
});
