/**
 * The saved sharing default — the answer to "Share sessions
 * automatically?", per type.
 *
 * The finish screens read it: `finishShareStart` turns it into what happens
 * to a session the moment it is saved — ask once, post without a sheet, or
 * hold. It is asked for once (`answerShareQuestion`) and edited in
 * Settings → Privacy (`ShareDefaultsRow`). It is saved on the account
 * (`profile.shareDefaults`), so one answer applies on every device; the
 * functions here take that value as an argument and never read the profile
 * themselves. AuthProvider loads it and writes it (`updateShareDefaults`).
 *
 * Apart from the share composer (the one-off sheet and the offline queue),
 * which the finish screens need and these rules do not.
 */
import type { ShareType, ShareVisibility } from "@/lib/shareComposer";

/** An answer to "Share sessions automatically?". */
export type ShareDefault = ShareVisibility | "never";

/** What the finish screen acts on: an answer, or null to ask. */
export type AlwaysPref = ShareDefault | null;

/**
 * The account's answers — `shareDefaults` on `users/{uid}`, so one answer
 * applies on every device. A type that is absent was never answered; `null`
 * was cleared ("Ask" in Settings). Neither posts anything on its own: the
 * next finish asks. `firestore.rules` and `functions/profileSanitizer.js`
 * accept exactly these two keys and these values.
 */
export type ShareDefaults = Partial<Record<ShareType, ShareDefault | null>>;

const SHARE_TYPES: readonly ShareType[] = ["run", "workout"];

function isShareDefault(value: unknown): value is ShareDefault {
  return value === "followers" || value === "public" || value === "never";
}

/** A type's stored answer: undefined when it was never answered (or holds
 *  something that is not an answer), null when it was cleared. */
function storedAnswer(
  saved: ShareDefaults | null | undefined,
  type: ShareType
): ShareDefault | null | undefined {
  const value =
    saved !== null && typeof saved === "object" ? saved[type] : undefined;
  if (value === null) return null;
  return isShareDefault(value) ? value : undefined;
}

/** The account's answer for one type, as the finish screen acts on it. */
export function savedShareDefault(
  saved: ShareDefaults | null | undefined,
  type: ShareType
): AlwaysPref {
  return storedAnswer(saved, type) ?? null;
}

/**
 * The answers to save when the finish screen's one question ("Share
 * sessions automatically?") is answered: `value` for `asking`, and for
 * every other type that has no answer yet. `asking` is always among them:
 * the question only appears while that type has no answer.
 *
 * A type that already has one keeps it. The user chose it on purpose, in
 * Settings or with the share sheet's "Every run from now on", and answering
 * the question after a workout must not overwrite a "never" they picked
 * for runs.
 */
export function answerShareQuestion(
  saved: ShareDefaults | null | undefined,
  asking: ShareType,
  value: ShareDefault
): ShareDefaults {
  const answers: ShareDefaults = {};
  for (const type of SHARE_TYPES) {
    if (type === asking || savedShareDefault(saved, type) === null) {
      answers[type] = value;
    }
  }
  return answers;
}

/** What a finish screen does with a session the moment it is saved. */
export type FinishShareStart =
  /** No default yet: ask the one question. */
  | { kind: "ask" }
  /** Post it now, with no sheet. */
  | { kind: "post"; visibility: ShareVisibility }
  /** Post nothing; offer the one-off share button. */
  | { kind: "hold"; reason: "never" | "verify" };

export function finishShareStart(
  pref: AlwaysPref,
  needsEmailVerification: boolean
): FinishShareStart {
  if (pref === null) return { kind: "ask" };
  if (pref === "never") return { kind: "hold", reason: "never" };
  // An unverified email/password account cannot post publicly (the rules'
  // isEmailVerified). A post the rules will refuse must never be attempted
  // on the strength of a remembered choice: hold it, and let the one-off
  // sheet, where the verification notice lives, do the posting.
  if (needsEmailVerification) return { kind: "hold", reason: "verify" };
  return { kind: "post", visibility: pref };
}
