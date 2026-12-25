/**
 * RunLaunchCard contract (run fast-launch arc). Pins the planned one-tap
 * launch surface: identity + metric + eyebrow, and the three actions
 * (Start / Customize / Back). ShoeSelector is stubbed to keep this off the
 * Firestore/router path. See spec `spec-run-fast-launch.md` §4.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { RUN } from "@/test/journeyScreens";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import RunLaunchCard from "../RunLaunchCard";
import { RUN_TEMPLATES, type RunTemplate } from "@/lib/workoutTemplates";

/* These components read the display unit, which resolves from the auth
   profile — and `useAuth` throws outside an AuthProvider, which none of
   these render inside. Mocking the one-export hook rather than `@/lib/auth`
   keeps the blast radius at one symbol: a bare factory mock of `auth` would
   leave its other exports undefined and fail at some unrelated call site.
   Metric is the app default, so the existing assertions are unaffected. */
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

vi.mock("../ShoeSelector", () => ({
  default: () => <div data-testid="shoe" />,
}));
vi.mock("../RunMapLazy", () => ({
  default: () => <div data-testid="mock-run-map" />,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

afterEach(() => cleanup());

const workout: RunTemplate = {
  id: "easy_30",
  name: "Easy 30",
  type: "easy",
  icon: "person-standing",
  description: "Conversational pace — recovery day",
  estimatedDuration: 30,
  config: { targetDistanceKm: 5 },
};

function setup(
  overrides: Partial<React.ComponentProps<typeof RunLaunchCard>> = {}
) {
  const onStart = vi.fn();
  const onCustomize = vi.fn();
  const onBack = vi.fn();
  const onSelectShoe = vi.fn();
  render(
    <RunLaunchCard
      workout={workout}
      prefill={{
        activityType: "easy",
        target: { type: "distance", value: 5000 },
      }}
      strip={null}
      isExtra={false}
      selectedShoeId={null}
      onSelectShoe={onSelectShoe}
      onStart={onStart}
      onCustomize={onCustomize}
      onBack={onBack}
      {...overrides}
    />
  );
  return { onStart, onCustomize, onBack };
}

describe("RunLaunchCard", () => {
  it("Run21 (3): carries what the run is and how it should feel, closed", () => {
    setup({ purpose: "Easy day — it makes the hard days work." });
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).not.toHaveAttribute("open");
    expect(why).toHaveTextContent(
      /What it is.*Relaxed running at a chatty pace/
    );
    expect(why).toHaveTextContent(
      /Why it’s in your week.*it makes the hard days work/
    );
    expect(why).toHaveTextContent(/If it feels wrong.*Slow down/);
  });

  it("Run21 (2): gives the run one feel line above 'Why this run', in its description's place", () => {
    setup();
    const feel = screen
      .getAllByText("Easy: you can talk in full sentences. Slower is fine.")
      .filter((el) => el.closest("details") === null);
    expect(feel).toHaveLength(1);
    expect(screen.queryByText(/Conversational pace/)).toBeNull();
  });

  it("Run21 (2): a run with strides says its time includes them, after its feel line", () => {
    setup({
      workout: {
        id: "easy_30_strides",
        name: "Easy 30 + strides",
        type: "easy",
        icon: "person-standing",
        description:
          "Conversational pace; finish with 4 \u00d7 20s strides \u2014 relaxed fast, walk back between",
        estimatedDuration: 30,
        config: { strides: { reps: 4, workSeconds: 20 } },
      },
      prefill: { activityType: "easy", target: { type: "time", value: 1800 } },
    });
    expect(
      screen.getByText(
        "Easy, then quick and relaxed on the strides: fast but smooth, never a sprint. 30 min in all, strides included."
      )
    ).toBeInTheDocument();
  });

  it("Run24 (5): names a long run's race-pace blocks, with their size and pace", () => {
    // Eng1 call 12: the one long run that runs race pace is the plan's
    // race-pace long run; a plain long run no longer finishes at it.
    const twin = RUN_TEMPLATES.find((t) => t.id === "long_16k_hmp")!;
    const blocks = twin.config.racePaceBlocks!;
    setup({
      workout: twin,
      racePace: { kind: "blocks" as const, goalPaceS: 300 },
    });
    expect(
      screen.getByRole("heading", { name: twin.name })
    ).toBeInTheDocument();
    expect(
      screen.getByText(`${blocks.reps} × ${blocks.blockKm} km at 5:00 /km`)
    ).toBeInTheDocument();
  });

  it("Run21 (3): names a tempo at the goal race pace, with its own lines", () => {
    setup({
      workout: {
        id: "tempo_20",
        name: "20 Min Tempo",
        type: "tempo",
        icon: "zap",
        description: "Comfortably hard, sustained effort",
        estimatedDuration: 30,
        config: {
          tempo: { warmupSec: 300, workSecs: [1200], cooldownSec: 300 },
        },
      },
      prefill: { activityType: "tempo", target: { type: "pace", value: 300 } },
      racePace: { kind: "tempo", goalPaceS: 300 },
    });
    expect(
      screen.getByRole("heading", { name: "20 Min Tempo at race pace" })
    ).toBeInTheDocument();
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(
      /What it is.*20 minutes at your goal race pace/
    );
    expect(why).toHaveTextContent(/How it should feel.*Race pace: even/);
    // A long run's finish line is a long run's.
    expect(screen.queryByText(/^Last /)).toBeNull();
  });

  it("renders the workout name, distance metric and default eyebrow", () => {
    setup();
    expect(screen.getByText("Easy 30")).toBeInTheDocument();
    expect(screen.getByText("5 km")).toBeInTheDocument();
    expect(screen.getByText("Today · Run day")).toBeInTheDocument();
    const card = screen
      .getByRole("heading", { name: "Easy 30" })
      .closest("div.rounded-2xl")!;
    expect(card).toHaveClass("bg-card", "surface-flat");
    expect(card.parentElement).not.toHaveClass("justify-center");
  });

  it("Start fires onStart once", () => {
    const { onStart } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Start Easy 30/i }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("Customise fires onCustomize", () => {
    const { onCustomize } = setup();
    // The E2E journeys open the run's setup by this (src/test/journeyScreens.ts).
    fireEvent.click(screen.getByRole("button", { name: RUN.customise }));
    expect(onCustomize).toHaveBeenCalledTimes(1);
  });

  it("Back fires onBack", () => {
    const { onBack } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Back/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("shows the 'Extra run' eyebrow when isExtra is true", () => {
    setup({ isExtra: true });
    expect(screen.getByText("Extra run")).toBeInTheDocument();
    expect(screen.queryByText("Today · Run day")).not.toBeInTheDocument();
  });

  /* Run20 (1): with no pace to prescribe, a tempo and an interval session
     say how they should feel where a pace would be. */
  describe("a quality session with no pace", () => {
    const tempo: RunTemplate = {
      id: "tempo_20",
      name: "20 Min Tempo",
      type: "tempo",
      icon: "Zap",
      description: "5 min warmup → 20 min tempo → 5 min cooldown",
      estimatedDuration: 30,
      config: {},
    };
    const intervals: RunTemplate = {
      id: "5x1k",
      name: "5×1K Intervals",
      type: "intervals",
      icon: "RefreshCw",
      description: "5 reps of 1 km with 90s rest",
      estimatedDuration: 35,
      config: {},
    };

    // Run21 (2): the one feel line says it, its effort word first; R2's own
    // line beside it said the same thing twice. ("Why this run" repeats it
    // under "How it should feel", one tap away.)
    it("a tempo says comfortably hard, once", () => {
      setup({ workout: tempo, prefill: { activityType: "tempo" } });
      expect(
        screen.getAllByText(/^Comfortably hard/, { selector: "p" })
      ).toHaveLength(1);
      expect(screen.queryByText(/\/km/)).not.toBeInTheDocument();
    });

    it("the first hard session back says to go by feel first (F3)", () => {
      setup({
        workout: tempo,
        prefill: { activityType: "tempo", byFeel: true },
      });
      expect(
        screen.getByText(
          /^First harder run back\. Go by feel\. Comfortably hard/,
          { selector: "p" }
        )
      ).toBeInTheDocument();
    });

    it("an interval session says hard, and even", () => {
      setup({
        workout: intervals,
        prefill: {
          activityType: "intervals",
          intervals: {
            reps: 5,
            workDistance: 1000,
            restDuration: 90,
            warmupDuration: 600,
            cooldownDuration: 300,
          },
        },
      });
      expect(screen.getByText("5 × 1K")).toBeInTheDocument();
      expect(
        screen.getAllByText(/^Hard, and even/, { selector: "p" })
      ).toHaveLength(1);
    });

    it("a tempo with a pace shows the pace, and the one feel line", () => {
      setup({
        workout: tempo,
        prefill: {
          activityType: "tempo",
          target: { type: "pace", value: 320 },
        },
      });
      expect(screen.getByText("5:20 /km")).toBeInTheDocument();
      expect(
        screen.getAllByText(/^Comfortably hard/, { selector: "p" })
      ).toHaveLength(1);
    });
  });
});

it("opens run help without starting or customizing the planned run", () => {
  const onHelp = vi.fn();
  const { onStart, onCustomize, onBack } = setup({ onHelp });
  fireEvent.click(screen.getByRole("button", { name: "How runs work" }));
  expect(onHelp).toHaveBeenCalledTimes(1);
  expect(onStart).not.toHaveBeenCalled();
  expect(onCustomize).not.toHaveBeenCalled();
  expect(onBack).not.toHaveBeenCalled();
});

it("switches between Outdoor map and Treadmill indoor cockpit and updates the Start label", () => {
  const { onStart } = setup();
  expect(screen.getByTestId("mock-run-map")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("radio", { name: "Treadmill" }));
  expect(screen.queryByTestId("mock-run-map")).toBeNull();
  expect(screen.getByText("Indoor treadmill")).toBeInTheDocument();

  fireEvent.click(
    screen.getByRole("button", { name: "Start Easy 30 on treadmill" })
  );
  expect(onStart).toHaveBeenCalledTimes(1);
});
