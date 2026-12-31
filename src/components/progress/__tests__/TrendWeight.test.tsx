/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { localDateString } from "@/lib/dateHelpers";

// Recharts' ResponsiveContainer renders nothing at 0x0 in jsdom, and the
// SVG primitives don't surface their text labels usefully. Mock the chart
// to passthrough children so we can assert the surrounding copy (header,
// projection) — that's where every raw-figure decision lives.
vi.mock("recharts", function () {
  const Pass = function ({ children }: any) {
    return <div>{children}</div>;
  };
  const Noop = function () {
    return null;
  };
  return {
    ResponsiveContainer: Pass,
    ComposedChart: Pass,
    Area: Noop,
    Scatter: Noop,
    XAxis: Noop,
    YAxis: Noop,
    ReferenceDot: Noop,
    ReferenceLine: Noop,
    Tooltip: Noop,
  };
});

const profileRef: { current: any } = { current: null };
const updateProfile = vi.hoisted(() => vi.fn());
const mirrorProgramGoal = vi.fn();
vi.mock("@/lib/resolveProgramGoalMirror", () => ({
  mirrorProgramGoal: (...args: unknown[]) => mirrorProgramGoal(...args),
}));
vi.mock("@/lib/auth", function () {
  return {
    useAuth: function () {
      return {
        user: { uid: "u1" },
        profile: profileRef.current,
        updateProfile,
      };
    },
    useUid: function () {
      return "u1";
    },
  };
});

const logsRef: { current: { date: string; weight: number }[] } = {
  current: [],
};
vi.mock("@/lib/api", function () {
  return {
    fetchBodyweightLogs: function () {
      return Promise.resolve(logsRef.current);
    },
  };
});

import { TrendWeight } from "../TrendWeight";

// A descending series spanning >30 days, ending today, with enough
// points to clear the T3 projection gate (≥5 points, ≥30-day window).
function descendingSeries(): { date: string; weight: number }[] {
  const out: { date: string; weight: number }[] = [];
  const points = 12;
  for (let i = 0; i < points; i++) {
    const daysAgo = (points - 1 - i) * 4; // 0..44 days ago
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    out.push({
      date: localDateString(d),
      weight: 85 - i * 0.4,
    });
  }
  return out;
}

describe("TrendWeight — #984 hide the number", function () {
  beforeEach(function () {
    logsRef.current = descendingSeries();
  });

  it("shows the raw trend figure when hideWeightNumber is off", async function () {
    profileRef.current = {
      preferredWeightUnit: "kg",
      hideWeightNumber: false,
      // The user's own goal (Settings → Nutrition), not one derived
      // from the programme.
      goalWeightKg: 75,
      weeklyRateKg: -0.5,
      program: { goal: "cut" },
    };
    render(<TrendWeight />);
    await waitFor(function () {
      expect(screen.getByTestId("weight-figure")).toBeInTheDocument();
    });
    // A kg figure is rendered in the header (the non-hidden path).
    expect(screen.getAllByText(/kg/).length).toBeGreaterThan(0);
  });

  it("hides the numbers from the chart itself, and says so when that isn’t saved", async function () {
    profileRef.current = { preferredWeightUnit: "kg", hideWeightNumber: false };
    updateProfile.mockResolvedValue({ ok: false });
    const { rerender } = render(<TrendWeight />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Hide weight numbers" })
    );
    expect(updateProfile).toHaveBeenCalledWith({ hideWeightNumber: true });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t change weight visibility. Try again."
    );
    profileRef.current = { preferredWeightUnit: "kg", hideWeightNumber: true };
    rerender(<TrendWeight timeRange="1M" />);
    expect(
      screen.getByRole("button", { name: "Show weight numbers" })
    ).toBeInTheDocument();
    expect(screen.queryByTestId("weight-figure")).toBeNull();
  });

  it("renders stone and pounds in the header when preferredWeightUnit is st", async function () {
    profileRef.current = {
      preferredWeightUnit: "st",
      hideWeightNumber: false,
      goalWeightKg: 75,
      weeklyRateKg: -0.5,
      program: { goal: "cut" },
    };
    render(<TrendWeight />);
    await waitFor(function () {
      expect(screen.getByTestId("weight-figure")).toBeInTheDocument();
    });
    expect(screen.getByTestId("weight-figure").textContent).toMatch(
      /^\d+ st [\d.]+ lb$/
    );
    expect(screen.getByTestId("weight-line").textContent).toMatch(/to go\b/);
  });

  it("with hideWeightNumber on: no raw weight figure, qualitative direction shown, projection date still rendered", async function () {
    profileRef.current = {
      preferredWeightUnit: "kg",
      hideWeightNumber: true,
      // The user's own goal (Settings → Nutrition), not one derived
      // from the programme.
      goalWeightKg: 75,
      weeklyRateKg: -0.5,
      program: { goal: "cut" },
    };
    const { container } = render(<TrendWeight />);

    await waitFor(function () {
      // Qualitative headline (toward goal, since cut + descending).
      expect(
        screen.getByText(/Trending toward your goal|Holding steady/i)
      ).toBeInTheDocument();
    });

    // No figure.
    expect(screen.queryByTestId("weight-figure")).not.toBeInTheDocument();
    // No "kg"/"lbs" unit text anywhere (header / axis / tooltip figures gone).
    expect(container.textContent || "").not.toMatch(/\bkg\b|\blbs\b/);

    // Projection date framing is preserved (date is motivational, not a
    // body-weight figure) — "At this rate, goal by ...".
    expect(screen.getByText(/At this rate, goal by/i)).toBeInTheDocument();
  });
});

