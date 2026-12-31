/**
 * Lightweight client-side error monitoring for Tropos.
 * Captures unhandled errors and promise rejections with context.
 * Stores recent errors in memory and logs critical errors to Firestore.
 */

import { recordNonFatal, setCrashReportingUser } from "./crashReporting";
import { redactPageUrl } from "./analyticsRedaction";
import { bootSteps } from "./bootTrace";

/* Firestore is loaded on first WRITE, not at import.
   This module is reached from App.tsx and RouteErrorBoundary, so a static
   import here put the whole Firestore SDK ahead of the login screen's
   first paint — for a persistence path that only runs once an error has
   actually happened AND a uid exists. See firebaseApp.ts for the split
   and eagerGraph.test.ts for the guard. */
async function firestore() {
  const [fs, write, { db }] = await Promise.all([
    import("firebase/firestore"),
    import("@/lib/firestoreWrite"),
    import("./firebase"),
  ]);
  return { ...fs, ...write, db };
}

export interface ErrorReport {
  message: string;
  stack?: string;
  timestamp: number;
  /** The page's address with every name and id in it replaced by `:id`,
   *  and no query or fragment (`redactPageUrl`, as analytics sends it): a
   *  custom exercise's name on /history/exercise/:name, another person's
   *  uid on /user/:uid and a typed search in `?q=` stay out of the report. */
  url: string;
  userAgent: string;
  context?: Record<string, unknown>;
  type: "error" | "unhandledrejection" | "component" | "network";
  /** App version the error occurred on — lets an operator correlate a
   *  spike to a specific deploy instead of guessing. Reads the
   *  `__APP_VERSION__` build-time define; "dev" under vitest where the
   *  define isn't injected. */
  appVersion: string;
  /** Per-page-load id so all of one session's errors group together in
   *  triage (a single crash usually emits a cascade of follow-on
   *  errors — without this they read as unrelated rows). */
  sessionId: string;
  /** On a critical report, the last things the app did before it
   *  (bootTrace.ts), as "29.0 s Firebase: signing in". */
  steps?: string[];
}

const MAX_STORED_ERRORS = 50;
/** How many of the steps before an error go with a critical report. */
const REPORTED_STEPS = 12;
const errorBuffer: ErrorReport[] = [];

/** Error types that warrant Firestore persistence */
const CRITICAL_TYPES = new Set<string>(["network", "component"]);
const CRITICAL_KEYWORDS = [
  "payment",
  "auth",
  "subscription",
  "stripe",
  "firestore",
];

/** Critical reports captured BEFORE auth resolves (login / onboarding —
 *  the highest-stakes window) used to be dropped outright: persistToFirestore
 *  early-returned on a null uid. They're queued here instead and flushed
 *  once a uid arrives, so a sign-in or onboarding failure is no longer
 *  invisible. Bounded so a pre-auth error loop can't grow unboundedly. */
const MAX_PENDING_PREAUTH = 20;
const pendingPreAuth: ErrorReport[] = [];

const APP_VERSION =
  typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev";

/** Stable per-page-load session id. crypto.randomUUID where available
 *  (all target browsers + the Capacitor WKWebView), with a cheap
 *  fallback for non-secure / test contexts. */
const SESSION_ID = (() => {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
})();

let _currentUid: string | null = null;

/** Set the current user ID for Firestore error logging. On a real
 *  sign-in (non-null uid) this also flushes any critical reports that
 *  were captured before auth resolved. On sign-out (null) the pending
 *  pre-auth queue is dropped so a prior session's errors can't be
 *  attributed to the next account on a shared device. */
export function setErrorReportingUid(uid: string | null): void {
  _currentUid = uid;
  // On the phone, Crashlytics files its crashes under the same account.
  setCrashReportingUser(uid);
  if (uid) {
    if (pendingPreAuth.length > 0) {
      const toFlush = pendingPreAuth.splice(0, pendingPreAuth.length);
      for (const report of toFlush) void persistToFirestore(report);
    }
  } else {
    pendingPreAuth.length = 0;
  }
}

