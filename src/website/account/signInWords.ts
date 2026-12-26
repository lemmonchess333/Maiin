/**
 * What to say when a sign-in did not work, from the code Firebase gives.
 * The app's own (`authErrors.ts`) reports what it cannot name to the app's
 * error log, which this site does not have.
 */
const WORDS: readonly [RegExp, string][] = [
  [/invalid-email|missing-email/, "Enter a valid email address."],
  [/missing-password/, "Enter your password."],
  [
    /user-not-found|wrong-password|invalid-credential/,
    "Wrong email or password. If you use Apple or Google in the app, use the same button here.",
  ],
  [
    /network-request-failed/,
    "No connection to the sign-in service. Check your connection and try again.",
  ],
  [/too-many-requests/, "Too many attempts. Wait a few minutes and try again."],
  [
    /account-exists-with-different-credential/,
    "Your Tropos account with this email signs in another way. Use the way you use in the app.",
  ],
  [
    /user-disabled/,
    "This account has been disabled. Write to support@troposfit.com.",
  ],
];

const FALLBACK = "Couldn’t sign you in. Try again.";

/** Closing Apple's or Google's window is an answer, not a fault. */
const CANCELLED = /popup-closed-by-user|cancelled-popup-request|user-cancelled/;

/** The sentence to show, or null when they changed their mind. */
export function signInProblem(error: unknown): string | null {
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  if (CANCELLED.test(code)) return null;
  return WORDS.find(([of]) => of.test(code))?.[1] ?? FALLBACK;
}
