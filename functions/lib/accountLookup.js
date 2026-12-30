"use strict";

const { isDocumentId } = require("./documentId");

const PROFILE_LINK = /\/user\/([^/?#\s]+)/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Whose account someone typed: `{ uid }` from a link to a profile, `{ email }`
 * from an email address as Auth stores it (lower case), or null when it is
 * neither. A link is read anywhere in what was pasted, since a share brings
 * words with it.
 */
function readWho(typed) {
  const text = typeof typed === "string" ? typed.trim() : "";
  if (text.length > 2048) return null;
  const link = PROFILE_LINK.exec(text);
  if (!link) return EMAIL.test(text) ? { email: text.toLowerCase() } : null;
  try {
    const uid = decodeURIComponent(link[1]);
    return isDocumentId(uid) ? { uid } : null;
  } catch {
    // Not a link anyone's app made.
    return null;
  }
}

module.exports = { readWho };
