/**
 * The daily allowance of AI reads: a meal photo, a nutrition label or a
 * typed meal sent to Gemini. One count for all of them.
 *
 *   plan | reads a day
 *   -----|------------
 *   free | 0
 *   pro  | 15
 *
 * One allowance, not one per kind (owner, 24 December 2026). F1b counted photos
 * and typed meals apart, 100 of each a day and then 15 (Biz1 call 7), so
 * the most one account could cost was both together, and a person had two
 * numbers to keep in mind for what is one thing: having a meal read. Fifteen
 * covers every meal of a day with room to read some again.
 *
 * The free plan has no AI: Apple's 7-day trial is how someone tries it.
 *
 * Window: the UTC day. The key is the UTC date (`YYYY-MM-DD`), and the
 * counter resets when it changes, at 00:00 UTC for everyone. Not the
 * person's own midnight: the only zone the server has is `timezone` on
 * the user doc, which the client writes, so a quota keyed on it would
 * start a fresh day whenever the client changed zone (Pacific/Kiritimati
 * and Pacific/Pago_Pago never share a date). The cost is that the count
 * starts again at a local time that is not midnight for most people, so
 * the app names that time where it shows the count
 * (src/lib/scanQuotaDay.ts).
 *
 * Trial bypass: `computeEffectiveTier` returns "pro" while the
 * trial is active (Sub1a P1 maps Stripe `trialing` → `subscriptionTier: "pro"`),
 * so trialing users hit the Pro limit without an extra branch here.
 *
 * Storage: `scanUsage/{uid}` doc, shape
 *   {
 *     ai:         { day: "YYYY-MM-DD", count: number },  // UTC day
 *     ai_refunds: { day: "YYYY-MM-DD", count: number },  // see below
 *     updatedAt: serverTimestamp,
 *   }
 *
 * Mirror discipline (ADR-0008): `DAILY_LIMITS` below mirrors
 * src/lib/dailyAiLimits.ts `DAILY_AI_LIMITS`, and this is the copy that
 * ACTUALLY allows or denies a read — the client copy only decides whether
 * to render the scanner or an upgrade prompt, and `AI_LIMIT_REASON` is
 * mirrored beside it. Both are pinned by
 * src/lib/__tests__/aiScanQuota.parity.cross.test.ts. `quotaDayKey`
 * mirrors src/lib/scanQuotaDay.ts `scanQuotaDayKey`, which the client
 * reads the count by; the same cross-test pins the two to one day.
 *
 * That cross-test existed for months before this paragraph did, and the
 * mirror gate could not see it: the declaration lived only on the CLIENT
 * side, and the gate scans the functions tree. A mirror is a relation
 * between two files, so whichever end a reader arrives from has to be able
 * to find the other — hence the declaration on both.
 *
 * Pinned-by-test invariants live in `__tests__/aiScanQuota.test.js`.
 */

const admin = require("./adminSdk");
const { computeEffectiveTier } = require("./../helpers");
const { utcDateString } = require("./dateUtils");

/** AI reads a day, per plan. */
const DAILY_LIMITS = Object.freeze({ free: 0, pro: 15 });

/** The `reason` on the 429 a Pro account gets once its reads are used, so
 *  the app can tell it from the short rate limit, which is a 429 too, and
 *  add the local time the reads come back. */
const AI_LIMIT_REASON = "ai-daily-limit";

/** The day a read counts against: the UTC date at `now`. See the header. */
function quotaDayKey(now = new Date()) {
  return utcDateString(now);
}

/**
 * Atomic check-and-increment against the daily counter. Returns the
 * decision plus the remaining count + the applicable limit so the caller
 * can surface usage to the user.
 *
 * Fail-closed: any transaction error returns `{ allowed: false,
 * error: "quota-check-failed" }` so the caller can either retry or
 * surface a transient-error message. Granting a free Pro call on a
 * transient Firestore blip would defeat the cost guardrail.
 */
