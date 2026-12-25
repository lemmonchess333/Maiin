import type { Auth, User } from "firebase/auth";
import { logger } from "@/lib/logger";

/** The two steps of the Auth SDK's start-up this module joins
 *  (`AuthImpl.initializeCurrentUser`). `authLaunch.test.ts` holds the
 *  installed SDK to having them. */
interface AuthStartUp {
  reloadAndSetCurrentUserOrClear?: (user: User) => Promise<void>;
  directlySetCurrentUser?: (user: User | null) => Promise<void>;
  /** Tells every token listener, Firestore's connection among them. */
  _notifyListenersIfCurrent?: (user: User) => void;
}

const tokenOf = (user: User) =>
  (user as User & { accessToken?: string }).accessToken;

/**
 * Opens the app on the session the phone has stored, and checks it with the
 * server straight after instead of first.
 *
 * Starting up, the Auth SDK reads the stored account and then, before it
 * says who is signed in, refreshes an expired token, waits for App Check and
 * asks the server for the account: two or three round trips in series, on
 * every launch, with the app on its spinner and Firestore refusing even its
 * own cache until they end. On a poor connection each may take its full
 * timeout. Offline, the SDK already opens on the stored session; this does
 * the same online.
 *
 * The check still runs at once, and still decides: an account disabled or
 * deleted, or a session revoked, is signed out when the answer comes. Until
 * then the person sees what their phone already held, as they would offline,
 * and the server refuses anything it would have refused.
 *
 * Call it as Auth is created: the SDK starts up asynchronously, so the swap
 * is in place before it is read. An SDK without these steps starts as before.
 */
export function openOnStoredSession(auth: Auth): void {
  const startUp = auth as Auth & AuthStartUp;
  if (
    typeof startUp.reloadAndSetCurrentUserOrClear !== "function" ||
    typeof startUp.directlySetCurrentUser !== "function"
  )
    return;
  startUp.reloadAndSetCurrentUserOrClear = async (user) => {
    const ownRefreshes = shareTokenRefresh(user);
    const checked = beginCheck(user.uid);
    await startUp.directlySetCurrentUser?.(user);
    // Not awaited: signing out waits for the start-up this is part of.
    void checkStoredSession(auth, user).finally(() => {
      ownRefreshes();
      // Refused, the account is on its way out: it stays unchecked until the
      // wait is over, so nothing is drawn for it in between.
      if (auth.currentUser?.uid === user.uid) checked();
    });
  };
}

/**
 * One refresh for everyone who asks while it is on its way. An hour after the
 * app was last used the stored token has expired, and the check, Firestore,
 * the verified-email gate and the callables all ask for one at once; the SDK
 * starts a refresh for each, and Firestore opens its connection again for
 * each new token. The SDK forces one itself as Firestore starts to listen; a
 * forced refresh of an expired token is the one everyone is waiting for, and
 * joins it. Forced on a token still good, it is asked for a new claim (a
 * verified address) and is not shared. Returns the way back to the SDK's own
 * method.
 */
function shareTokenRefresh(user: User): () => void {
  const { stsTokenManager } = user as User & {
    stsTokenManager?: { isExpired?: boolean };
  };
  let onItsWay: Promise<string> | undefined;
  const shared: User["getIdToken"] = (forceRefresh) => {
    const own = Object.getPrototypeOf(user) as User;
    if (forceRefresh && !stsTokenManager?.isExpired)
      return own.getIdToken.call(user, true);
    onItsWay ??= own.getIdToken.call(user, false).finally(() => {
      onItsWay = undefined;
    });
    return onItsWay;
  };
  user.getIdToken = shared;
  return () => {
    if (user.getIdToken === shared)
      delete (user as Partial<Pick<User, "getIdToken">>).getIdToken;
  };
}

/** The longest anything waits for the check to be over. */
export const SESSION_CHECK_WAIT_MS = 4_000;

let unchecked: { uid: string } | null = null;
const checkedListeners = new Set<() => void>();

/** Until the returned call, or the wait is over, `uid` is an account opened
 *  from the phone's store that the server has not spoken for. */
function beginCheck(uid: string): () => void {
  const check = { uid };
  unchecked = check;
  const over = () => {
    clearTimeout(timer);
    if (unchecked !== check) return;
    unchecked = null;
    for (const listener of [...checkedListeners]) listener();
  };
  const timer = setTimeout(over, SESSION_CHECK_WAIT_MS);
  return over;
}

/** The account opened from the phone's store whose check is still on its way,
 *  if there is one. What it is missing (a verified address, a profile) may
 *  only be out of date: wait before saying so. */
export function uncheckedSession(): string | null {
  return unchecked?.uid ?? null;
}

export function onStoredSessionChecked(listener: () => void): () => void {
  checkedListeners.add(listener);
  return () => {
    checkedListeners.delete(listener);
  };
}

/**
 * `reload()` ends by telling the token listeners whether or not the token
 * moved, and Firestore answers by closing its connection and opening another,
 * just as Home's first server reads are on their way. For this one check it
 * tells them only of a new token.
 */
async function reloadQuietly(auth: Auth, user: User): Promise<void> {
  const startUp = auth as Auth & AuthStartUp;
  const notify = startUp._notifyListenersIfCurrent;
  if (typeof notify !== "function") return user.reload();
  let told = tokenOf(user);
  const onlyNewTokens = (of: User) => {
    if (of === user && tokenOf(of) === told) return;
    if (of === user) told = tokenOf(of);
    notify.call(auth, of);
  };
  startUp._notifyListenersIfCurrent = onlyNewTokens;
  try {
    await user.reload();
  } finally {
    if (startUp._notifyListenersIfCurrent === onlyNewTokens)
      startUp._notifyListenersIfCurrent = notify;
  }
}

/** Refusals the SDK reports without signing out, having left that to the step
 *  this module replaces: a token the server cannot read, or a refresh token it
 *  will no longer take. Not every error that step signed out for: one of
 *  Google's own faults, or a rate limit, is no reason to lose a session. */
const SESSION_REFUSED = new Set([
  "auth/invalid-user-token",
  "auth/invalid-refresh-token",
  "auth/project-number-mismatch",
  "auth/user-not-found",
]);

const checkListeners = new Set<() => void>();

/** Told when the check found another email address, or the address verified
 *  since: it changes the account in place, which draws nothing by itself. */
export function onStoredSessionChanged(listener: () => void): () => void {
  checkListeners.add(listener);
  return () => {
    checkListeners.delete(listener);
  };
}

async function checkStoredSession(auth: Auth, user: User): Promise<void> {
  const { email, emailVerified } = user;
  try {
    await reloadQuietly(auth, user);
    if (user.email !== email || user.emailVerified !== emailVerified)
      for (const listener of [...checkListeners]) listener();
  } catch (error) {
    // The SDK signs out a disabled, deleted or expired account itself.
    const code = (error as { code?: unknown } | null)?.code;
    if (
      typeof code === "string" &&
      SESSION_REFUSED.has(code) &&
      auth.currentUser?.uid === user.uid
    )
      await auth.signOut().catch(() => {});
    else logger.warn("[Auth] stored session not checked", code ?? error);
  }
}
