/**
 * Agreement before Tropos stores health details (Priv1 call 1): the
 * server's half.
 *
 * `users/{uid}.healthDataConsent` = `{ at, version }`. Setup asks before
 * its first body question, and `completeOnboarding` refuses to finish
 * setup without the answer: it must arrive as `healthDataConsent:
 * { version }` beside the plan. During the rollout build 38 still asks v1.
 * Save exactly the version submitted with the server's time. A v1 answer
 * lets the old app finish its setup. The updated app must still ask for
 * v2 before storing illness details.
 *
 * An account set up before the question is asked once on its next open,
 * and agreeing there is a client write that firestore.rules hold to
 * `{ at: request.time, version }`.
 *
 * Mirrors src/lib/healthConsent.ts: both read a stored answer the same way
 * (a whole-number version at or above the current one; `at` is not read,
 * since a write made offline holds it as null on the device until the
 * server stamps it). Pinned by src/lib/__tests__/healthConsent.cross.test.ts.
 */

const HEALTH_DATA_CONSENT_VERSION = 2;

const HEALTH_CONSENT_REQUIRED = "health-consent-required";

const HEALTH_CONSENT_REQUIRED_MESSAGE =
  "Agree to Tropos storing your health details to finish setting up. " +
  "If you already agreed, or setup didn’t ask you, update Tropos and try again.";

/** Whether a stored `healthDataConsent` agrees to the current wording or a
 *  later one. */
function hasCurrentHealthConsent(value) {
  if (typeof value !== "object" || value === null) return false;
  const version = value.version;
  return (
    typeof version === "number" &&
    Number.isInteger(version) &&
    version >= HEALTH_DATA_CONSENT_VERSION
  );
}

/** Setup only accepts an explicit answer to one of the two known wordings. */
function setupConsentAccepted(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (value.version === 1 || value.version === HEALTH_DATA_CONSENT_VERSION)
  );
}

/** Throws the refusal unless setup sent the agreement. */
function assertSetupHealthConsent(value, HttpsError) {
  if (setupConsentAccepted(value)) return;
  throw new HttpsError("failed-precondition", HEALTH_CONSENT_REQUIRED_MESSAGE, {
    reason: HEALTH_CONSENT_REQUIRED,
  });
}

/** Never default a missing or older answer to the newest wording. */
function healthConsentRecord(serverTimestamp, consent) {
  if (!setupConsentAccepted(consent)) throw new Error(HEALTH_CONSENT_REQUIRED);
  return { at: serverTimestamp, version: consent.version };
}

// A return from a gap in the log predates the new agreement. Only the
// fields derived from a health pause (ComingBack in programTypes.ts)
// require the new wording, even after the person has said they are better.
const PAUSE_RETURN_FIELDS = [
  "pausedFrom",
  "climbsFrom",
  "longestOn",
  "asAfterDaysOff",
  "startsLow",
  "fromPain",
  "alternateWeeks",
  "expected",
];

/** Both plan callables write with the Admin SDK, bypassing the rules. */
function assertPlanHealthConsent(plan, consent, HttpsError) {
  if (hasCurrentHealthConsent(consent)) return;
  const { runPlan, runsOff } = plan;
  const returning = runPlan?.comingBack;
  if (
    runPlan?.pause != null ||
    (runsOff != null && (!Array.isArray(runsOff) || runsOff.length > 0)) ||
    (returning && PAUSE_RETURN_FIELDS.some((key) => Object.hasOwn(returning, key)))
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Open the latest Tropos and review the health agreement before saving this plan.",
      { reason: HEALTH_CONSENT_REQUIRED }
    );
  }
}

module.exports = {
  HEALTH_DATA_CONSENT_VERSION,
  HEALTH_CONSENT_REQUIRED,
  HEALTH_CONSENT_REQUIRED_MESSAGE,
  hasCurrentHealthConsent,
  setupConsentAccepted,
  assertSetupHealthConsent,
  assertPlanHealthConsent,
  healthConsentRecord,
};