function isCritical(report: ErrorReport): boolean {
  if (CRITICAL_TYPES.has(report.type)) return true;
  const msg = report.message.toLowerCase();
  return CRITICAL_KEYWORDS.some((kw) => msg.includes(kw));
}

async function persistToFirestore(report: ErrorReport): Promise<void> {
  if (!_currentUid) {
    // No uid yet (pre-auth): queue instead of dropping, so a flush can
    // persist it once the user signs in. Bounded ring.
    pendingPreAuth.push(report);
    if (pendingPreAuth.length > MAX_PENDING_PREAUTH) {
      pendingPreAuth.splice(0, pendingPreAuth.length - MAX_PENDING_PREAUTH);
    }
    return;
  }
  try {
    const { collection, doc, serverTimestamp, setDocGuarded, db } =
      await firestore();
    const errorsCol = collection(db, "users", _currentUid, "errors");
    const errDoc = doc(errorsCol);
    await setDocGuarded(errDoc, {
      ...report,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Silently fail — don't create error loops
  }
}

function createReport(
  message: string,
  type: ErrorReport["type"],
  stack?: string,
  context?: Record<string, unknown>
): ErrorReport {
  return {
    message,
    stack,
    timestamp: Date.now(),
    url:
      typeof window !== "undefined"
        ? redactPageUrl(window.location.href, import.meta.env.BASE_URL)
        : "",
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
    context,
    type,
    appVersion: APP_VERSION,
    sessionId: SESSION_ID,
  };
}

export function captureError(
  error: Error,
  type: ErrorReport["type"] = "error",
  context?: Record<string, unknown>
): void {
  const report = createReport(error.message, type, error.stack, context);
  errorBuffer.push(report);
  if (errorBuffer.length > MAX_STORED_ERRORS) {
    errorBuffer.splice(0, errorBuffer.length - MAX_STORED_ERRORS);
  }
  // Persist critical errors to Firestore
  if (isCritical(report)) {
    report.steps = bootSteps()
      .slice(-REPORTED_STEPS)
      .map(({ at, step }) => `${(at / 1000).toFixed(1)} s ${step}`);
    persistToFirestore(report);
  }
  // On the phone every error also reaches Crashlytics, as a non-fatal
  // report beside the native crashes it catches itself; on the web this
  // does nothing (crashReporting.ts says why).
  recordNonFatal(error, type, context);
}

/** Test-only: the in-memory error buffer. Same category as
 *  `__getPendingPreAuthCount` below — it sat here without the `__` prefix,
 *  so the reachability gate flagged it as an orphan while auto-exempting
 *  its identically-shaped neighbour. The prefix IS this codebase's marker
 *  for a test accessor; using it states the intent at every call site. */
export function __getRecentErrors(): readonly ErrorReport[] {
  return errorBuffer;
}

/** Test-only: number of critical reports queued while no uid was set.
 *  Lets unit tests assert pre-auth capture without a Firestore emulator
 *  (the flush itself is fire-and-forget through setDocGuarded). */
export function __getPendingPreAuthCount(): number {
  return pendingPreAuth.length;
}

/** Test-only: reset the buffer between cases. */
export function __clearErrors(): void {
  errorBuffer.length = 0;
}

export function initErrorMonitoring(): () => void {
  const handleError = (event: ErrorEvent) => {
    captureError(
      event.error instanceof Error ? event.error : new Error(event.message),
      "error",
      { filename: event.filename, lineno: event.lineno, colno: event.colno }
    );
  };

  const handleRejection = (event: PromiseRejectionEvent) => {
    const error =
      event.reason instanceof Error
        ? event.reason
        : new Error(String(event.reason));
    captureError(error, "unhandledrejection");
  };

  window.addEventListener("error", handleError);
  window.addEventListener("unhandledrejection", handleRejection);

  return () => {
    window.removeEventListener("error", handleError);
    window.removeEventListener("unhandledrejection", handleRejection);
  };
}
