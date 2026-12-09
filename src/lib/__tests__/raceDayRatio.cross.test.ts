/**
 * Race day has one answer (engine audit, 30 November 2026, C4): the app
 * ticks it at the share of the race the server records it run at (Q1 P4),
 * src/lib/scheduledRunCompletion.ts against functions/lib/raceDayCompletion.js.
 * The rules stay different in shape (a claim map against a date-scoped
 * ANY); the share is the same number.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { RACE_DISTANCE_RATIO } from "../scheduledRunCompletion";

const require = createRequire(import.meta.url);
const server = require("../../../functions/lib/raceDayCompletion.js");

describe("the share of a race that counts it run", () => {
  it("is the server's", () => {
    expect(RACE_DISTANCE_RATIO).toBe(server.RACE_STRICT_DISTANCE_RATIO);
  });
});
