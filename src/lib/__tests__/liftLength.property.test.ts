import { expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import { minutesToLastSet } from "../liftLength";

const session = fc.array(
  fc.array(
    fc.record({
      completed: fc.boolean(),
      doneAtS: fc.integer({ min: 0, max: 40_000 }),
    }),
    { maxLength: 6 }
  ),
  { maxLength: 6 }
);

it("never makes a workout longer, or ends it before a set that was done", () => {
  assertProperty(
    fc.property(
      session,
      fc.integer({ min: 1, max: 1_200 }),
      (logs, minutes) => {
        const length = minutesToLastSet(logs, minutes);
        if (length === null) return;
        expect(length).toBeGreaterThan(0);
        expect(length).toBeLessThanOrEqual(minutes - 30);
        const last = Math.max(
          ...logs.flat().map((set) => (set.completed ? set.doneAtS : 0))
        );
        expect(length * 60).toBeGreaterThanOrEqual(last - 0.001);
      }
    )
  );
});