describe("TrendWeight — the goal is the user's own", function () {
  beforeEach(function () {
    logsRef.current = descendingSeries();
  });

  it("draws the goal the user set, not the programme's start weight less 5 kg", async function () {
    profileRef.current = {
      preferredWeightUnit: "kg",
      hideWeightNumber: false,
      goalWeightKg: 78,
      weeklyRateKg: -0.5,
      // The old derivation would have invented 85 - 5 = 80.
      program: { goal: "cut", startWeight: 85 },
    };
    render(<TrendWeight />);
    await waitFor(function () {
      expect(screen.getByTestId("weight-figure")).toBeInTheDocument();
    });
    // The header's distance to goal is measured from the user's 78.
    // (The chart's own "Goal:" label is SVG that jsdom does not lay out.)
    const trend = parseFloat(
      screen.getByTestId("weight-figure").textContent ?? ""
    );
    const line = screen.getByTestId("weight-line").textContent ?? "";
    const toGoal = Number(/([\d.]+)\s*kg to go\b/.exec(line)?.[1]);
    expect(Number.isFinite(trend)).toBe(true);
    expect(toGoal).toBeCloseTo(Math.abs(trend - 78), 1);
    expect(toGoal).not.toBeCloseTo(Math.abs(trend - 80), 1);
  });

  it("draws no goal for a maintainer", async function () {
    profileRef.current = {
      preferredWeightUnit: "kg",
      hideWeightNumber: false,
      // Onboarding's default: the signup weight at a rate of 0.
      goalWeightKg: 85,
      weeklyRateKg: 0,
      program: { goal: "recomp", startWeight: 85 },
    };
    render(<TrendWeight />);
    await waitFor(function () {
      expect(screen.getByTestId("weight-figure")).toBeInTheDocument();
    });
    expect(screen.queryByText(/to go\b/)).toBeNull();
    expect(screen.queryByText(/Goal:/)).toBeNull();
    expect(screen.queryByText(/at this rate/i)).toBeNull();
  });
});

describe("TrendWeight — a goal already met", () => {
  /** Twelve weigh-ins whose trend ends at `trend`, `step` kg each on. */
  const ending = (trend: number, step: number) =>
    descendingSeries().map(({ date }, i) => ({
      date,
      actual: trend + (i - 11) * step,
      trend: Math.round((trend + (i - 11) * step) * 10) / 10,
    }));
  const plan = (goalWeightKg: number, weeklyRateKg: number) => ({
    preferredWeightUnit: "kg",
    hideWeightNumber: false,
    weightKg: 60,
    heightCm: 165,
    age: 35,
    sex: "female",
    activityLevel: "moderate",
    goalWeightKg,
    weeklyRateKg,
    program: { goal: weeklyRateKg < 0 ? "cut" : "lean bulk" },
  });
  const line = () => screen.getByTestId("weight-line").textContent;

  beforeEach(() => {
    updateProfile.mockReset().mockResolvedValue({});
    mirrorProgramGoal.mockReset().mockResolvedValue(undefined);
  });

  it.each([
    ["losing", 51, -0.2, 54, -0.4],
    ["gaining", 82, 0.2, 80, 0.25],
  ])(
    "says so to someone %s who has gone past it, and never a figure to go",
    (_way, trend, step, goal, rate) => {
      profileRef.current = plan(goal, rate);
      render(<TrendWeight points={ending(trend, step)} />);
      expect(line()).toBe("Trend weight. Goal reached");
      expect(
        screen.queryByText(/to go\b|at this rate|for a goal date/i)
      ).toBeNull();
      expect(
        screen.getByRole("button", { name: "Switch to maintenance" })
      ).toBeInTheDocument();
    }
  );

  it("keeps the figure to go, and no switch, until the trend is there", () => {
    profileRef.current = plan(54, -0.4);
    render(<TrendWeight points={ending(54.6, -0.2)} />);
    expect(line()).toMatch(/0\.6 kg to go/);
    expect(
      screen.queryByRole("button", { name: "Switch to maintenance" })
    ).toBeNull();
  });

  it("says it without a figure where the number is hidden", () => {
    profileRef.current = { ...plan(54, -0.4), hideWeightNumber: true };
    const { container } = render(<TrendWeight points={ending(51, -0.2)} />);
    expect(line()).toBe("Goal reached");
    // Not "Trending away from goal", which a kilo past it would be.
    expect(screen.getByText("Trending down")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d+(\.\d)? kg/);
  });

  it("reads a weight that wandered 0.3 kg over weeks as steady", () => {
    profileRef.current = { hideWeightNumber: true, preferredWeightUnit: "kg" };
    const { unmount } = render(<TrendWeight points={ending(60.3, 0.3 / 11)} />);
    expect(screen.getByText("Holding steady")).toBeInTheDocument();
    unmount();
    render(<TrendWeight points={ending(61.3, 1.3 / 11)} />);
    expect(screen.getByText("Trending up")).toBeInTheDocument();
  });

  it("switches to maintenance at today's weight, the lift plan's copy too", async () => {
    profileRef.current = plan(62, -0.4);
    render(<TrendWeight points={ending(60, -0.2)} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Switch to maintenance" })
    );
    await waitFor(() => expect(mirrorProgramGoal).toHaveBeenCalled());
    const saved = updateProfile.mock.calls[0][0];
    expect(saved).toMatchObject({ goalWeightKg: 60, weeklyRateKg: 0 });
    expect(mirrorProgramGoal).toHaveBeenCalledWith("u1", saved.program.goal);
  });

  it("says when the switch did not save, and stays to try again", async () => {
    profileRef.current = plan(62, -0.4);
    updateProfile.mockRejectedValue(new Error("offline"));
    render(<TrendWeight points={ending(60, -0.2)} />);
    const button = screen.getByRole("button", {
      name: "Switch to maintenance",
    });
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    expect(updateProfile).toHaveBeenCalledTimes(1);
    expect(mirrorProgramGoal).not.toHaveBeenCalled();
  });
});

