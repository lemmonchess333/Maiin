/**
 * "Weigh in" beside the metabolism bar (audit, 23 December 2026): someone
 * who logged every meal and never weighed in sat at 0% with no way on from
 * the bar. It opens the app's own weigh-in with what is on record.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import WarmupWeighIn from "../WarmupWeighIn";
import AdaptiveWarmupBar from "../AdaptiveWarmupBar";

const h = vi.hoisted(() => ({
  weighIns: [] as { dateKey: string; weightKg: number }[],
  points: [] as { date: string; actual: number; trend: number }[],
  trendAsked: [] as (boolean | undefined)[],
  sheet: vi.fn(),
}));

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  useAuth: () => ({
    user: { uid: "u1" },
    profile: { weightKg: 80, preferredWeightUnit: "kg" },
  }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useLocalDateKey", () => ({
  useLocalDateKey: () => "2026-12-23",
}));
vi.mock("@/hooks/useAdaptiveEvidence", () => ({
  useAdaptiveEvidence: () => ({
    intakeByDay: [],
    weighIns: h.weighIns,
    loaded: true,
  }),
}));
vi.mock("@/hooks/useBodyweightTrend", () => ({
  useBodyweightTrend: (enabled?: boolean) => {
    h.trendAsked.push(enabled);
    return { points: h.points, loading: false };
  },
}));
vi.mock("@/components/home/WeightLogSheet", () => ({
  default: (props: Record<string, unknown>) => {
    h.sheet(props);
    return <div role="dialog">Log weight</div>;
  },
}));

beforeEach(() => {
  h.weighIns = [];
  h.points = [];
  h.trendAsked = [];
  h.sheet.mockClear();
});

describe("WarmupWeighIn", () => {
  it("opens the weigh-in, and reads the history only then", async () => {
    h.points = [
      { date: "2026-11-02", actual: 81.2, trend: 81.2 },
      { date: "2026-11-20", actual: 80.6, trend: 81 },
    ];
    render(<WarmupWeighIn />);
    expect(h.trendAsked.every((asked) => asked === false)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Weigh in" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(h.sheet).toHaveBeenLastCalledWith(
      expect.objectContaining({
        uid: "u1",
        unit: "kg",
        initialKg: 80.6,
        lastLoggedDate: "2026-11-20",
        previousKg: 80.6,
        previousLoggedDate: "2026-11-20",
      })
    );
  });

  it("starts from the profile's weight when there is no weigh-in", async () => {
    render(<WarmupWeighIn />);
    fireEvent.click(screen.getByRole("button", { name: "Weigh in" }));
    await screen.findByRole("dialog");
    expect(h.sheet).toHaveBeenLastCalledWith(
      expect.objectContaining({ initialKg: 80, previousKg: undefined })
    );
  });

  it("leaves once today has a weigh-in", () => {
    h.weighIns = [{ dateKey: "2026-12-23", weightKg: 80 }];
    render(
      <AdaptiveWarmupBar
        fraction={0.1}
        stalled={false}
        need="weighIns"
        action={<WarmupWeighIn />}
      />
    );
    expect(screen.queryByRole("button", { name: "Weigh in" })).toBeNull();
    expect(
      screen.getByText("It needs more weigh-ins, a few a week.")
    ).toBeInTheDocument();
  });
});
