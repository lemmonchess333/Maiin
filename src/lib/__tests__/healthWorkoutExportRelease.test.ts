import { describe, expect, it } from "vitest";
import { HEALTH_WORKOUT_EXPORT_RELEASED } from "../healthWorkoutExportRelease";
import { CONNECTED_TRAINING_RELEASED } from "../connectedTrainingRelease";

describe("Health workout export release", () => {
  it("is on in a standard build, independent of the Watch companion", () => {
    expect(CONNECTED_TRAINING_RELEASED).toBe(false);
    expect(HEALTH_WORKOUT_EXPORT_RELEASED).toBe(true);
  });
});
