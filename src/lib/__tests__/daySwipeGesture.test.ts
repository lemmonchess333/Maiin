import { describe, expect, it } from "vitest";
import {
  DAY_SWIPE_COMMIT_PX,
  daySwipeOffset,
  resolveDaySwipe,
  resolveSwipeAxis,
} from "../daySwipeGesture";

describe("daySwipeGesture", () => {
  it("locks horizontally only when horizontal travel clearly dominates vertical", () => {
    expect(resolveSwipeAxis(6, 2)).toBe("none");
    expect(resolveSwipeAxis(18, 8)).toBe("horizontal");
    expect(resolveSwipeAxis(-20, 10)).toBe("horizontal");
    expect(resolveSwipeAxis(14, 13)).toBe("vertical");
    expect(resolveSwipeAxis(4, 22)).toBe("vertical");
  });

  it("applies calm capped follow when allowed and tight edge rubber-banding when blocked", () => {
    expect(daySwipeOffset(0, true)).toBe(0);
    expect(daySwipeOffset(60, true)).toBe(27);
    expect(daySwipeOffset(240, true)).toBe(48);
    expect(daySwipeOffset(-240, true)).toBe(-48);

    const edge = daySwipeOffset(-120, false);
    expect(edge).toBeLessThan(0);
    expect(Math.abs(edge)).toBeLessThan(14);
  });

  it("commits previous day on swipe right and next day on swipe left, respecting bounds", () => {
    expect(
      resolveDaySwipe({
        dx: DAY_SWIPE_COMMIT_PX,
        velocityX: 0.1,
        canGoBack: true,
        canGoForward: false,
      })
    ).toBe(-1);

    expect(
      resolveDaySwipe({
        dx: -DAY_SWIPE_COMMIT_PX,
        velocityX: -0.1,
        canGoBack: true,
        canGoForward: true,
      })
    ).toBe(1);

    // Blocked at Today (cannot go forward)
    expect(
      resolveDaySwipe({
        dx: -100,
        velocityX: -0.8,
        canGoBack: true,
        canGoForward: false,
      })
    ).toBe(0);

    // Blocked at 90-day floor (cannot go back)
    expect(
      resolveDaySwipe({
        dx: 100,
        velocityX: 0.8,
        canGoBack: false,
        canGoForward: true,
      })
    ).toBe(0);
  });

  it("commits crisp flicks past minimum distance and ignores short jitter", () => {
    expect(
      resolveDaySwipe({
        dx: 34,
        velocityX: 0.6,
        canGoBack: true,
        canGoForward: true,
      })
    ).toBe(-1);

    // Too short even if fast
    expect(
      resolveDaySwipe({
        dx: 16,
        velocityX: 1.2,
        canGoBack: true,
        canGoForward: true,
      })
    ).toBe(0);

    // Opposite flick direction cancels
    expect(
      resolveDaySwipe({
        dx: 34,
        velocityX: -0.6,
        canGoBack: true,
        canGoForward: true,
      })
    ).toBe(0);
  });
});
