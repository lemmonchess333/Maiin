import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { LaunchMilestone } from "@/lib/auth";
import { noCountedSessionYet } from "@/lib/noCountedSession";
import RoutePlaceholder from "../RoutePlaceholder";

const account = vi.hoisted(() => ({
  profile: null as { launchMilestones?: object } | null,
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

  it("draws the address's own placeholder with no profile to read", () => {
    account.profile = null;
    const { container } = render(<RoutePlaceholder pathname="/history" />);
    expect(dayOne(container)).toBeNull();
  });
});
