import { beforeEach, describe, expect, it } from "vitest";
import { builtInCircuits } from "../builtInCircuits";
import {
  clearCircuitDraft,
  loadCircuitDraft,
  saveCircuitDraft,
} from "../circuitDraft";

const sampleCircuit = builtInCircuits({ kit: "minimal", injuries: [] })[0];

describe("circuitDraft", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("saves, loads, and clears an in-progress circuit draft scoped by uid", () => {
    expect(loadCircuitDraft("u1")).toBeNull();

    const ok = saveCircuitDraft("u1", {
      circuit: sampleCircuit,
      phase: "paused",
      finished: false,
      elapsedSeconds: 185,
      startedAt: 1_700_000_000_000,
      completionId: "comp-1",
      checkpoint: null,
    });
    expect(ok).toBe(true);

    // Account isolation: u2 never inherits u1's circuit draft.
    expect(loadCircuitDraft("u2")).toBeNull();

    const loaded = loadCircuitDraft("u1");
    expect(loaded).toMatchObject({
      circuit: { id: sampleCircuit.id },
      phase: "paused",
      finished: false,
      elapsedSeconds: 185,
      completionId: "comp-1",
    });

    clearCircuitDraft("u1");
    expect(loadCircuitDraft("u1")).toBeNull();
  });

  it("drops stale drafts older than 12 hours", () => {
    saveCircuitDraft("u1", {
      circuit: sampleCircuit,
      phase: "paused",
      finished: false,
      elapsedSeconds: 90,
      startedAt: Date.now() - 13 * 60 * 60 * 1000,
      completionId: "comp-old",
      checkpoint: null,
    });
    const futureNow = Date.now() + 13 * 60 * 60 * 1000;
    expect(loadCircuitDraft("u1", futureNow)).toBeNull();
    // Stale entry is purged.
    expect(loadCircuitDraft("u1")).toBeNull();
  });
});
