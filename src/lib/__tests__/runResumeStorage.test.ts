// @vitest-environment jsdom — needs DOM/storage APIs; the rest of this directory runs in the fast node environment (audit batch 2).
/**
 * Phase B3 standalone verification — runResumeStorage schema +
 * cutoff + version + corruption semantics. Pins the recoverability
 * contract before any wiring in useRunTimer / useGPS / Run.tsx
 * depends on it.
 *
 * No React, no hooks. Pure localStorage round-trip.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  readStoredRun,
  writeStoredRun,
  clearStoredRun,
  runResumeKey,
  runResumeChunkKey,
  storedRunSignature,
  saveWithoutStoredCopy,
  RUN_RESUME_KEY_PREFIX,
  RUN_RESUME_MAX_AGE_MS,
  RUN_FINISHED_MAX_AGE_MS,
  RUN_RESUME_SCHEMA_VERSION,
  type StoredRun,
} from "../runResumeStorage";
import { freeformPlanMetadata } from "../runPlanMetadata";
import type { RunConfig } from "@/components/run/RunSetupModal";

const UID = "user-A";
/** The uid-scoped key under test — derived, not hardcoded. */
const RUN_RESUME_KEY = runResumeKey(UID);

function makeSnapshot(overrides: Partial<StoredRun> = {}): StoredRun {
  const config: RunConfig = {
    activityType: "easy",
    autoPause: true,
    audioCues: true,
    audioCueFrequency: "every_km",
    paceAlerts: true,
    voiceRate: 0.9,
    displayStats: ["pace", "distance", "time", "calories"],
    target: { type: "none" },
    planMetadata: freeformPlanMetadata("freeform"),
  };
  return {
    v: RUN_RESUME_SCHEMA_VERSION,
    config,
    startedAt: 1_000_000,
    accumulatedSeconds: 120,
    isRunning: true,
    points: [],
    lastWriteAt: 2_000_000,
    phase: "active",
    ...overrides,
  };
}

