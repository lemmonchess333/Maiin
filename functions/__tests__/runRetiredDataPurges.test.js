"use strict";

import { describe, it, expect, vi } from "vitest";
import {
  parseArgs,
  remainingCountOf,
  hasRemainingLegacy,
  runRetiredDataPurges,
} from "../scripts/runRetiredDataPurges";

describe("runRetiredDataPurges", () => {
  it("parses flags, defaults strictly to dry-run, and rejects invalid arguments", () => {
    expect(parseArgs(["--project", "adaptive-fitness-af8bb"])).toEqual({
      projectId: "adaptive-fitness-af8bb",
      apply: false,
      expectZero: false,
    });
    expect(
      parseArgs(["--project", "adaptive-fitness-af8bb", "--apply"])
    ).toEqual({
      projectId: "adaptive-fitness-af8bb",
      apply: true,
      expectZero: false,
    });
    expect(
      parseArgs(["--project", "adaptive-fitness-af8bb", "--expect-zero"])
    ).toEqual({
      projectId: "adaptive-fitness-af8bb",
      apply: false,
      expectZero: true,
    });
    expect(() => parseArgs([])).toThrow(/--project/);
    expect(() => parseArgs(["--project", "Bad_Id"])).toThrow(/--project/);
    expect(() =>
      parseArgs(["--project", "adaptive-fitness-af8bb", "--unknown"])
    ).toThrow(/Unknown argument/);
    expect(() =>
      parseArgs([
        "--project",
        "adaptive-fitness-af8bb",
        "--apply",
        "--expect-zero",
      ])
    ).toThrow(/dry-run/);
  });

  it("runs all five scripts in dry-run mode and strips every document path and uid", async () => {
    const runners = {
      purgeFriendsBoardDocs: vi.fn().mockResolvedValue({
        weeks: 2,
        answers: 1,
        weeksDeleted: 0,
        answersRemoved: 0,
        dryRun: true,
      }),
      purgePartnerBondDocs: vi.fn().mockResolvedValue({
        bonds: 3,
        deleted: 0,
        dryRun: true,
      }),
      purgeLegacyResetLimiterDocs: vi.fn().mockResolvedValue({
        scanned: 5,
        legacy: 4,
        deleted: 0,
        dryRun: true,
      }),
      purgeLegacyPushDeviceDocs: vi.fn().mockResolvedValue({
        scanned: 6,
        legacy: 1,
        canonicalV2: 4,
        anomalies: [
          {
            path: "users/secret-uid-123/devices/rawtoken",
            reason: "claim-mismatch",
          },
        ],
        foreign: 0,
        deleted: 0,
        dryRun: true,
      }),
      scrubLegacyFeedItems: vi.fn().mockResolvedValue({
        scanned: 10,
        foreign: 0,
        current: 8,
        candidates: 2,
        rewritten: 0,
        removed: 0,
        pages: 1,
        cursor: "feeds/secret-uid-456/items/doc-999",
        dryRun: true,
      }),
    };

    const report = await runRetiredDataPurges({
      firestore: {},
      fieldDelete: Symbol("delete"),
      runners,
    });

    for (const fn of Object.values(runners)) {
      expect(fn).toHaveBeenCalledTimes(1);
      expect(fn.mock.calls[0][0].apply).toBe(false);
    }

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("secret-uid-123");
    expect(serialized).not.toContain("secret-uid-456");
    expect(serialized).not.toContain("users/");
    expect(serialized).not.toContain("feeds/");
    expect(serialized).not.toContain("rawtoken");

    expect(report.dryRun).toBe(true);
    expect(report.pushDevices.anomalyCount).toBe(1);
    expect(report.pushDevices.anomalyReasons).toEqual({ "claim-mismatch": 1 });
    expect(remainingCountOf(report)).toBe(2 + 1 + 3 + 4 + 1 + 2);
    expect(hasRemainingLegacy(report)).toBe(true);
  });

  it("passes apply=true when requested and reports zero when all five are clear", async () => {
    const runners = {
      purgeFriendsBoardDocs: vi.fn().mockResolvedValue({
        weeks: 0,
        answers: 0,
        weeksDeleted: 0,
        answersRemoved: 0,
        dryRun: false,
      }),
      purgePartnerBondDocs: vi.fn().mockResolvedValue({
        bonds: 0,
        deleted: 0,
        dryRun: false,
      }),
      purgeLegacyResetLimiterDocs: vi.fn().mockResolvedValue({
        scanned: 0,
        legacy: 0,
        deleted: 0,
        dryRun: false,
      }),
      purgeLegacyPushDeviceDocs: vi.fn().mockResolvedValue({
        scanned: 2,
        legacy: 0,
        canonicalV2: 2,
        anomalies: [],
        foreign: 0,
        deleted: 0,
        dryRun: false,
      }),
      scrubLegacyFeedItems: vi.fn().mockResolvedValue({
        scanned: 4,
        foreign: 0,
        current: 4,
        candidates: 0,
        rewritten: 0,
        removed: 0,
        pages: 1,
        cursor: "feeds/u1/items/i1",
        dryRun: false,
      }),
    };

    const report = await runRetiredDataPurges({
      firestore: {},
      fieldDelete: Symbol("delete"),
      apply: true,
      runners,
    });

    for (const fn of Object.values(runners)) {
      expect(fn.mock.calls[0][0].apply).toBe(true);
    }
    expect(report.dryRun).toBe(false);
    expect(remainingCountOf(report)).toBe(0);
    expect(hasRemainingLegacy(report)).toBe(false);
  });
});
