"use strict";

/**
 * Every scheduled job leaves a record of its last run in `jobRuns/{name}`:
 * when it started, when it finished, and how.
 *
 * Before, a job left only log lines, and most of them caught their own
 * failure and returned, so Cloud Functions counted a failed run as a
 * success: the active-user sweep logged one line when its first query
 * failed and "succeeded", and a run killed at its 540 s limit left nothing
 * at all. Now the job's failure is rethrown (no scheduled job retries, so
 * nothing runs twice) and recorded, and a start with no finish after it is
 * a run that was killed.
 *
 * A record holds one run, and the next one writes over it, so what went
 * wrong is kept beside it until it goes wrong again: `lastFailedAt` and
 * `lastError`, `lastPartFailedAt` for a run that finished and counted
 * failures, and `lastCutOffAt`, the start of a run that was killed.
 *
 * Read in the Firebase console, and each morning by jobWatch.js, which
 * emails the owner about a job that failed or stopped. The collection has
 * no client rules, so only the Admin SDK reads or writes it. The record
 * never breaks the job: a failed read or write is logged and the job goes
 * on.
 */

const EMAIL = /[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+/g;

/** An error message fit to store: no addresses, and short. */
function storableMessage(err) {
  const message = (err && err.message) || String(err);
  return message.replace(EMAIL, "<email>").slice(0, 300);
}

/**
 * How much of a finished run failed. A sweep goes on past one person's
 * failure and counts it, as `failed`, or as `<email's name>:error`. An
 * address refused for good (`<email's name>:failed`) is left out: the sweep
 * counts it again every hour, and there is nothing to put right.
 */
function failuresIn(summary) {
  return Object.entries(summary || {})
    .filter(([key, n]) => /^failed$|:error$/.test(key) && Number.isInteger(n))
    .reduce((total, [, n]) => total + n, 0);
}

/**
 * Run `job`, recording it under `name`. Resolves to what `job` resolves to
 * (a small summary such as `{ users, failed }`, stored with the run), and
 * rejects with what it rejects with.
 */
async function recordJobRun(
  firestore,
  name,
  job,
  { now = () => new Date() } = {}
) {
  const ref = firestore.collection("jobRuns").doc(name);
  const write = async (fields) => {
    try {
      await ref.set(fields, { merge: true });
    } catch (err) {
      console.error(`jobRuns: could not record ${name}:`, storableMessage(err));
    }
  };

  // A job has one instance, so a run still marked running when the next one
  // starts was killed.
  let cutOff = {};
  try {
    const last = (await ref.get()).data() || {};
    if (last.running && last.lastStartedAt)
      cutOff = { lastCutOffAt: last.lastStartedAt };
  } catch (err) {
    console.error(`jobRuns: could not read ${name}:`, storableMessage(err));
  }

  const startedAt = now();
  await write({ name, lastStartedAt: startedAt, running: true, ...cutOff });
  try {
    const summary = await job();
    const finishedAt = now();
    const failures = failuresIn(summary);
    await write({
      lastFinishedAt: finishedAt,
      lastOutcome: "ok",
      lastDurationMs: finishedAt - startedAt,
      lastSummary: summary === undefined ? null : summary,
      ...(failures > 0
        ? { lastPartFailedAt: finishedAt, lastPartFailures: failures }
        : {}),
      running: false,
    });
    return summary;
  } catch (err) {
    const finishedAt = now();
    await write({
      lastFinishedAt: finishedAt,
      lastFailedAt: finishedAt,
      lastOutcome: "failed",
      lastDurationMs: finishedAt - startedAt,
      lastError: storableMessage(err),
      running: false,
    });
    throw err;
  }
}

module.exports = { recordJobRun, failuresIn, storableMessage };
