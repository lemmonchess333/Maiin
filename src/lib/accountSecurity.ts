/**
 * Signed-in account-security operations (account table-stakes pass, 2026-07):
 * email verification, change password, change email. Consumed by
 * SecuritySection (Settings → Account) and the signup flow in auth.tsx.
 *
 * Change password / change email reauthenticate FIRST with the user's
 * current password (via the shared reauth helpers), which sidesteps the
 * `auth/requires-recent-login` dance entirely — the reauth is always fresh
 * by construction. Both are only offered to accounts with the "password"
 * provider; OAuth-only users add a password via the forgot-password flow
 * (the server callable mints a set-password link for any account).
 *
 * Email changes go through verifyBeforeUpdateEmail: Firebase emails a
 * confirmation link to the NEW address and only applies the change once
 * it's clicked — so a typo'd new email can't lock the account, and the
 * old address keeps working until the new one is proven. The profile-doc
 * `email` mirror is reconciled on next boot by auth.tsx (the change lands
 * out-of-band, after the user clicks the link).
 */
import {
  updatePassword,
  verifyBeforeUpdateEmail,
  sendEmailVerification as sendFirebaseVerification,
  type User,
} from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "./firebaseFunctions";
import { auth } from "./firebase";
import { reauthWithPassword } from "./reauth";
import { readString, remove, writeString } from "./localStore";
import { noteEmailChange } from "./emailChangeNote";

/* Whether the link sign-up sent reached the mail provider, as far as this
   phone knows. Home said "We sent a link" either way; a send that failed
   now says so, and the next successful send clears it. */
const sendFailedKey = (uid: string) => `tropos-verify-send-failed:${uid}`;
function noteVerificationSend(uid: string, failed: boolean): void {
  if (failed) writeString(sendFailedKey(uid), "1");
  else remove(sendFailedKey(uid));
}
export function verificationSendFailed(uid: string): boolean {
  return readString(sendFailedKey(uid)) === "1";
}

/**
 * Send (or resend) the branded verification email for the signed-in user.
 * Server callable — same Admin-mint + Resend path as password reset, so the
 * email comes from the branded sender, not noreply@<project>.firebaseapp.com.
 */
export async function sendVerificationEmail(): Promise<void> {
  const user = auth.currentUser;
  const fn = httpsCallable<Record<string, never>, { ok: boolean }>(
    getFirebaseFunctions(),
    "sendVerificationEmailCallable"
  );
  try {
    await fn({});
    if (user) noteVerificationSend(user.uid, false);
  } catch (error) {
    const code = String((error as { code?: string })?.code || "");
    // Mandatory signup must still work during a branded-mail outage. Firebase
    // Auth has its own delivery and abuse limits. Never bypass a rate-limit or
    // permission rejection, or send for a replacement account.
    if (
      !user ||
      auth.currentUser?.uid !== user.uid ||
      ![
        "functions/internal",
        "functions/unavailable",
        "functions/deadline-exceeded",
        "functions/not-found",
      ].includes(code)
    )
      throw error;
    await sendFirebaseVerification(user);
    noteVerificationSend(user.uid, false);
  }
}

// Share the initial request across React Strict Mode remounts and route visits.
// Failed delivery remains retryable through the explicit resend button.
const initialVerificationRequests = new Map<string, Promise<void>>();
export function sendInitialVerificationEmail(uid: string): Promise<void> {
  const existing = initialVerificationRequests.get(uid);
  if (existing) return existing;
  const request = Promise.resolve()
    .then(() => {
      if (auth.currentUser?.uid !== uid) throw new Error("Account changed");
      return sendVerificationEmail();
    })
    .catch((error: unknown) => {
      noteVerificationSend(uid, true);
      throw error;
    });
  initialVerificationRequests.set(uid, request);
  return request;
}

/**
 * User-facing line for a failed (re)send. The callable's own rate-limit
 * message is the one worth passing through — it tells the user to wait
 * rather than retry; everything else collapses to a calm generic. Shared
 * by every surface that offers the resend so the two never drift.
 */
export function resendVerificationErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : "";
  return msg.includes("Too many")
    ? msg
    : "Couldn’t send the email. Try again in a moment.";
}

/** Reauth with the current password, then set the new one. */
export async function changePassword(
  user: User,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  await reauthWithPassword(user, currentPassword);
  await updatePassword(user, newPassword);
}

/**
 * Reauth with the current password, then send the confirm-change link to the
 * new address. The auth email only changes once that link is clicked.
 */
export async function requestEmailChange(
  user: User,
  currentPassword: string,
  newEmail: string
): Promise<void> {
  await reauthWithPassword(user, currentPassword);
  await verifyBeforeUpdateEmail(user, newEmail.trim());
  // Confirming it signs this phone out; Login reads this to say so.
  noteEmailChange(newEmail.trim());
}
