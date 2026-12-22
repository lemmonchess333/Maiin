#!/usr/bin/env node
"use strict";

/**
 * Counts-only runner for the five Compat1 call 5 retired-feature purges:
 *   1. `friendsBoard` weeks + `users/{uid}.showWeekOnBoard`
 *   2. `partnerBonds`
 *   3. address-keyed `rateLimits/pwreset_*` records without `expiresAt`
 *   4. legacy `users/{uid}/devices/{rawToken}` push device docs
 *   5. historical v1 feed item copies (`feeds/{uid}/items/*`)
 *
 * Defaults strictly to dry-run (`apply: false`). Never prints a uid, email,
 * name, token, or document path (safe for public GitHub Actions logs):
 * push-device anomalies are reduced to reason counts and feed cursors are
 * omitted.
 *
 * Usage:
 *   node functions/scripts/runRetiredDataPurges.js --project adaptive-fitness-af8bb
 *   node functions/scripts/runRetiredDataPurges.js --project adaptive-fitness-af8bb --apply
 *   node functions/scripts/runRetiredDataPurges.js --project adaptive-fitness-af8bb --expect-zero
 *
 * Delete this runner, the five scripts and `.github/workflows/purge-retired-data.yml`
 * together once production reads 0 across all five (Compat1 call 5).
 */

const { purgeFriendsBoardDocs } = require("./purgeFriendsBoardDocs");
const { purgePartnerBondDocs } = require("./purgePartnerBondDocs");
const {
  purgeLegacyResetLimiterDocs,
} = require("./purgeLegacyResetLimiterDocs");
const { purgeLegacyPushDeviceDocs } = require("./purgeLegacyPushDeviceDocs");
const { scrubLegacyFeedItems } = require("./scrubLegacyFeedItems");

function parseArgs(args) {
  const options = {
    projectId: null,
    apply: false,
    expectZero: false,
  };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--apply") {
      options.apply = true;
    } else if (arg === "--expect-zero") {
      options.expectZero = true;
    } else if (arg === "--project") {
      options.projectId = args[++i] ?? null;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!options.projectId || !/^[a-z][a-z0-9-]+$/.test(options.projectId)) {
    throw new Error("An explicit --project PROJECT_ID is required.");
  }
  if (options.apply && options.expectZero) {
    throw new Error("--expect-zero is only valid in dry-run mode.");
  }
  return options;
}

function summarizePushAnomalies(anomalies) {
  const reasons = {};
  for (const item of Array.isArray(anomalies) ? anomalies : []) {
    const key =
      typeof item?.reason === "string" && item.reason ? item.reason : "unknown";
    reasons[key] = (reasons[key] ?? 0) + 1;
  }
  return {
    anomalyCount: Array.isArray(anomalies) ? anomalies.length : 0,
    anomalyReasons: reasons,
  };
}

function sanitizeReports({
  friendsBoard,
  partnerBonds,
  resetLimiter,
  pushDevices,
  feedItems,
  apply,
}) {
  return {
    dryRun: !apply,
    friendsBoard: {
      weeks: friendsBoard.weeks,
      answers: friendsBoard.answers,
      weeksDeleted: friendsBoard.weeksDeleted,
      answersRemoved: friendsBoard.answersRemoved,
    },
    partnerBonds: {
      bonds: partnerBonds.bonds,
      deleted: partnerBonds.deleted,
    },
    resetLimiter: {
      scanned: resetLimiter.scanned,
      legacy: resetLimiter.legacy,
      deleted: resetLimiter.deleted,
    },
    pushDevices: {
      scanned: pushDevices.scanned,
      legacy: pushDevices.legacy,
      canonicalV2: pushDevices.canonicalV2,
      foreign: pushDevices.foreign,
      deleted: pushDevices.deleted,
      ...summarizePushAnomalies(pushDevices.anomalies),
    },
    feedItems: {
      scanned: feedItems.scanned,
      foreign: feedItems.foreign,
      current: feedItems.current,
      candidates: feedItems.candidates,
      rewritten: feedItems.rewritten,
      removed: feedItems.removed,
      pages: feedItems.pages,
    },
  };
}

function remainingCountOf(report) {
  return (
    (report.friendsBoard.weeks ?? 0) +
    (report.friendsBoard.answers ?? 0) +
    (report.partnerBonds.bonds ?? 0) +
    (report.resetLimiter.legacy ?? 0) +
    (report.pushDevices.legacy ?? 0) +
    (report.feedItems.candidates ?? 0)
  );
}

function hasRemainingLegacy(report) {
  return remainingCountOf(report) > 0;
}

async function runRetiredDataPurges({
  firestore,
  fieldDelete,
  apply = false,
  runners = {
    purgeFriendsBoardDocs,
    purgePartnerBondDocs,
    purgeLegacyResetLimiterDocs,
    purgeLegacyPushDeviceDocs,
    scrubLegacyFeedItems,
  },
}) {
  const friendsBoard = await runners.purgeFriendsBoardDocs({
    firestore,
    fieldDelete,
    apply,
  });
  const partnerBonds = await runners.purgePartnerBondDocs({
    firestore,
    apply,
  });
  const resetLimiter = await runners.purgeLegacyResetLimiterDocs({
    firestore,
    apply,
  });
  const pushDevices = await runners.purgeLegacyPushDeviceDocs({
    firestore,
    apply,
  });
  const feedItems = await runners.scrubLegacyFeedItems({
    firestore,
    apply,
  });

  return sanitizeReports({
    friendsBoard,
    partnerBonds,
    resetLimiter,
    pushDevices,
    feedItems,
    apply,
  });
}

module.exports = {
  parseArgs,
  summarizePushAnomalies,
  sanitizeReports,
  remainingCountOf,
  hasRemainingLegacy,
  runRetiredDataPurges,
};

if (require.main === module) {
  Promise.resolve()
    .then(async () => {
      const options = parseArgs(process.argv.slice(2));
      const admin = require("../lib/adminSdk");
      admin.initializeApp({ projectId: options.projectId });
      const report = await runRetiredDataPurges({
        firestore: admin.firestore(),
        fieldDelete: admin.firestore.FieldValue.delete(),
        apply: options.apply,
      });
      console.log(
        JSON.stringify({ projectId: options.projectId, ...report }, null, 2)
      );
      const remaining = remainingCountOf(report);
      console.log(
        report.dryRun
          ? `DRY RUN: ${remaining} retired-feature item(s) found across all five checks (counts only; no account ids printed).`
          : `APPLIED: retired-feature purge pass completed (counts only; no account ids printed).`
      );
      if (options.expectZero && remaining > 0) {
        console.error(
          `::error::Expected 0 retired-feature items remaining, found ${remaining}.`
        );
        process.exitCode = 1;
      }
    })
    .catch((error) => {
      console.error("Retired-data purge run failed:", error.message);
      process.exitCode = 1;
    });
}