describe("The day a change is counted from", () => {
  const at = (date: string, actual: number) => ({
    date,
    actual,
    trend: actual,
  });
  beforeEach(() => {
    profileRef.current = { preferredWeightUnit: "kg", hideWeightNumber: false };
  });
  it("names its year when the change ends in a later one", () => {
    render(
      <TrendWeight
        points={[
          at("2025-08-22", 84),
          at("2025-12-01", 82),
          at("2026-12-28", 80),
        ]}
      />
    );
    expect(screen.getByText(/since 22 Aug 2025/)).toBeInTheDocument();
  });
  it("leaves the year out within one", () => {
    render(
      <TrendWeight
        points={[
          at("2026-08-22", 84),
          at("2026-10-01", 82),
          at("2026-12-28", 80),
        ]}
      />
    );
    expect(screen.getByText(/since 22 Aug$/)).toBeInTheDocument();
  });
  it("names it with two weigh-ins too", () => {
    render(
      <TrendWeight points={[at("2025-08-22", 84), at("2026-12-28", 80)]} />
    );
    expect(screen.getByText(/since 22 Aug 2025/)).toBeInTheDocument();
  });
});

describe("Choosing a weight by date", () => {
  const history = () =>
    descendingSeries().map(({ date, weight }) => ({
      date,
      actual: weight,
      trend: weight,
    }));
  it("pins the nearest real reading when a finger lifts inside a gap", () => {
    profileRef.current = { preferredWeightUnit: "kg", hideWeightNumber: false };
    const points = history().filter((_, i) => [0, 1, 2, 11].includes(i));
    render(<TrendWeight points={points} />);
    const slider = screen.getByRole("slider");
    const graph = slider.parentElement!;
    graph.getBoundingClientRect = () => ({ left: 0, width: 484 }) as DOMRect;
    // 44 calendar days at 10 px/day between 36 px and 8 px gutters.
    const pointer = { pointerId: 1, isPrimary: true, clientX: 466 };
    fireEvent.pointerDown(graph, pointer);
    fireEvent.pointerMove(graph, { ...pointer, clientX: 186 });
    fireEvent.pointerUp(graph, { ...pointer, clientX: 186 });
    expect(slider).toHaveValue("2");
    expect(screen.getByText(/4 weigh-ins over 45 days/)).toBeInTheDocument();
  });
  it("keeps the reading while the window grows and Latest restores the end", () => {
    profileRef.current = { preferredWeightUnit: "kg", hideWeightNumber: false };
    const points = history();
    const view = render(<TrendWeight points={points} timeRange="1M" />);
    const slider = screen.getByRole("slider", {
      name: "Weight reading by date",
    });
    fireEvent.change(slider, { target: { value: "2" } });
    const chosen = slider.getAttribute("aria-valuetext");
    view.rerender(<TrendWeight points={points} timeRange="3M" />);
    expect(slider).toHaveAttribute("aria-valuetext", chosen);
    expect(slider).toHaveValue("6");
    fireEvent.click(screen.getByRole("button", { name: "Latest" }));
    expect(slider).toHaveValue("11");
  });
  it("hides both measurements on a pinned reading", () => {
    profileRef.current = { preferredWeightUnit: "kg", hideWeightNumber: true };
    const view = render(<TrendWeight points={history()} />);
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "4" } });
    expect(slider.getAttribute("aria-valuetext")).not.toMatch(/kg/);
    expect(view.container.textContent).not.toMatch(/kg/);
    expect(screen.getByRole("button", { name: "Latest" })).toBeInTheDocument();
  });
});
