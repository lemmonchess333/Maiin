import { describe, it, expect } from "vitest";
import type { FeedItem } from "@/hooks/useSocialFeed";
import {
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
    // One brick is both by itself.
    expect(
      profileSportIdentity([
        item("b", "workout", MON, { totalVolume: 1240, distance: 5030 }),
      ])
    ).toBe("hybrid");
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
