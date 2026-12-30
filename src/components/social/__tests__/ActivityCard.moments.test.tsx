import { beforeEach, describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ActivityCard from "../ActivityCard";
import type { FeedItem } from "../../../hooks/useSocialFeed";
import { LiftUnitContext } from "@/hooks/useLiftUnit";
import type { LiftUnit } from "@/lib/liftLoad";
import type { DistanceUnit } from "@/lib/distanceUnits";

const h = vi.hoisted(() => ({ distanceUnit: "km" as DistanceUnit }));

vi.mock("../../../lib/auth", () => ({
  useAuth: () => ({ user: { uid: "viewer" }, profile: null }),
}));
vi.mock("../../../lib/socialApi", () => ({
  giveHighFive: vi.fn(),
  getKudosList: vi.fn(async () => []),
  blockUser: vi.fn(),
}));
vi.mock("../../../hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: false, loading: false }),
}));
vi.mock("../../../hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ addBlocked: vi.fn(), blocked: new Set() }),
}));
vi.mock("../../../hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => h.distanceUnit,
}));

/**
 * Moments on a post (Soc15): drawn from the post's own kinds and numbers
 * in the reader's units, above the action row. A post from before them
 * keeps its PR and challenge lines, and a post with neither draws nothing
 * new.
 */

const BENCH_ROW = {
  name: "Bench Press",
  exerciseId: "bench-press",
  summary: "3 × 90 kg × 5",
  setCount: 3,
  targetReps: 5,
  targetWeightKg: 90,
};

const post = (
  type: "run" | "workout",
  activity: Record<string, unknown>,
  extra: Record<string, unknown> = {}
) =>
  ({
    id: "a1",
    activityId: "a1",
    authorId: "author",
    authorName: "Test Author",
    type,
    summary: "",
    createdAt: { toDate: () => new Date() },
    kudosCount: 0,
    activity: {
      authorId: "author",
      authorName: "Test Author",
      type,
      ...activity,
    },
    ...extra,
  }) as unknown as FeedItem;

const draw = (item: FeedItem, liftUnit: LiftUnit = "kg") => {
  const { container } = render(
    <LiftUnitContext value={liftUnit}>
      <MemoryRouter>
        <ActivityCard feedItem={item} />
      </MemoryRouter>
    </LiftUnitContext>
  );
  const read = (selector: string) =>
    (container.querySelector(selector)?.textContent ?? "").replace(
      /\u00A0/g,
      " "
    );
  return {
    /* What the lift's lead panel says: its figure, and all of it. */
    figure: read("[data-lead-figure]"),
    lead: read("[data-lift-lead]"),
    text: (container.textContent ?? "").replace(/\u00A0/g, " "),
    tiles: [...container.querySelectorAll("[data-moment-tone]")].map((el) =>
      el.getAttribute("data-moment-tone")
    ),
  };
};

describe("moments on the feed card", () => {
  beforeEach(() => {
    h.distanceUnit = "km";
  });

  it("leads a lift with its best, draws its other moments, and counts its bests", () => {
    const { figure, lead, text, tiles } = draw(
      post("workout", {
        activityTitle: "Push",
        totalVolume: 4200,
        exercises: [BENCH_ROW],
        prCount: 2,
        moments: [
          { kind: "streak", days: 30 },
          { kind: "pr", exercise: "Bench Press", weightKg: 90, reps: 5 },
          { kind: "planWeek", week: 4, weeks: 12 },
        ],
      })
    );
    // The best leads the card (owner, 28 November 2026), and is not said
    // again among the moments under it.
    expect(lead).toContain("New best");
    expect(figure).toBe("90 kg × 5");
    expect(lead).toContain("Bench Press");
    expect(text).toContain("30-day streak");
    expect(text).toContain("Week 4 of 12 done");
    expect(text.match(/New best/g)).toHaveLength(1);
    expect(tiles).toEqual(["milestone", "milestone"]);
    // The count says there was more than the one best it names.
    expect(text).toContain("2Bests");
  });

  it("draws a first session in its sport's colour: coral on a run, purple on a lift", () => {
    const tile = (type: "run" | "workout") => {
      const { container, unmount } = render(
        <MemoryRouter>
          <ActivityCard
            feedItem={post(type, { moments: [{ kind: "firstSession" }] })}
          />
        </MemoryRouter>
      );
      const cls =
        container.querySelector("[data-moment-tone]")?.className ?? "";
      unmount();
      return cls;
    };
    expect(tile("run")).toContain("text-running-strong");
    expect(tile("run")).not.toContain("text-primary");
    expect(tile("workout")).toContain("text-lifting-strong");
  });

  it("reads a lift's PR in the reader's load unit", () => {
    const { figure, lead } = draw(
      post("workout", {
        exercises: [BENCH_ROW],
        moments: [
          { kind: "pr", exercise: "Bench Press", weightKg: 90, reps: 5 },
        ],
      }),
      "lbs"
    );
    expect(figure).toBe("198.4 lb × 5");
    expect(lead).toContain("Bench Press");
  });

  it("draws a run's moments in the reader's distance unit", () => {
    h.distanceUnit = "mi";
    const { text, tiles } = draw(
      post("run", {
        runName: "Sunday long run",
        distance: 21300,
        duration: 6900,
        avgPace: 324,
        moments: [
          { kind: "firstDistance", meters: 21097 },
          { kind: "fastestEffort", meters: 5000, seconds: 1361 },
          { kind: "longestRun", meters: 21300 },
        ],
      })
    );
    expect(text).toContain("First half marathon");
    expect(text).toContain("Fastest 5K");
    expect(text).toContain("22:41");
    expect(text).toContain("Longest run yet");
    expect(text).toContain("13.2 mi");
    expect(tiles).toEqual(["best", "best", "best"]);
  });

  it("leads an older post with its PR line, and keeps its challenge line", () => {
    const { figure, lead, text, tiles } = draw(
      post(
        "workout",
        {
          exercises: [BENCH_ROW],
          prHit: true,
          prExercise: "Bench Press",
          prWeight: 100,
          challengeMilestone: "Week 3 complete",
        },
        { prHit: true, prExercise: "Bench Press", prWeight: 100 }
      )
    );
    // The PR line stored the weight alone, so the lead has no reps; it
    // is not drawn again under the rows.
    expect(lead).toContain("New best");
    expect(figure).toBe("100 kg");
    expect(lead).toContain("Bench Press");
    expect(text).not.toContain("New best: Bench Press");
    expect(text).toContain("Week 3 complete");
    expect(tiles).toEqual([]);
  });

  it("draws nothing new for a post with no moments, or none it can read", () => {
    for (const moments of [undefined, [], [{ kind: "localLegend" }], "PR"]) {
      const { figure, lead, text, tiles } = draw(
        post("workout", { exercises: [BENCH_ROW], moments })
      );
      expect(tiles).toEqual([]);
      expect(text).not.toContain("New best");
      expect(text).not.toContain("streak");
      // Ordinary sessions use the compact row, not a large hero.
      expect(figure).toBe("");
      expect(lead).toBe("");
      expect(text).toContain("3 × 90 kg × 5");
    }
  });
});
