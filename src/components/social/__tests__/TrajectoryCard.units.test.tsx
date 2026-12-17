import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

/** The reader's distance unit, read from their profile (useDistanceUnit). */
const reader = vi.hoisted(() => ({
  profile: { preferredDistanceUnit: "km" as string },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ profile: reader.profile }) }));

import TrajectoryCard from "../TrajectoryCard";
import { DistanceUnitContext } from "@/hooks/useDistanceUnit";
import { LiftUnitContext } from "@/hooks/useLiftUnit";
import type { DistanceUnit } from "@/lib/distanceUnits";
import type { LiftUnit } from "@/lib/liftLoad";
import type { PersonalTrajectory } from "@/lib/personalTrajectory";
import { groupText } from "@/test/localeGrouping";

afterEach(() => {
  cleanup();
  reader.profile.preferredDistanceUnit = "km";
});

/* Lift18: the week's lifting figure is the reader's own, so it reads in
   their unit. Stored as kg. */
const week = (sessions: number, kg: number) => ({ sessions, km: 0, kg });
const data: PersonalTrajectory = {
  thisWeek: week(3, 4500),
  lastWeek: week(4, 4000),
  lastWeekToDate: week(2, 3000),
  delta: 1,
};

const renderIn = (unit: LiftUnit, trajectory: PersonalTrajectory = data) =>
  render(
    <DistanceUnitContext
      value={reader.profile.preferredDistanceUnit as DistanceUnit}
    >
      <LiftUnitContext value={unit}>
        <TrajectoryCard data={trajectory} loading={false} />
      </LiftUnitContext>
    </DistanceUnitContext>
  );

/* Polish2 call 5: the slot reads in sessions, as the friends board does,
   never in points. */
describe("TrajectoryCard's week", () => {
  it("counts sessions against last week at the same point", () => {
    renderIn("kg");
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("sessions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /\+1/ })).toBeInTheDocument();
    expect(screen.getByText("4 sessions")).toBeInTheDocument();
    expect(screen.queryByText(/pts/)).toBeNull();
  });

  it("wraps the count's row, so at large text the change goes under it", () => {
    renderIn("kg");
    // The count and unit stay grouped together while the row wraps so at
    // 200% text the +1 chip drops cleanly under the pair.
    const unitGroup = screen.getByText("sessions").parentElement;
    expect(unitGroup?.className).toContain("inline-flex");
    expect(unitGroup?.parentElement?.className).toContain("flex-wrap");
  });

  it("one session is one session, and a level week says so", () => {
    renderIn("kg", {
      thisWeek: week(1, 0),
      lastWeek: week(1, 0),
      lastWeekToDate: week(1, 0),
      delta: 0,
    });
    expect(screen.getByText("session")).toBeInTheDocument();
    expect(screen.getByText("1 session")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Same/ })).toBeInTheDocument();
  });

  it("an empty week asks for the first session, with no delta in red", () => {
    renderIn("kg", {
      thisWeek: week(0, 0),
      lastWeek: week(2, 0),
      lastWeekToDate: week(1, 0),
      delta: -1,
    });
    expect(
      screen.getByText("Start your week. Beat last week")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("TrajectoryCard's lifting figure", () => {
  it("reads in kg by default", () => {
    renderIn("kg");
    expect(screen.getByText(groupText(4500))).toBeInTheDocument();
    expect(screen.getByText("kg")).toBeInTheDocument();
  });

  it("reads in lb for an lb lifter", () => {
    renderIn("lbs");
    // 4,500 kg is 9,921 lb.
    expect(screen.getByText(groupText(9921))).toBeInTheDocument();
    expect(screen.getByText("lb")).toBeInTheDocument();
    expect(screen.queryByText("kg")).not.toBeInTheDocument();
  });
});

/* The run column printed the stored kilometres with a literal "km" to a
   miles reader, beside a lift column that converted. */
describe("TrajectoryCard's running distance", () => {
  const ran = (km: number): PersonalTrajectory => ({
    ...data,
    thisWeek: { sessions: 3, km, kg: 4500 },
  });

  it("reads in kilometres for a kilometre reader", () => {
    renderIn("kg", ran(16.09));
    expect(screen.getByText("16.1")).toBeInTheDocument();
    expect(screen.getByText("km")).toBeInTheDocument();
  });

  it("reads in miles for a miles reader", () => {
    reader.profile.preferredDistanceUnit = "mi";
    renderIn("kg", ran(16.09));
    expect(screen.getByText("10.0")).toBeInTheDocument();
    expect(screen.getByText("mi")).toBeInTheDocument();
    expect(screen.queryByText("km")).toBeNull();
  });
});
