/**
 * The address a person signs in with, for the billing emails, and the cut
 * that keeps any address out of the logs around them.
 */
const admin = require("./adminSdk");

/** The address the person signs in with, or null when there is none. */
async function authEmail(uid) {
  try {
    const user = await admin.auth().getUser(uid);
    return typeof user.email === "string" && user.email ? user.email : null;
  } catch (err) {
    if (err && err.code === "auth/user-not-found") return null;
    throw err;
  }
}

/** Anything shaped like an address, out of a line bound for the logs. */
function redact(message) {
  return String(message || "unknown").replace(/\S+@\S+/g, "[address]");
}

module.exports = { authEmail, redact };