async function checkDailyAiQuota(db, { uid, now = new Date() } = {}) {
  const userRef = db.collection("users").doc(uid);
  const usageRef = db.collection("scanUsage").doc(uid);

  try {
    return await db.runTransaction(async (tx) => {
      const userSnap = await tx.get(userRef);
      const userData = userSnap.exists ? userSnap.data() : null;
      const tier = computeEffectiveTier(userData, now);
      const limit = DAILY_LIMITS[tier];

      // A free account: the limit is 0, a hard block.
      // No write (no counter to increment) so abuse can't even
      // crowd the doc.
      if (limit === 0) {
        return { allowed: false, remaining: 0, limit, tier };
      }

      const dayKey = quotaDayKey(now);
      const usageSnap = await tx.get(usageRef);
      const usageData = usageSnap.exists ? usageSnap.data() : {};
      const state = usageData.ai;
      // A new day, or no count yet, starts at 0.
      const count =
        state && state.day === dayKey && typeof state.count === "number"
          ? state.count
          : 0;

      if (count >= limit) {
        return { allowed: false, remaining: 0, limit, tier };
      }

      tx.set(
        usageRef,
        {
          ai: { day: dayKey, count: count + 1 },
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return {
        allowed: true,
        remaining: limit - count - 1,
        limit,
        tier,
        // The day this read was counted against, for a refund.
        dayKey,
      };
    });
  } catch (err) {
    console.error(`checkDailyAiQuota error for ${uid}:`, err.message);
    return {
      allowed: false,
      remaining: 0,
      limit: DAILY_LIMITS.free,
      tier: "free",
      error: "quota-check-failed",
    };
  }
}

/**
 * The answer when checkDailyAiQuota did not allow the read. Three cases
 * the person must be able to tell apart: the check itself failed, so try
 * again; a free account, where reading meals is Pro's; and a Pro account
 * that has used the day's reads, which is told what it used and is never
 * asked to upgrade, since it is already on the plan it would be sold. The
 * app adds the local time the reads come back: the server does not know
 * the person's zone.
 */
function refusedQuotaResponse(quota) {
  if (quota.error === "quota-check-failed") {
    return {
      status: 503,
      body: {
        error: "Couldn't check your AI reads. Try again in a moment.",
        transient: true,
      },
    };
  }
  const usedUp = quota.limit > 0;
  return {
    status: 429,
    body: {
      error: usedUp
        ? `You've used today's ${quota.limit} AI reads.`
        : "Reading meals with AI is part of Pro.",
      ...(usedUp ? { reason: AI_LIMIT_REASON } : {}),
      remaining: 0,
      limit: quota.limit,
    },
  };
}

/**
 * Give back a read the service failed, not the person: the model answered
 * 429 (busy) or 5xx, or with nothing that could be read. Before, that cost
 * one of the day's reads all the same. A 4xx the request caused keeps the
 * charge, so a bad request cannot be retried for free. Never throws: the refund is not the response.
 *
 * 401, 403 and 404 are ours too: the server's own credentials refused, or
 * a model or region that is not served. Nothing in a photo or a typed meal
 * causes them, and the first TestFlight scans each cost a scan for a 4xx
 * of that kind.
 */
const OUR_OWN_MODEL_REFUSALS = [401, 403, 404];

/**
 * Reads given back in a UTC day. A refund was given for every failure
 * after the charge, and one the person can bring about counts too: a typed list of a hundred and fifty foods runs the answer past its token
 * limit, so it comes back cut short and unreadable, at the most a read can
 * cost. Without a bound the daily cap became the rate limit: at the
 * 100 a day it was then, about 2,000 full-cost calls a day for one Pro or
 * trial account. Five a day is a Tropos heuristic: more than an honest bad day of the service, far
 * fewer than a loop. The count is kept in `ai_refunds`, with its own day,
 * beside the reads it gives back.
 */
const MAX_REFUNDS_PER_DAY = 5;

function isServiceFailure(modelStatus) {
  return (
    modelStatus === undefined ||
    modelStatus === 429 ||
    modelStatus >= 500 ||
    OUR_OWN_MODEL_REFUSALS.includes(modelStatus)
  );
}

async function refundDailyAiQuota(db, { uid, dayKey } = {}) {
  if (!uid || !dayKey) return false;
  const usageRef = db.collection("scanUsage").doc(uid);
  try {
    return await db.runTransaction(async (tx) => {
      const usage = await tx.get(usageRef);
      const data = usage.exists ? usage.data() || {} : {};
      const state = data.ai;
      if (
        !state ||
        state.day !== dayKey ||
        typeof state.count !== "number" ||
        state.count <= 0
      )
        return false;
      const given = data.ai_refunds;
      const refunds =
        given && given.day === dayKey && typeof given.count === "number"
          ? given.count
          : 0;
      if (refunds >= MAX_REFUNDS_PER_DAY) return false;
      tx.set(
        usageRef,
        {
          ai: { day: dayKey, count: state.count - 1 },
          ai_refunds: { day: dayKey, count: refunds + 1 },
        },
        { merge: true }
      );
      return true;
    });
  } catch (err) {
    console.error(`refundDailyAiQuota error for ${uid}:`, err.message);
    return false;
  }
}

/**
 * What the person is told when the read failed after it was counted. The
 * model's own status rides along as `modelStatus` when there is one, so the
 * app's step list can show it: a status code, nothing from the request or
 * the answer. Without it, a refused read shows only "server answered 500".
 * "This one didn't use an AI read" is said only when it was given back
 * (`refunded`), which the day's bound on refunds can refuse.
 */
function failedScanResponse(modelStatus, { refunded = true } = {}) {
  const status = typeof modelStatus === "number" ? { modelStatus } : {};
  if (modelStatus === 429) {
    return {
      status: 503,
      body: {
        error: "ai-busy",
        message: refunded
          ? "Food analysis is busy right now. Try again in a minute. This one didn't use an AI read."
          : "Food analysis is busy right now. Try again in a minute.",
        ...status,
      },
    };
  }
  const givenBack = isServiceFailure(modelStatus) && refunded;
  return {
    status: 500,
    body: givenBack
      ? {
          error: "ai-failed",
          message:
            "Couldn't analyse this. Try again. This one didn't use an AI read.",
          ...status,
        }
      : {
          error: "ai-failed",
          message: "Couldn't analyse this. Try again.",
          ...status,
        },
  };
}

module.exports = {
  MAX_REFUNDS_PER_DAY,
  isServiceFailure,
  refundDailyAiQuota,
  failedScanResponse,
  refusedQuotaResponse,
  AI_LIMIT_REASON,
  DAILY_LIMITS,
  quotaDayKey,
  checkDailyAiQuota,
};
