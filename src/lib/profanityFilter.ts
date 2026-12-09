/**
 * Client-side profanity filter for UGC inputs.
 *
 * App Store Guideline 1.2 requires "objectionable content filter"
 * for user-generated content. This wrapper around `leo-profanity`
 * is the client-facing half of that filter — gives the user
 * inline feedback at the composer level ("your post contains
 * objectionable language. Reword it and try again."). The server-side mirror
 * in `functions/profanityFilter.js` is the definitive gate —
 * client validation is a UX nicety, the server is the trust
 * boundary.
 *
 * Why leo-profanity over bad-words: `bad-words@4` has a broken
 * CJS export (requires a non-existent `./badwords.js`).
 * leo-profanity ships clean CJS + ESM, is actively maintained,
 * and the English list (~250 words) covers App Review's bar
 * without aggressive false-positives on legitimate fitness
 * language like "ripped" or "smashed".
 *
 * The filter operates on full strings, not per-word — so a caption
 * like "ate a whole pizza, what a beast" doesn't fire on "beast",
 * but "f*** this hill" does.
 *
 * App code loads this through `wordFilter.ts` (`loadWordFilter`,
 * `useWordFilter`), never with a static import: the lists are about
 * 100 KB, and a static import puts them in every screen that reaches a
 * composer or a Circle name. `eagerGraph.test.ts` holds those screens to
 * it.
 */

import englishWords from "leo-profanity/dictionary/default.json";
import { containsHateTerm } from "./hateTerms";

// Importing the English dictionary JSON directly drops ~88 KB of unused
// French and Russian wordlists from the bundle while keeping the exact
// 253-word English list and check/clean semantics of leo-profanity.
const ENGLISH_WORD_SET: ReadonlySet<string> = new Set(englishWords);

function sanitize(str: string): string {
  return str.toLowerCase().replace(/\.|,/g, " ");
}

function hasEnglishProfanity(str: string): boolean {
  if (!str) return false;
  const words = sanitize(str).match(/[^ ]+/g) || [];
  for (const word of words) {
    if (ENGLISH_WORD_SET.has(word)) return true;
  }
  return false;
}

/**
 * Returns true when `text` contains any blocked word. Whitespace-
 * only / empty / non-string inputs short-circuit to false — the
 * caller should validate non-emptiness via a different gate, this
 * helper is only about *content* of provided text.
 */
export function containsProfanity(text: unknown): boolean {
  if (typeof text !== "string" || !text.trim()) return false;
  return hasEnglishProfanity(text) || containsHateTerm(text);
}

/* The refusal sentences live without the word lists, so a composer can say
   them before the lists have loaded. */
export {
  OBJECTIONABLE_COMMENT_MESSAGE,
  OBJECTIONABLE_NAME_MESSAGE,
  OBJECTIONABLE_POST_MESSAGE,
} from "./objectionableMessages";

/**
 * Returns a cleaned version of `text` with blocked words replaced
 * by asterisks. Used by the auto-clean fallback path on the
 * server when a write would otherwise be rejected — exposed here
 * for parity with the server module and so the composer's "clean
 * for me" affordance can preview the cleaned form.
 */
export function cleanProfanity(text: string): string {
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
