/**
 * Server-side profanity filter for UGC writes.
 *
 * The definitive moderation gate — the client also runs the
 * filter for UX feedback, but a fetch from curl bypasses it
 * entirely so the server has to be the trust boundary.
 *
 * Mirrors src/lib/profanityFilter.ts exactly: same library, same
 * predicate semantics. Pulled out as a pure module so the Cloud
 * Function trigger can import it without booting firebase-admin
 * in unit tests.
 *
 * Used by the onActivityCreated trigger in index.js: any activity
 * whose shown text (lib/activityModeration.js lists it) contains a
 * blocked word gets auto-flagged and forced to private visibility. The
 * activity isn't deleted — the author still sees their own
 * record. The flag flows into the moderation queue for human
 * review.
 *
 * Why leo-profanity: bad-words@4 has a broken CJS export
 * (requires non-existent ./badwords.js); leo-profanity ships
 * clean CJS, ~250 words, no aggressive false-positives on
 * legitimate fitness vocabulary.
 */

const englishWords = require("leo-profanity/dictionary/default.json");
const { containsHateTerm } = require("./lib/hateTerms");

// Loading the English JSON directly skips ~88 KB of unused French/Russian
// dictionaries during Cloud Functions cold start while preserving exact
// leo-profanity English check/clean semantics.
const ENGLISH_WORD_SET = new Set(englishWords);

function sanitize(str) {
  return str.toLowerCase().replace(/\.|,/g, " ");
}

function hasEnglishProfanity(str) {
  if (!str) return false;
  const words = sanitize(str).match(/[^ ]+/g) || [];
  for (const word of words) {
    if (ENGLISH_WORD_SET.has(word)) return true;
  }
  return false;
}

/**
 * Predicate: does `text` contain any blocked word?
 * Whitespace-only / empty / non-string inputs short-circuit to
 * false — the caller validates non-emptiness elsewhere if needed.
 */
function containsProfanity(text) {
  if (typeof text !== "string" || !text.trim()) return false;
  return hasEnglishProfanity(text) || containsHateTerm(text);
}

/**
 * Scans every value of `record` whose key is in `textFields` and
 * returns the first field-name whose value contains profanity,
 * or null if none do. Used by the activity trigger to flag the
 * specific offending field for the moderation queue.
 */
function findProfaneField(record, textFields) {
  if (!record || typeof record !== "object") return null;
  if (!Array.isArray(textFields)) return null;
  for (const field of textFields) {
    if (containsProfanity(record[field])) return field;
  }
  return null;
}

/**
 * Returns a cleaned copy of `text` with blocked words replaced
 * by asterisks. Not used in the auto-flag path (we preserve the
 * original for the moderation reviewer) but exposed for future
 * "clean and accept" flows.
 */
function cleanProfanity(text) {
  if (typeof text !== "string" || !text) return "";
  const sanitizedArr = sanitize(text).split(/(\s)/);
  const resultArr = text.split(/(\s|,|\.)/);
  for (let i = 0; i < sanitizedArr.length; i++) {
    const item = sanitizedArr[i];
    if (ENGLISH_WORD_SET.has(item)) {
      resultArr[i] = "*".repeat(item.length);
    }
  }
  return resultArr.join("");
}

module.exports = {
  containsProfanity,
  findProfaneField,
  cleanProfanity,
};
