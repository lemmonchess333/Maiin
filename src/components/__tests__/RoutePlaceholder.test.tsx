import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { LaunchMilestone } from "@/lib/auth";
import { noCountedSessionYet } from "@/lib/noCountedSession";
import RoutePlaceholder from "../RoutePlaceholder";

const account = vi.hoisted(() => ({
  profile: null as {
    launchMilestones?: object;
    weekSchedule?: { day: number; type: string }[];
  } | null,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile: account.profile }),
}));

const session: LaunchMilestone = { atMs: 1, kind: "lift", daysSinceSetup: 0 };

describe("noCountedSessionYet", () => {
  it("is true only for an account the server stamped and has counted no session for", () => {
    expect(noCountedSessionYet({ launchMilestones: {} })).toBe(true);
    expect(
      noCountedSessionYet({ launchMilestones: { firstSession: session } })
    ).toBe(false);
  });

  it("is false where the profile cannot say: no stamp, or no profile", () => {
    expect(noCountedSessionYet({})).toBe(false);
    expect(noCountedSessionYet(null)).toBe(false);
    expect(noCountedSessionYet(undefined)).toBe(false);
  });
});

describe("RoutePlaceholder", () => {
  const dayOne = (container: HTMLElement) =>
    container.querySelector('[data-skeleton="progress-day-one"]');

  it("holds Progress in its first-week card's shape for an account with no counted session", () => {
    account.profile = { launchMilestones: {} };
    const { container } = render(<RoutePlaceholder pathname="/history" />);
    expect(dayOne(container)).not.toBeNull();
  });

  it("holds Progress in the overview's shape for an account with a session", () => {
    account.profile = { launchMilestones: { firstSession: session } };
    const { container } = render(<RoutePlaceholder pathname="/history" />);
    expect(dayOne(container)).toBeNull();
    expect(
      container.querySelector('[data-skeleton="performance-card"]')
    ).not.toBeNull();
  });

  it("holds Train's card at the height of a run's for someone who only runs", () => {
    const week = (types: string[]) => types.map((type, day) => ({ day, type }));
    const card = () =>
      render(<RoutePlaceholder pathname="/program" />).container.querySelector(
        '[data-skeleton-for="session"]'
      );
    account.profile = {
      weekSchedule: week(["run", "rest", "run", "rest", "run", "rest", "rest"]),
    };
    expect(card()).not.toHaveClass("photo-hero--brief");
    account.profile = {
      weekSchedule: week([
        "run",
        "rest",
        "lift",
        "rest",
        "run",
        "rest",
        "rest",
      ]),
    };
    expect(card()).toHaveClass("photo-hero--brief");
  });

  it("draws the address's own placeholder with no profile to read", () => {
    account.profile = null;
    const { container } = render(<RoutePlaceholder pathname="/history" />);
    expect(dayOne(container)).toBeNull();
  });

  it.each([
    "/settings/units-appearance",
    "/program/plan",
    "/history/exercise/Bench%20Press",
    "/history/sessions",
    "/history/routes",
    "/workout/abc",
    "/run/abc",
  ])("draws %s in its own shape, not the tab's under it", (pathname) => {
    account.profile = null;
    const { container } = render(<RoutePlaceholder pathname={pathname} />);
    expect(
      container.querySelector('[data-skeleton="pushed-page"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-skeleton="performance-card"]')
    ).toBeNull();
  });
});
