import { describe, it, expect, vi, afterEach } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import SessionMuscleMapCard from "../SessionMuscleMapCard";
import {
  buildSessionMuscleMap,
  sessionMusclesInWeek,
  type SessionMuscleExerciseInput,
  type SessionWeekState,
} from "@/lib/sessionMuscleMap";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/hooks/useIsDarkTheme", () => ({ useIsDarkTheme: () => true }));

afterEach(() => cleanup());

const working = (n: number) =>
  Array.from({ length: n }, () => ({ reps: 8, type: "working" }));

const RDL: SessionMuscleExerciseInput = {
  exerciseId: "romanian-deadlift",
  exerciseName: "Romanian Deadlift",
  sets: working(4),
};
const PULLDOWN: SessionMuscleExerciseInput = {
  exerciseId: "lat-pulldown",
  exerciseName: "Lat Pulldown",
  sets: working(3),
};
const MODEL = buildSessionMuscleMap([RDL, PULLDOWN]);

const TARGETS = new Map(
  MODEL.rows.map((r) => [r.muscle, { mv: 0, low: 10, high: 20 }])
);

function ready(ended: boolean): SessionWeekState {
  return {
    status: "ready",
    ended,
    rows: sessionMusclesInWeek({
      model: MODEL,
      week: [{ id: "monday", exercises: [RDL] }],
      targets: TARGETS,
      weekEnded: ended,
    }),
  };
}

describe("SessionMuscleMapCard", () => {
  it("names the main work and the helpers, and keys the figures' two shades", () => {
    render(<SessionMuscleMapCard model={MODEL} week={ready(false)} />);

    expect(
      screen.getByRole("heading", { name: "Muscles worked" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("session-muscle-sentence")).toHaveTextContent(
      /^Hamstrings and lats did the main work\. .+ helped\.$/
    );
    expect(
      screen.getByRole("img", { name: "Muscles trained this session" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("session-muscle-front")).toBeInTheDocument();
    expect(screen.getByTestId("session-muscle-back")).toBeInTheDocument();
    for (const key of ["Main work", "Helping", "Not worked"]) {
      expect(screen.getByText(key)).toBeInTheDocument();
    }
  });

  it("reads each muscle's week so far against its range, with a number to aim for", () => {
    render(<SessionMuscleMapCard model={MODEL} week={ready(false)} />);

    expect(
      screen.getByRole("heading", { name: "This session, in your week" })
    ).toBeInTheDocument();
    // Four today and four on Monday: 8 of a 10 to 20 range.
    const spoken = screen.getByText(
      "Hamstrings: 4 main sets this session. 8 this week, aim for 10, of a range of 10 to 20."
    );
    // What the eye reads: the sets today, then the week against its range.
    const row = within(spoken.closest("li") as HTMLElement);
    const seen = (text: string) =>
      row.getByText((_, el) => el?.tagName === "P" && el.textContent === text);
    expect(seen("4 main sets")).toBeInTheDocument();
    // The heading says it is the week, so the row keeps to one line.
    expect(seen("8 this week, aim for 10")).toBeInTheDocument();
    expect(screen.queryByText(/short/)).toBeNull();
    expect(screen.queryByText(/behind/i)).toBeNull();
  });

  it("says a muscle is short only of a week that has ended", () => {
    render(<SessionMuscleMapCard model={MODEL} week={ready(true)} />);
    expect(
      screen.getByText(
        "Hamstrings: 4 main sets this session. 8 that week, 2 short, of a range of 10 to 20."
      )
    ).toBeInTheDocument();
  });

  it("holds the week's place while it is read", () => {
    render(<SessionMuscleMapCard model={MODEL} week={{ status: "loading" }} />);
    expect(
      screen.getByRole("heading", { name: "This session, in your week" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Hamstrings: 4 main sets this session.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/this week/)).toBeNull();
  });

  it("says the session alone when its week cannot be read", () => {
    render(
      <SessionMuscleMapCard model={MODEL} week={{ status: "unavailable" }} />
    );
    expect(
      screen.getByRole("heading", { name: "This session" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/this week/)).toBeNull();
  });

  it("shows three muscles and the rest behind Show all", () => {
    const model = buildSessionMuscleMap([
      { exerciseId: "squat", exerciseName: "Squat", sets: working(3) },
      RDL,
      PULLDOWN,
      {
        exerciseId: "bench-press",
        exerciseName: "Barbell Bench Press",
        sets: working(3),
      },
      {
        exerciseId: "lateral-raise",
        exerciseName: "Lateral Raise",
        sets: working(3),
      },
      {
        exerciseId: "standing-calf-raise",
        exerciseName: "Standing Calf Raise",
        sets: working(3),
      },
    ]);
    expect(model.rows.length).toBeGreaterThan(4);
    render(
      <SessionMuscleMapCard model={model} week={{ status: "unavailable" }} />
    );

    const more = screen.getByRole("button", {
      name: `Show all ${model.rows.length} muscles`,
    });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(more).toHaveTextContent("Show fewer");
  });

  it("leaves the figures out when the screen already leads with one", () => {
    render(
      <SessionMuscleMapCard
        model={MODEL}
        week={{ status: "unavailable" }}
        showFigure={false}
      />
    );
    expect(screen.queryByRole("img", { name: /Muscles trained/ })).toBeNull();
    expect(screen.queryByText("Main work")).toBeNull();
    expect(screen.getByTestId("session-muscle-sentence")).toBeInTheDocument();
  });

  it("draws nothing for a session of exercises it does not recognise", () => {
    const { container } = render(
      <SessionMuscleMapCard
        model={buildSessionMuscleMap([
          { exerciseName: "Something I made up", sets: working(3) },
        ])}
        week={{ status: "unavailable" }}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