/** `count` fixes a second apart, ending at the snapshot's last write. */
function trail(count: number): StoredRun["points"] {
  return Array.from({ length: count }, (_, i) => ({
    lat: 51.5 + i * 3e-5,
    lon: -0.12,
    timestamp: 1_000_000 + i * 1000,
    altitude: 10,
    accuracy: 5,
    speed: 3,
  })) as StoredRun["points"];
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe("writeStoredRun + readStoredRun — round-trip", () => {
  it.each(["3.10", "3.", "-", "1e", "100001", ""])(
    "round-trips optional editable distance text %j without changing v2",
    (raw) => {
      const snapshot = makeSnapshot({
        manualDistanceDraft: { version: 1, raw, unit: "mi" },
      });
      expect(writeStoredRun(UID, snapshot)).toBe(true);
      expect(readStoredRun(UID, snapshot.lastWriteAt)).toEqual(snapshot);
      expect(snapshot.v).toBe(2);
    }
  );

  it.each([
    null,
    { version: 2, raw: "3.1", unit: "mi" },
    { version: 1, raw: 3.1, unit: "mi" },
    { version: 1, raw: "3.1", unit: "miles" },
  ])(
    "ignores malformed optional distance data without dropping base or coaching: %j",
    (manualDistanceDraft) => {
      const snapshot = makeSnapshot({
        playerCheckpoint: {
          version: 1,
          signature: "retained",
          index: 0,
          segmentStarts: [{ elapsed: 0, distance: 0 }],
        },
      });
      expect(writeStoredRun(UID, snapshot)).toBe(true);
      const meta = JSON.parse(localStorage.getItem(RUN_RESUME_KEY)!);
      localStorage.setItem(
        RUN_RESUME_KEY,
        JSON.stringify({ ...meta, manualDistanceDraft })
      );
      expect(readStoredRun(UID, snapshot.lastWriteAt)).toEqual(snapshot);
      expect(localStorage.getItem(RUN_RESUME_KEY)).not.toBeNull();
    }
  );

  it("keeps drafts account/run scoped and clears them with the active snapshot", () => {
    const first = makeSnapshot({
      manualDistanceDraft: { version: 1, raw: "3.10", unit: "mi" },
    });
    expect(writeStoredRun(UID, first)).toBe(true);
    expect(readStoredRun("user-B", first.lastWriteAt)).toBeNull();
    const nextRun = makeSnapshot({ startedAt: first.startedAt + 1 });
    expect(writeStoredRun(UID, nextRun)).toBe(true);
    expect(
      readStoredRun(UID, nextRun.lastWriteAt)?.manualDistanceDraft
    ).toBeUndefined();
    expect(writeStoredRun(UID, first)).toBe(true);
    clearStoredRun(UID);
    expect(readStoredRun(UID, first.lastWriteAt)).toBeNull();
  });

  it("round-trips optional coaching anchors without changing the base schema", () => {
    const snapshot = makeSnapshot({
      playerCheckpoint: {
        version: 1,
        signature: "stored execution identity",
        index: 0,
        segmentStarts: [{ elapsed: 0, distance: 0 }],
      },
    });
    expect(writeStoredRun(UID, snapshot)).toBe(true);
    expect(readStoredRun(UID, snapshot.lastWriteAt)).toEqual(snapshot);
    expect(snapshot.v).toBe(2);
  });

  it.each([
    { version: 99 },
    { version: 1, signature: "broken", index: -1, segmentStarts: [] },
    {
      version: 1,
      signature: "broken",
      index: 0,
      segmentStarts: [{ elapsed: "0", distance: 0 }],
    },
  ])(
    "keeps legacy time, route and plan identity when optional coaching is malformed: %j",
    (playerCheckpoint) => {
      const snapshot = makeSnapshot({
        points: [
          {
            lat: 51.5,
            lon: -0.12,
            timestamp: 1_001_000,
            altitude: null,
            accuracy: 5,
            speed: 3,
            rawLat: 51.5,
            rawLon: -0.12,
          },
        ],
      });
      expect(writeStoredRun(UID, snapshot)).toBe(true);
      const meta = JSON.parse(localStorage.getItem(RUN_RESUME_KEY)!);
      localStorage.setItem(
        RUN_RESUME_KEY,
        JSON.stringify({ ...meta, playerCheckpoint })
      );
      expect(readStoredRun(UID, snapshot.lastWriteAt)).toEqual({
        ...snapshot,
        playerCheckpoint: null,
      });
      expect(localStorage.getItem(RUN_RESUME_KEY)).not.toBeNull();
    }
  );

  it("writes and reads back an identical snapshot", () => {
    // Bedrock: the JSON serialisation preserves every field the
    // resume flow reads on the way back in.
    const now = 2_000_000;
    const snap = makeSnapshot({ lastWriteAt: now });
    expect(writeStoredRun(UID, snap)).toBe(true);
    const restored = readStoredRun(UID, now);
    expect(restored).not.toBeNull();
    expect(restored).toEqual(snap);
  });

  it("recovers a finished review and its start-time ID after a relaunch", () => {
    const now = 100_000_000;
    const active = makeSnapshot({
      lastWriteAt: now,
      points: makePoints(300),
      identity: {
        uid: UID,
        sessionId: "run-start-id",
        runId: "run-start-id",
        scheduledRunId: "planned-1",
        startedAt: 1_000_000,
        startLocalDate: "1970-01-01",
        originTimeZone: "UTC",
      },
    });
    expect(writeStoredRun(UID, active)).toBe(true);
    const finished = makeSnapshot({
      ...active,
      recordingStartedAt: active.startedAt + 35_000,
      isRunning: false,
      phase: "finished",
      lastWriteAt: now + 1_000,
      finish: {
        finishedAt: now + 1_000,
        distance: 4_000,
        elapsed: 1_200,
        splits: [],
        mileSplits: [],
        elevationGain: 14,
        routeQuality: null,
        workPortion: null,
      },
    });
    expect(writeStoredRun(UID, finished)).toBe(true);
    const restored = readStoredRun(UID, now + 24 * 60 * 60 * 1000);
    expect(restored?.identity?.runId).toBe("run-start-id");
    expect(restored?.recordingStartedAt).toBe(active.startedAt + 35_000);
    expect(restored?.finish).toEqual(finished.finish);
    expect(restored?.points).toHaveLength(300);
    expect(
      readStoredRun(UID, now + RUN_FINISHED_MAX_AGE_MS + 1_001)
    ).toBeNull();
  });

  it("preserves the GPS points buffer through the round-trip", () => {
    // Defensive: points are arrays of objects with numeric
    // timestamps. JSON.stringify rounds nothing but pin the
    // exact shape so a future schema tweak surfaces here.
    const now = 2_000_000;
    const snap = makeSnapshot({
      lastWriteAt: now,
      points: [
        {
          lat: 51.5,
          lon: -0.12,
          timestamp: now - 60_000,
          altitude: 10,
          accuracy: 5,
          speed: null,
          rawLat: 51.5,
          rawLon: -0.12,
        },
        {
          lat: 51.501,
          lon: -0.121,
          timestamp: now - 30_000,
          altitude: 11,
          accuracy: 5,
          speed: null,
          rawLat: 51.501,
          rawLon: -0.121,
        },
      ],
    });
    writeStoredRun(UID, snap);
    const restored = readStoredRun(UID, now);
    expect(restored?.points).toHaveLength(2);
    expect(restored?.points[0].lat).toBe(51.5);
    expect(restored?.points[1].timestamp).toBe(now - 30_000);
  });

  it("preserves planMetadata through the round-trip (Phase B1 carry)", () => {
    // The resumed run must keep its plan adherence — the stored
    // config carries Phase B1's planMetadata block.
    const config: RunConfig = {
      activityType: "tempo",
      autoPause: true,
      audioCues: true,
      audioCueFrequency: "every_km",
      paceAlerts: true,
      voiceRate: 0.9,
      displayStats: ["pace", "distance", "time", "calories"],
      target: { type: "pace", value: 270 },
      planMetadata: {
        planMode: "race_prep",
        planSource: "today_plan",
        plannedRunDayIndex: 2,
        plannedTemplateId: "tempo_20",
        plannedTemplateType: "tempo",
        actualTemplateId: "tempo_20",
        matchedPlanExact: true,
        matchedPlanType: true,
        offPlan: false,
        planWeekIndex: 3,
        planTotalWeeks: 8,
        scheduledRunId: null,
      },
    };
    const now = 2_000_000;
    writeStoredRun(UID, makeSnapshot({ config, lastWriteAt: now }));
    const restored = readStoredRun(UID, now);
    expect(restored?.config.planMetadata.plannedTemplateId).toBe("tempo_20");
    expect(restored?.config.planMetadata.matchedPlanExact).toBe(true);
  });
});

describe("readStoredRun — discard conditions", () => {
  it("returns null when nothing is stored", () => {
    expect(readStoredRun(UID, Date.now())).toBeNull();
  });

  it("keeps a run left over six hours as one waiting for review", () => {
    // The phone died at 50 minutes and was charged overnight. The run used
    // to be deleted here, without a word.
    const now = 100_000_000;
    const lastWriteAt = now - 7 * 60 * 60 * 1000;
    writeStoredRun(UID, makeSnapshot({ lastWriteAt, points: trail(300) }));
    const kept = readStoredRun(UID, now);
    expect(kept).toMatchObject({
      phase: "finished",
      isRunning: false,
      cutOff: "moving",
      accumulatedSeconds: 120,
      lastWriteAt,
    });
    expect(kept?.points).toHaveLength(300);
    // It never had a finish, and says so.
    expect(kept?.finish).toBeUndefined();
    // Read again, it is still there: only Save and Discard take it away.
    expect(readStoredRun(UID, now)).toEqual(kept);
  });

  it("says a cut-off run was paused when it was", () => {
    const now = 100_000_000;
    const lastWriteAt = now - RUN_RESUME_MAX_AGE_MS - 1;
    writeStoredRun(
      UID,
      makeSnapshot({ lastWriteAt, phase: "paused", isRunning: false })
    );
    expect(readStoredRun(UID, now)?.cutOff).toBe("paused");
  });

  it("discards a cut-off run after the seven days a review is kept", () => {
    const now = 1_000_000_000_000;
    const lastWriteAt = now - RUN_FINISHED_MAX_AGE_MS;
    writeStoredRun(UID, makeSnapshot({ lastWriteAt }));
    expect(readStoredRun(UID, now)?.phase).toBe("finished");
    expect(readStoredRun(UID, now + 1)).toBeNull();
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
  });

  it("accepts entries inside the 6h cutoff", () => {
    const now = 100_000_000;
    const fiveHoursAgo = now - 5 * 60 * 60 * 1000;
    writeStoredRun(UID, makeSnapshot({ lastWriteAt: fiveHoursAgo }));
    expect(readStoredRun(UID, now)?.phase).toBe("active");
  });

  it("carries on with an entry at exactly the cutoff boundary", () => {
    // The check is `> MAX_AGE`, strict, so a tick at the boundary
    // is still under way. Pin so a refactor doesn't make this
    // inclusive-strict drift.
    const now = 100_000_000;
    const exactlyCutoff = now - RUN_RESUME_MAX_AGE_MS;
    writeStoredRun(UID, makeSnapshot({ lastWriteAt: exactlyCutoff }));
    expect(readStoredRun(UID, now)?.phase).toBe("active");
    expect(readStoredRun(UID, now)?.cutOff).toBeUndefined();
  });

  it("discards entries with a different schema version", () => {
    // Hand-craft a meta-shaped entry with the OLD v:1 (single-blob
    // layout) and confirm it silently discards — this is the RUN-06
    // format migration in action (no migration script needed).
    localStorage.setItem(
      RUN_RESUME_KEY,
      JSON.stringify({
        ...makeSnapshot(),
        v: 1,
        pointCount: 0,
        chunkCount: 0,
      })
    );
    expect(readStoredRun(UID, Date.now())).toBeNull();
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
  });

  it("discards corrupt JSON without throwing", () => {
    // Storage was poisoned by another tab / extension / bug. The
    // read path must not propagate the parse error to the live
    // run — it just clears and reports nothing to resume.
    localStorage.setItem(RUN_RESUME_KEY, "not-valid-json{");
    expect(readStoredRun(UID, Date.now())).toBeNull();
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
  });

  it("discards a missing-required-field entry without throwing", () => {
    // Defensive: a hand-edited or partially-written entry might
    // pass JSON.parse but fail the shape check. Don't crash.
    localStorage.setItem(
      RUN_RESUME_KEY,
      JSON.stringify({ v: 1, partial: true })
    );
    expect(readStoredRun(UID, Date.now())).toBeNull();
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
  });

  it("discards entries with an invalid phase value", () => {
    // Phase is restricted to 'active' | 'paused'. A stored
    // 'waiting' or 'finished' would be a write-side bug.
    localStorage.setItem(
      RUN_RESUME_KEY,
      JSON.stringify({
        ...makeSnapshot(),
        phase: "finished",
        pointCount: 0,
        chunkCount: 0,
      })
    );
    expect(readStoredRun(UID, Date.now())).toBeNull();
  });
});

// ─── RUN-06: bounded / incremental chunked persistence ───────────────

/** Build `n` distinct GPS points so chunk boundaries are testable, on the
 *  six decimals the store keeps, so what is read back is what was written. */
function makePoints(n: number): StoredRun["points"] {
  const at = (base: number, i: number) => (base * 1e6 + i * 10) / 1e6;
  return Array.from({ length: n }, (_, i) => ({
    lat: at(51.5, i),
    lon: at(-0.12, i),
    timestamp: 1_000_000 + i * 1000,
    altitude: 10,
    accuracy: 5,
    speed: null,
    rawLat: at(51.5, i),
    rawLon: at(-0.12, i),
  }));
}

describe("cleanup from an open run review", () => {
  const identity = (id: string) => ({
    sessionId: id,
    runId: id,
    uid: UID,
    scheduledRunId: null,
    startedAt: 1_000_000,
    startLocalDate: "1970-01-01",
    originTimeZone: "UTC",
  });
  const finish = {
    finishedAt: 2_000_000,
    distance: 2100,
    elapsed: 733,
    splits: [],
    mileSplits: [],
    elevationGain: 0,
    routeQuality: null,
    workPortion: null,
  };

  it.each(["active", "paused", "finished"] as const)(
    "an older review leaves another %s run and its trail intact",
    (phase) => {
      const newer = makeSnapshot({
        identity: identity("newer"),
        points: makePoints(301),
        phase,
        isRunning: phase === "active",
        ...(phase === "finished" ? { finish } : {}),
      });
      expect(writeStoredRun(UID, newer)).toBe(true);
      // Two tabs, one account. Even a matching finish time is not an ID.
      clearStoredRun(UID, {
        identity: identity("older"),
        finishedAt: finish.finishedAt,
      });
      clearStoredRun(UID, { identity: null, finishedAt: finish.finishedAt });
      expect(readStoredRun(UID, newer.lastWriteAt)).toEqual(newer);
      clearStoredRun(UID, { identity: newer.identity });
      expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
      expect(localStorage.getItem(runResumeChunkKey(UID, 1))).toBeNull();
    }
  );

  it("can retire a legacy paused draft only if it is unchanged since opening", () => {
    const paused = makeSnapshot({ phase: "paused", isRunning: false });
    expect(writeStoredRun(UID, paused)).toBe(true);
    const old = { legacySignature: storedRunSignature(UID) };
    const later = { ...paused, startedAt: paused.startedAt + 1 };
    expect(writeStoredRun(UID, later)).toBe(true);
    clearStoredRun(UID, old);
    expect(readStoredRun(UID, later.lastWriteAt)).toEqual(later);
    clearStoredRun(UID, { legacySignature: storedRunSignature(UID) });
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
  });

  it("cannot borrow space from a different or unidentified run on a full phone", () => {
    const tryAgain = vi.fn();
    for (const id of [identity("newer"), undefined]) {
      const run = makeSnapshot({ identity: id, points: makePoints(301) });
      expect(writeStoredRun(UID, run)).toBe(true);
      expect(saveWithoutStoredCopy(UID, "older", tryAgain)).toBe(false);
      expect(readStoredRun(UID, run.lastWriteAt)).toEqual(run);
    }
    expect(tryAgain).not.toHaveBeenCalled();
  });

  it.each(["resume", "make room"] as const)(
    "preserves the entire route when a chunk read fails during %s",
    (action) => {
      const run = makeSnapshot({
        identity: identity("ours"),
        points: makePoints(301),
      });
      expect(writeStoredRun(UID, run)).toBe(true);
      const original = Storage.prototype.getItem;
      const read = vi
        .spyOn(Storage.prototype, "getItem")
        .mockImplementation(function (this: Storage, key: string) {
          if (key === runResumeChunkKey(UID, 1))
            throw new DOMException("unavailable", "SecurityError");
          return original.call(this, key);
        });
      const save = vi.fn(() => {
        throw new Error("full");
      });
      try {
        if (action === "resume")
          expect(readStoredRun(UID, run.lastWriteAt)).toBeNull();
        else expect(saveWithoutStoredCopy(UID, "ours", save)).toBe(false);
      } finally {
        read.mockRestore();
      }
      expect(readStoredRun(UID, run.lastWriteAt)).toEqual(run);
      expect(save).not.toHaveBeenCalled();
    }
  );

  it("declines to replace a run whose identity could not be read", () => {
    const run = makeSnapshot({
      identity: identity("ours"),
      points: makePoints(301),
    });
    expect(writeStoredRun(UID, run)).toBe(true);
    const read = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementationOnce(() => {
        throw new DOMException("unavailable", "SecurityError");
      });
    try {
      expect(
        writeStoredRun(UID, makeSnapshot({ identity: identity("other") }))
      ).toBe(false);
    } finally {
      read.mockRestore();
    }
    expect(readStoredRun(UID, run.lastWriteAt)).toEqual(run);
  });

  it("still frees its own space and restores the whole run when the retry fails", () => {
    const run = makeSnapshot({
      identity: identity("ours"),
      points: makePoints(301),
    });
    expect(writeStoredRun(UID, run)).toBe(true);
    expect(
      saveWithoutStoredCopy(UID, "ours", () => {
        throw new DOMException("quota", "QuotaExceededError");
      })
    ).toBe(false);
    expect(readStoredRun(UID, run.lastWriteAt)).toEqual(run);
    const save = vi.fn();
    expect(saveWithoutStoredCopy(UID, "ours", save)).toBe(true);
    expect(save).toHaveBeenCalledOnce();
    expect(readStoredRun(UID, run.lastWriteAt)).toBeNull();
  });

  it("only clears an older unnumbered review with its own finish time", () => {
    const legacy = makeSnapshot({
      phase: "finished",
      isRunning: false,
      finish,
    });
    expect(writeStoredRun(UID, legacy)).toBe(true);
    clearStoredRun(UID, {
      identity: identity("other"),
      finishedAt: finish.finishedAt,
    });
    clearStoredRun(UID, {});
    clearStoredRun(UID, { finishedAt: finish.finishedAt - 1 });
    expect(readStoredRun(UID, legacy.lastWriteAt)).toEqual(legacy);
    clearStoredRun(UID, { finishedAt: finish.finishedAt });
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
  });
});

describe("RUN-06 chunked persistence", () => {
  it("round-trips a trail spanning multiple chunks", () => {
    const now = 2_000_000;
    // 600 points > 2× CHUNK_SIZE (250) → 3 chunks.
    const snap = makeSnapshot({ lastWriteAt: now, points: makePoints(600) });
    expect(writeStoredRun(UID, snap)).toBe(true);
    // Meta records the split.
    const meta = JSON.parse(localStorage.getItem(RUN_RESUME_KEY)!);
    expect(meta.pointCount).toBe(600);
    expect(meta.chunkCount).toBe(3);
    const restored = readStoredRun(UID, now);
    expect(restored?.points).toHaveLength(600);
    expect(restored?.points[0].timestamp).toBe(1_000_000);
    expect(restored?.points[599].timestamp).toBe(1_000_000 + 599 * 1000);
  });

  it("an incremental append does NOT rewrite sealed chunks", () => {
    const now = 2_000_000;
    // First write: 300 points (chunk 0 sealed [0..249], chunk 1 partial).
    writeStoredRun(
      UID,
      makeSnapshot({ lastWriteAt: now, points: makePoints(300) })
    );
    const setSpy = vi.spyOn(Storage.prototype, "setItem");
    // Second write: same run (same startedAt), 305 points.
    writeStoredRun(
      UID,
      makeSnapshot({ lastWriteAt: now, points: makePoints(305) })
    );
    const writtenKeys = setSpy.mock.calls.map((c) => c[0] as string);
    setSpy.mockRestore();
    // Chunk 0 (sealed) must NOT be rewritten; the current partial
    // chunk 1 and the meta ARE.
    expect(writtenKeys).not.toContain(runResumeChunkKey(UID, 0));
    expect(writtenKeys).toContain(runResumeChunkKey(UID, 1));
    expect(writtenKeys).toContain(RUN_RESUME_KEY);
    // …and the append is still correct on read-back.
    expect(readStoredRun(UID, now)?.points).toHaveLength(305);
  });

  it("a fresh run (new startedAt) wipes the previous run's chunks", () => {
    const now = 2_000_000;
    writeStoredRun(
      UID,
      makeSnapshot({ lastWriteAt: now, startedAt: 1, points: makePoints(600) })
    );
    // A different run reuses the key with fewer points.
    writeStoredRun(
      UID,
      makeSnapshot({ lastWriteAt: now, startedAt: 2, points: makePoints(10) })
    );
    // The old run's chunk 2 must be gone (new run only has chunk 0).
    expect(localStorage.getItem(runResumeChunkKey(UID, 2))).toBeNull();
    expect(localStorage.getItem(runResumeChunkKey(UID, 1))).toBeNull();
    const restored = readStoredRun(UID, now);
    expect(restored?.points).toHaveLength(10);
    expect(restored?.startedAt).toBe(2);
  });

  it("discards the whole run when a points chunk is missing", () => {
    const now = 2_000_000;
    writeStoredRun(
      UID,
      makeSnapshot({ lastWriteAt: now, points: makePoints(600) })
    );
    // Simulate a torn / evicted chunk.
    localStorage.removeItem(runResumeChunkKey(UID, 1));
    expect(readStoredRun(UID, now)).toBeNull();
    // …and the discard cleaned up meta + remaining chunks.
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
    expect(localStorage.getItem(runResumeChunkKey(UID, 0))).toBeNull();
    expect(localStorage.getItem(runResumeChunkKey(UID, 2))).toBeNull();
  });

  it("clearStoredRun removes every chunk, not just the meta", () => {
    const now = 2_000_000;
    writeStoredRun(
      UID,
      makeSnapshot({ lastWriteAt: now, points: makePoints(600) })
    );
    clearStoredRun(UID);
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
    for (let i = 0; i < 3; i++) {
      expect(localStorage.getItem(runResumeChunkKey(UID, i))).toBeNull();
    }
  });

  it("rewrites earlier sealed chunks on finish so reconciled pausedMs persists", () => {
    const now = 2_000_000;
    const basePoints = makePoints(300);
    expect(
      writeStoredRun(
        UID,
        makeSnapshot({
          phase: "active",
          lastWriteAt: now,
          points: basePoints,
        })
      )
    ).toBe(true);

    // Finish-time moving-time reconciliation can stamp pausedMs onto points
    // in chunk 0 (indices 0..249) while keeping the same startedAt & length.
    const reconciled = basePoints.map((p, idx) =>
      idx >= 100 ? { ...p, pausedMs: 45_000 } : p
    );
    expect(
      writeStoredRun(
        UID,
        makeSnapshot({
          phase: "finished",
          isRunning: false,
          lastWriteAt: now + 5_000,
          points: reconciled,
          finish: {
            finishedAt: now + 5_000,
            distance: 1_500,
            elapsed: 255,
            splits: [],
            mileSplits: [],
            elevationGain: 0,
            routeQuality: null,
            workPortion: null,
          },
        })
      )
    ).toBe(true);

    const read = readStoredRun(UID, now + 5_000);
    expect(read?.phase).toBe("finished");
    expect(read?.points[99]?.pausedMs).toBeUndefined();
    expect(read?.points[100]?.pausedMs).toBe(45_000);
    expect(read?.points[249]?.pausedMs).toBe(45_000);
    expect(read?.points[299]?.pausedMs).toBe(45_000);
  });
});

describe("clearStoredRun", () => {
  it("removes a stored entry", () => {
    writeStoredRun(UID, makeSnapshot());
    expect(localStorage.getItem(RUN_RESUME_KEY)).not.toBeNull();
    clearStoredRun(UID);
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
  });

  it("is a no-op when no entry exists", () => {
    expect(() => clearStoredRun(UID)).not.toThrow();
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
  });

  it("is idempotent on repeated calls", () => {
    writeStoredRun(UID, makeSnapshot());
    clearStoredRun(UID);
    clearStoredRun(UID);
    clearStoredRun(UID);
    expect(localStorage.getItem(RUN_RESUME_KEY)).toBeNull();
  });
});

describe("writeStoredRun — failure modes", () => {
  it.each(["meta", "next chunk"])(
    "preserves the committed prefix when %s fails after the partial chunk was extended",
    (refusedWrite) => {
      const now = 2_000_000;
      const before = makeSnapshot({
        lastWriteAt: now,
        points: makePoints(200),
      });
      expect(writeStoredRun(UID, before)).toBe(true);
      const real = Storage.prototype.setItem;
      const refusedKey =
        refusedWrite === "meta" ? runResumeKey(UID) : runResumeChunkKey(UID, 1);
      const spy = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(function (this: Storage, k: string, v: string) {
          if (k === refusedKey)
            throw new DOMException("quota", "QuotaExceededError");
          return real.call(this, k, v);
        });
      const next = makeSnapshot({
        lastWriteAt: now + 5_000,
        accumulatedSeconds: before.accumulatedSeconds + 5,
        points: makePoints(refusedWrite === "meta" ? 205 : 260),
      });
      try {
        expect(writeStoredRun(UID, next)).toBe(false);
        expect(readStoredRun(UID, now + 5_000)).toEqual(before);
      } finally {
        spy.mockRestore();
      }
      expect(writeStoredRun(UID, next)).toBe(true);
      expect(readStoredRun(UID, now + 5_000)).toEqual(next);
    }
  );

  it("rejects a shortened sealed chunk even when an extended tail keeps the total count equal", () => {
    const now = 2_000_000;
    writeStoredRun(
      UID,
      makeSnapshot({ lastWriteAt: now, points: makePoints(300) })
    );
    localStorage.setItem(
      runResumeChunkKey(UID, 0),
      JSON.stringify(makePoints(249))
    );
    localStorage.setItem(
      runResumeChunkKey(UID, 1),
      JSON.stringify(makePoints(51))
    );
    expect(readStoredRun(UID, now)).toBeNull();
  });

  it.each([
    ["null", null],
    ["non-array", "invalid chunk"],
    ["short", []],
    ["oversized", makePoints(251)],
  ])("rejects a %s final chunk", (_label, chunk) => {
    const now = 2_000_000;
    writeStoredRun(
      UID,
      makeSnapshot({ lastWriteAt: now, points: makePoints(200) })
    );
    localStorage.setItem(runResumeChunkKey(UID, 0), JSON.stringify(chunk));
    expect(readStoredRun(UID, now)).toBeNull();
  });

  it("returns false when localStorage.setItem throws (quota / private mode)", () => {
    // Force setItem to throw. The function must not propagate.
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("QuotaExceeded");
    };
    try {
      const result = writeStoredRun(UID, makeSnapshot());
      expect(result).toBe(false);
    } finally {
      Storage.prototype.setItem = original;
    }
  });

  it("a refused chunk write leaves the meta at the previous consistent state", () => {
    /* The commit-point invariant: chunks first, meta last, and the first
       refused chunk write returns before the meta. A write that swallowed
       the refusal and committed anyway would leave the meta claiming 305
       points over a chunk that still holds 50 — which the read path can
       only answer by discarding the whole run. */
    const now = 2_000_000;
    expect(
      writeStoredRun(
        UID,
        makeSnapshot({ lastWriteAt: now, points: makePoints(300) })
      )
    ).toBe(true);
    const real = Storage.prototype.setItem;
    const spy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(function (this: Storage, k: string, v: string) {
        if (k === runResumeChunkKey(UID, 1)) {
          throw new DOMException("quota", "QuotaExceededError");
        }
        return real.call(this, k, v);
      });
    try {
      expect(
        writeStoredRun(
          UID,
          makeSnapshot({ lastWriteAt: now, points: makePoints(305) })
        )
      ).toBe(false);
    } finally {
      spy.mockRestore();
    }
    // Nothing past the refused chunk was written: the meta still commits 300.
    expect(readStoredRun(UID, now)?.points).toHaveLength(300);
  });
});

