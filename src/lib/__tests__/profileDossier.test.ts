import { describe, it, expect } from "vitest";
import type { FeedItem } from "@/hooks/useSocialFeed";
import {
  profileHybridWeekSplit,
  profileSharedDotMatrix,
  profileSharedHighlights,
  profileSportIdentity,
} from "../profileDossier";

function item(
  id: string,
  type: "run" | "workout",
  createdAt: number,
  activity: NonNullable<FeedItem["activity"]>
): FeedItem {
  return {
    id,
    authorId: "u1",
    authorName: "Alex",
    type,
    createdAt,
    kudosCount: 0,
    commentCount: 0,
    activity,
  } as unknown as FeedItem;
}

describe("profileDossier", () => {
  // Wednesday, 9 Dec 2026 12:00 local
  const NOW = new Date(2026, 11, 9, 12, 0, 0);
  const MON = new Date(2026, 11, 7, 8, 0, 0).getTime();
  const TUE = new Date(2026, 11, 8, 18, 0, 0).getTime();
  const PREV_WK = new Date(2026, 11, 2, 9, 0, 0).getTime();

  const POSTS: FeedItem[] = [
    item("w1", "workout", MON, {
      totalVolume: 9840,
      prCount: 2,
      workoutName: "Push A",
    }),
    item("r1", "run", MON + 3600_000, { distance: 7000, avgPace: 295 }),
    item("r2", "run", TUE, { distance: 10000, avgPace: 302, prCount: 1 }),
    item("w0", "workout", PREV_WK, { totalVolume: 11200, workoutName: "Legs" }),
  ];

  it("identifies hybrid, single-sport, and empty profiles from shared posts", () => {
    expect(profileSportIdentity(POSTS)).toBe("hybrid");
    expect(profileSportIdentity([POSTS[0]])).toBe("lifting");
    expect(profileSportIdentity([POSTS[1]])).toBe("running");
    expect(profileSportIdentity([])).toBe("none");
  });

  it("computes this week's lift/run share split accurately", () => {
    const split = profileHybridWeekSplit(POSTS, NOW);
    expect(split.liftCount).toBe(1);
    expect(split.runCount).toBe(2);
    expect(split.liftPct).toBe(33);
    expect(split.runPct).toBe(67);
  });

  it("builds a 12-week hybrid dot matrix marking double days as both", () => {
    const matrix = profileSharedDotMatrix(POSTS, NOW, 12);
    expect(matrix.weeks).toHaveLength(12);
    expect(matrix.activeDays).toBe(3); // MON (both), TUE (run), PREV_WK (lift)
    expect(matrix.hasLift).toBe(true);
    expect(matrix.hasRun).toBe(true);

    const lastWeek = matrix.weeks[11];
    expect(lastWeek[0].kind).toBe("both"); // Monday had lift + run
    expect(lastWeek[1].kind).toBe("run"); // Tuesday had run
    expect(lastWeek[3].inFuture).toBe(true); // Thursday is in the future
  });

  it("picks standout shared run and PR-priority shared lift highlights", () => {
    const highlights = profileSharedHighlights(POSTS);
    expect(highlights.run).toEqual({
      postId: "r2",
      distanceM: 10000,
      avgPaceSecPerKm: 302,
      hasPr: true,
    });
    // w1 has PRs (2), so it leads over w0 (no PR)
    expect(highlights.lift).toEqual({
      postId: "w1",
      volumeKg: 9840,
      prCount: 2,
      title: "Push A",
    });
  });
});
