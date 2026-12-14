import { describe, it, expect } from "vitest";
import {
  arcEndPoint,
  nextFlight,
  wheelOnScreen,
  type FlightInput,
  type FlightSeen,
} from "../foodFlight";

const TODAY = "2026-11-11";

function input(over: Partial<FlightInput> = {}): FlightInput {
  return {
    day: TODAY,
    isToday: true,
    ready: true,
    ids: ["a", "b"],
    calories: 900,
    reducedMotion: false,
    ...over,
  };
}

const seenToday = (ids = ["a", "b"], calories = 900): FlightSeen => ({
  day: TODAY,
  ids: new Set(ids),
  calories,
});

/**
 * When a logged food flies to the wheel (Food11 call 6). The limits are
 * the lock's, one test each.
 */
describe("nextFlight", () => {
  it("owes nothing while the day's meals are loading, and remembers nothing", () => {
    expect(nextFlight(null, input({ ready: false }))).toEqual({
      seen: null,
      flight: null,
    });
  });

  it("owes nothing for what is there when the day comes on screen", () => {
    const { seen, flight } = nextFlight(null, input());
    expect(flight).toBeNull();
    expect(seen).toEqual(seenToday());
  });

  it("flies the new meal on a log, from where the arc ended", () => {
    const { seen, flight } = nextFlight(
      seenToday(),
      input({ ids: ["a", "b", "c"], calories: 1440 })
    );
    expect(flight).toEqual({ mealId: "c", fromCalories: 900 });
    expect(seen).toEqual(seenToday(["a", "b", "c"], 1440));
  });

  it("flies once for a log of several foods", () => {
    const { flight } = nextFlight(
      seenToday(),
      input({ ids: ["a", "b", "c", "d", "e"], calories: 2100 })
    );
    expect(flight).toEqual({ mealId: "c", fromCalories: 900 });
  });

  it("does not fly on an edit: the same meals, other calories", () => {
    const { seen, flight } = nextFlight(seenToday(), input({ calories: 1010 }));
    expect(flight).toBeNull();
    expect(seen!.calories).toBe(1010);
  });

  it("does not fly on a delete", () => {
    const { seen, flight } = nextFlight(
      seenToday(),
      input({ ids: ["a"], calories: 400 })
    );
    expect(flight).toBeNull();
    // The meal is still remembered, so its undo is not a log.
    expect([...seen!.ids].sort()).toEqual(["a", "b"]);
  });

  it("does not fly when an undo brings a deleted meal back", () => {
    const afterDelete = nextFlight(
      seenToday(),
      input({ ids: ["a"], calories: 400 })
    ).seen;
    const { flight } = nextFlight(afterDelete, input());
    expect(flight).toBeNull();
  });

  it("does not fly on a day that is not today", () => {
    const yesterday = "2026-11-10";
    const seen: FlightSeen = { ...seenToday(), day: yesterday };
    const { flight, seen: next } = nextFlight(
      seen,
      input({
        day: yesterday,
        isToday: false,
        ids: ["a", "b", "c"],
        calories: 1440,
      })
    );
    expect(flight).toBeNull();
    // Seen all the same, so nothing is owed for it later.
    expect(next!.ids.has("c")).toBe(true);
  });

  it("does not fly when the day on screen changes to one with other meals", () => {
    const { flight, seen } = nextFlight(
      seenToday(),
      input({ day: "2026-11-10", isToday: false, ids: ["x", "y"] })
    );
    expect(flight).toBeNull();
    expect(seen!.day).toBe("2026-11-10");
  });

  it("does not fly under Reduce Motion, and still takes the meal as seen", () => {
    const { flight, seen } = nextFlight(
      seenToday(),
      input({ ids: ["a", "b", "c"], calories: 1440, reducedMotion: true })
    );
    expect(flight).toBeNull();
    expect(seen!.ids.has("c")).toBe(true);
  });

  it("hands back the same record when nothing moved", () => {
    const seen = seenToday();
    expect(nextFlight(seen, input()).seen).toBe(seen);
  });
});