describe("readStoredRun — getItem throw guard", () => {
  it("returns null when localStorage.getItem throws", () => {
    // Some quota-throttled browsers throw on getItem under
    // pressure. Pin the silent-null path.
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = () => {
      throw new Error("Storage error");
    };
    try {
      expect(readStoredRun(UID, Date.now())).toBeNull();
    } finally {
      Storage.prototype.getItem = original;
    }
  });
});

// ─── Cross-account leak defence (uid scoping) ──────

describe("uid scoping — cross-account leak defence", () => {
  it("writes under a uid-scoped key, not a global one", () => {
    // The whole point of the fix: a snapshot must land at
    // `<prefix>:<uid>`, never an un-scoped global key that account B
    // would also read on a shared device.
    writeStoredRun(UID, makeSnapshot());
    expect(localStorage.getItem(runResumeKey(UID))).not.toBeNull();
    expect(localStorage.getItem(RUN_RESUME_KEY_PREFIX)).toBeNull();
  });

  it("scopes keys per uid — distinct users get distinct keys", () => {
    expect(runResumeKey("user-A")).not.toBe(runResumeKey("user-B"));
    expect(runResumeKey("user-A")).toContain("user-A");
  });

  it("never returns user A's snapshot when reading as user B", () => {
    // The HIGH finding: user B must not be offered user A's GPS trail.
    const now = 2_000_000;
    writeStoredRun("user-A", makeSnapshot({ lastWriteAt: now }));
    expect(readStoredRun("user-B", now)).toBeNull();
    // ...and user A still reads their own snapshot back.
    expect(readStoredRun("user-A", now)).not.toBeNull();
  });

  it("clearStoredRun only clears the given uid's entry", () => {
    const now = 2_000_000;
    writeStoredRun("user-A", makeSnapshot({ lastWriteAt: now }));
    writeStoredRun("user-B", makeSnapshot({ lastWriteAt: now }));
    clearStoredRun("user-A");
    expect(readStoredRun("user-A", now)).toBeNull();
    // user-B's entry is untouched.
    expect(readStoredRun("user-B", now)).not.toBeNull();
  });

  it("writeStoredRun / clearStoredRun no-op without a uid", () => {
    // Defensive: a missing uid (signed-out edge) must never write to or
    // clear a global key.
    expect(writeStoredRun("", makeSnapshot())).toBe(false);
    expect(() => clearStoredRun("")).not.toThrow();
    expect(localStorage.getItem(RUN_RESUME_KEY_PREFIX)).toBeNull();
  });
});
