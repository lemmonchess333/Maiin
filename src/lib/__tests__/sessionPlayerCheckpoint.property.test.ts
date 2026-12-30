import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assertProperty } from "@/test/property";
import type { SessionSegment } from "../runSegments";
import {
  resumePlace,
  validateSessionPlayerCheckpoint,
} from "../sessionPlayerCheckpoint";

const step = fc
  .record({
    type: fc.constantFrom("easy", "hard", "recovery"),
    timed: fc.boolean(),
    size: fc.integer({ min: 0, max: 3000 }),
  })
  .map(
    ({ type, timed, size }) =>
      ({
        type,
        label: type,
        instruction: type,
        target: timed
          ? { kind: "duration", seconds: size }
          : { kind: "distance", meters: size },
      }) as SessionSegment
  );
const steps = fc.array(step, { minLength: 1, maxLength: 12 });
const anchor = fc.record({
  elapsed: fc.double({ min: 0, max: 9000, noNaN: true }),
  distance: fc.double({ min: 0, max: 30_000, noNaN: true }),
});
/** What can be stored: nothing, damage, or a place in some session. */
const saved = fc.oneof(
  fc.constantFrom(undefined, null, {}, "x"),
  fc.record({
    version: fc.constant(1),
    signature: fc.string(),
    index: fc.nat(12),
    segmentStarts: fc.array(anchor, { maxLength: 13 }),
  })
);

describe("resumePlace", () => {
  it("always gives a place the player takes, whatever was stored", () => {
    assertProperty(
      fc.property(
        saved,
        steps,
        anchor,
        fc.constantFrom("gps" as const, "manual" as const),
        (value, segments, { elapsed, distance }, mode) => {
          const metres = mode === "manual" ? 0 : distance;
          const { checkpoint } = resumePlace(
            value,
            segments,
            elapsed,
            metres,
            mode
          );
          expect(
            validateSessionPlayerCheckpoint(
              checkpoint,
              segments,
              elapsed,
              metres,
              mode
            )
          ).toEqual(checkpoint);
        }
      )
    );
  });
});