describe("arcEndPoint", () => {
  // A 264px 270° Precision Chrono gauge at the top left of the screen:
  // centre is 132,132, radius is 132 * (75/80) = 123.75 (stroke 10 in 160 box),
  // sweeping clockwise from 7:30 (135° SVG) through 12:00 (270°) to 4:30 (405°).
  const wheel = { left: 0, top: 0, width: 264, height: 264 };
  const r = 132 * (75 / 80);
  const diag = r * Math.SQRT1_2;
  const at = (x: number, y: number) => ({
    x: expect.closeTo(x, 5),
    y: expect.closeTo(y, 5),
  });
  const startCap = at(132 - diag, 132 + diag); // 7:30 (0%)
  const nine = at(132 - r, 132); // 9:00 (1/6 = 16.67%)
  const twelve = at(132, 132 - r); // 12:00 (50%)
  const three = at(132 + r, 132); // 3:00 (5/6 = 83.33%)
  const targetCap = at(132 + diag, 132 + diag); // 4:30 (100%)

  describe("the logged view: the 270° arc grows from 7:30 clockwise to 4:30", () => {
    it("starts at 7:30 with nothing logged", () => {
      expect(arcEndPoint(wheel, 0, 2400, "eaten")).toEqual(startCap);
    });

    it("passes 9:00 at one sixth of the target", () => {
      expect(arcEndPoint(wheel, 400, 2400, "eaten")).toEqual(nine);
    });

    it("reaches 12:00 at half the target", () => {
      expect(arcEndPoint(wheel, 1200, 2400, "eaten")).toEqual(twelve);
    });

    it("passes 3:00 at five sixths of the target", () => {
      expect(arcEndPoint(wheel, 2000, 2400, "eaten")).toEqual(three);
    });

    it("stops at 4:30 at the target and past it", () => {
      for (const calories of [2400, 3200]) {
        expect(arcEndPoint(wheel, calories, 2400, "eaten")).toEqual(targetCap);
      }
    });
  });

  describe("the left view: the 270° arc also grows clockwise with what is logged", () => {
    it("starts at 7:30 with nothing logged", () => {
      expect(arcEndPoint(wheel, 0, 2400, "left")).toEqual(startCap);
    });

    it("reaches 12:00 with half logged", () => {
      expect(arcEndPoint(wheel, 1200, 2400, "left")).toEqual(twelve);
    });

    it("stops at 4:30 at the target and past it", () => {
      for (const calories of [2400, 3200]) {
        expect(arcEndPoint(wheel, calories, 2400, "left")).toEqual(targetCap);
      }
    });
  });

  it("follows the wheel wherever it is on screen, at any size", () => {
    // Halfway along the 270° sweep lands at 12:00 top dead center.
    const p = arcEndPoint(
      { left: 28, top: 92, width: 104, height: 104 },
      1100,
      2200,
      "eaten"
    );
    expect(p.x).toBeCloseTo(28 + 52, 5);
    expect(p.y).toBeCloseTo(92 + 52 - 52 * (75 / 80), 5);
  });
});

describe("wheelOnScreen", () => {
  const at = (top: number) => ({ left: 0, top, width: 264, height: 264 });

  it("is on screen when any of it shows", () => {
    expect(wheelOnScreen(at(92), 852)).toBe(true);
    expect(wheelOnScreen(at(-200), 852)).toBe(true);
    expect(wheelOnScreen(at(800), 852)).toBe(true);
  });

  it("is off screen once scrolled past, or below the fold", () => {
    expect(wheelOnScreen(at(-264), 852)).toBe(false);
    expect(wheelOnScreen(at(852), 852)).toBe(false);
  });

  it("is off screen when it has no size, as when it is not drawn", () => {
    expect(wheelOnScreen({ left: 0, top: 92, width: 0, height: 0 }, 852)).toBe(
      false
    );
  });
});
