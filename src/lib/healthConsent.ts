/**
 * Agreement before Tropos stores health details (Priv1 call 1).
 *
 * UK GDPR Art 9 makes weight, food, injuries and heart rate special
 * category data, which Tropos stores on the person's explicit consent:
 * asked on its own screen, with its own button, apart from the Terms. A
 * new account is asked in setup before the first body question; an account
 * set up before the question existed is asked once, on its next open,
 * before the app (`HealthConsentGate`).
 *
 * `users/{uid}.healthDataConsent` = `{ at, version }`: when the person
 * agreed, by the server's clock, and to which wording. Changing the words
 * bumps HEALTH_DATA_CONSENT_VERSION, and every account that agreed to an
 * older wording is asked again.
 *
 * Two writers, each held to that one shape:
 *   - setup: `completeOnboarding` writes it from the `healthDataConsent`
 *     the app sends beside the plan, and refuses to finish setup without
 *     it (functions/lib/healthConsent.js);
 *   - the gate: the app writes it through `updateDocGuarded`, and
 *     firestore.rules let the owner set it to `{ at: request.time,
 *     version: 2 }`. Build 38 can still record its own v1 answer,
 *     which cannot overwrite v2 or approve recovery data.
 *
 * There is no switch to take it back: withdrawing is deleting the account,
 * which the screen says, and Settings › Social & privacy says again.
 *
 * Server mirror: functions/lib/healthConsent.js reads the stored answer the
 * same way and checks setup's. Pinned by healthConsent.cross.test.ts, which
 * also holds the version in firestore.rules to this one.
 */

/** The wording the app asks for now. A later wording is a higher number.
 *  1, 21 November 2026. 2, 25 December 2026: it names illness, which "I'm
 *  ill" on Train stores (`runPause.ts`). */
export const HEALTH_DATA_CONSENT_VERSION = 2;

/** The stable reason `completeOnboarding` gives when setup arrives without
 *  the agreement (functions/lib/healthConsent.js). The app never sends a
 *  plan without it; an older build that cannot ask meets it. */
export const HEALTH_CONSENT_REQUIRED_REASON = "health-consent-required";

/**
 * Whether a stored `healthDataConsent` is an agreement to the current
 * wording or a later one. `at` is not read: it is the server's time, and
 * until a write made offline reaches the server this device holds it as
 * null, while the agreement is already given.
 */
export function hasCurrentHealthConsent(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const version = (value as { version?: unknown }).version;
  return (
    typeof version === "number" &&
    Number.isInteger(version) &&
    version >= HEALTH_DATA_CONSENT_VERSION
  );
}

/** When the stored agreement was given, or null while the server has not
 *  stamped it yet (or for no agreement). */
export function healthConsentAgreedAt(value: unknown): Date | null {
  if (!hasCurrentHealthConsent(value)) return null;
  const at = (value as { at?: unknown }).at;
  if (at instanceof Date) return at;
  if (
    typeof at === "object" &&
    at !== null &&
    typeof (at as { toDate?: unknown }).toDate === "function"
  ) {
    const date = (at as { toDate: () => unknown }).toDate();
    return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
  }
  return null;
}

/** What setup sends `completeOnboarding` beside the plan once the person
 *  has agreed: the version of the words they agreed to. The server stamps
 *  the time. */
export function setupHealthConsent(): { version: number } {
  return { version: HEALTH_DATA_CONSENT_VERSION };
}

/**
 * The question, as setup's step and the gate ask it. Legal copy: the owner
 * approves a change to these words, and a change that alters what is
 * agreed to bumps HEALTH_DATA_CONSENT_VERSION. The three headings came
 * later (owner, 26 December 2026): they name the sentences under them and
 * change nothing that is agreed to, so the version stays.
 */
export const HEALTH_CONSENT_COPY = {
  title: "Your health details",
  storedHeading: "What Tropos stores",
  stored:
    "Tropos stores your weight, height, injuries, the food you log and " +
    "the heart rate from your runs to build your plan and calorie target. " +
    "If you say you’re ill, it stores whether it’s a cold " +
    "or more, and the dates. That can change your plan, food targets, " +
    "reminders and streak. Other people aren’t shown it.",
  useHeading: "How it’s used",
  use:
    "Tropos uses this health data to run the app for you, never for ads. " +
    "If you allow it, Tropos reads steps from Apple Health on your phone " +
    "to check your activity level. Tropos never saves your step count or " +
    "sends it off your phone.",
  withdrawHeading: "How to withdraw",
  withdraw:
    "You can delete all of it at any time by deleting your account in " +
    "Settings › Account. That also withdraws this agreement.",
  agree: "I agree",
  decline: "Not now",
  /** The link to the policy, readable before agreeing. */
  policy: "Privacy Policy",
} as const;

const DECLINE_EXPLANATION =
  "Tropos needs your agreement to use health details like your weight, " +
  "height, injuries, food and runs for your plan and calorie target. " +
  "Connecting steps from Apple Health is optional. ";

/** What "Not now" opens: why Tropos cannot work without the details, and
 *  every way on from there. */
export const HEALTH_CONSENT_DECLINED_COPY = {
  title: "Your plan needs these details",
  body:
    DECLINE_EXPLANATION +
    "You can go back and agree, sign out, or delete your account.",
  back: "Go back",
  deleteAccount: "Delete my account",
  signOut: "Sign out",
} as const;

/** Not now in setup before there is an account (A6): there is nothing to
 *  sign out of or delete, so the ways on are back to the agreement, or
 *  leaving setup, which forgets the answers given so far. */
export const HEALTH_CONSENT_DECLINED_SIGNED_OUT_COPY = {
  body: DECLINE_EXPLANATION + "You can go back and agree, or leave setup.",
  leave: "Leave setup",
} as const;

/** Said when the gate's agreement could not be saved, or the account not
 *  read again after it. */
export const HEALTH_CONSENT_SAVE_FAILED =
  "Couldn’t save that. Check your connection, then try again.";

/** Said when Sign out, from Not now, did not finish. */
export const SIGN_OUT_FAILED = "Couldn’t sign out. Try again.";

/** Settings › Social & privacy: the one line that says when the person
 *  agreed, and how to withdraw. */
export const HEALTH_CONSENT_SETTINGS_COPY = {
  label: "Health details",
  withdraw: "To withdraw, delete your account.",
} as const;

/** The line under it: the day the account agreed ("Agreed on 21 Nov
 *  2026."), or that it agreed while the server's date is still on its way,
 *  then how to withdraw. Null for an account with no agreement, which the
 *  gate stops before Settings. */
export function healthConsentSettingsLine(
  value: unknown,
  formatDay: (day: Date) => string
): string | null {
  if (!hasCurrentHealthConsent(value)) return null;
  const at = healthConsentAgreedAt(value);
  return `${at ? `Agreed on ${formatDay(at)}.` : "Agreed."} ${HEALTH_CONSENT_SETTINGS_COPY.withdraw}`;
}

/** Where Account's Delete account sits: a link here lands on it. */
export const DELETE_ACCOUNT_ANCHOR = "delete-account";
