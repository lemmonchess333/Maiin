"use strict";

/**
 * The account a request was made for.
 *
 * A callable runs for whoever's token it arrives with, and the app attaches
 * the token of whoever is signed in when it sends. A save that waited first
 * (setup reading the account, a plan building, a retry after a timeout) can
 * be sent once another person has signed in on the same phone, and would
 * then write the first person's answers, and their agreement to store
 * health details, to the second person's account.
 *
 * So a request carrying someone's own answers names the account it was made
 * for, as `expectedUid` (`callForAccount`, src/lib/accountCall.ts), and one
 * that names another account than the caller's does nothing. The name grants
 * nothing: what may be done is still decided by the token alone.
 *
 * Checked before anything is read, counted or written, so a request refused
 * here spends none of the second person's rate limit. Returns the request
 * without the name, which the checks on what was sent do not know.
 *
 * A build from before this check sends no name, and is still served. Once
 * every tester has a build that sends one, a request with none is refused
 * too, as `applyProgramCommand` already does.
 */
function requestForAccount(data, uid, HttpsError) {
  if (!data || typeof data !== "object" || !Object.hasOwn(data, "expectedUid"))
    return data;
  const { expectedUid, ...request } = data;
  if (expectedUid !== uid)
    throw new HttpsError(
      "cancelled",
      "This was started from another account.",
      { reason: "account-changed" }
    );
  return request;
}

module.exports = { requestForAccount };
