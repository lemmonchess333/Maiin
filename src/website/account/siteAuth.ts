/**
 * Signing in on troposfit.com, for `/pro/buy` and `/account` alone.
 *
 * Firebase's sign-in and nothing else of it: never `firebaseApp.ts`, which
 * starts analytics and App Check for the app. `start.ts` is the one file
 * that imports this, and is itself fetched only once one of the two pages
 * is open, so no other page carries a byte of it (`siteAuth.test.ts`).
 *
 * The sign-in's own pages are served from this site's address
 * (`/__/auth/…`, which Hosting answers), so the policy these two pages
 * have needs no other host's frame, and Safari keeps nothing from them.
 */
import { initializeApp } from "firebase/app";
import {
  GoogleAuthProvider,
  OAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  deleteUser,
  getAdditionalUserInfo,
  getRedirectResult,
  initializeAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import { firebaseConfig } from "@/lib/firebaseConfig";
import type { Provider, SignedIn, SiteUser } from "@/website/account/signedIn";

const AUTH_DOMAIN = "troposfit.com";

const auth = initializeAuth(
  initializeApp({
    apiKey: firebaseConfig.apiKey,
    authDomain: AUTH_DOMAIN,
    projectId: firebaseConfig.projectId,
    appId: firebaseConfig.appId,
  }),
  {
    persistence: browserLocalPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  }
);

const siteUser = (user: User): SiteUser => ({
  uid: user.uid,
  email: user.email,
  emailVerified: user.emailVerified,
  createdAt: user.metadata.creationTime,
  lastSignInAt: user.metadata.lastSignInTime,
  token: () => user.getIdToken(),
});

/** Tells `next` who is signed in, now and at every change. */
export function watchUser(next: (user: SiteUser | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => next(user && siteUser(user)));
}

/** A phone's browser closes a sign-in window or cuts it off from the page
 *  that opened it, so there the whole page goes to sign in and comes back. */
function redirects(): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

/** Signs in with Apple or Google. Null when the page is on its way there
 *  and `returnedSignIn` will have the answer. */
export async function signInWith(which: Provider): Promise<SignedIn | null> {
  const provider =
    which === "apple"
      ? new OAuthProvider("apple.com")
      : new GoogleAuthProvider();
  if (which === "apple") provider.addScope("email");
  if (!redirects()) {
    try {
      const result = await signInWithPopup(auth, provider);
      return { isNew: getAdditionalUserInfo(result)?.isNewUser === true };
    } catch (error) {
      const code = String((error as { code?: unknown }).code ?? "");
      if (!/popup-blocked|operation-not-supported/.test(code)) throw error;
    }
  }
  await signInWithRedirect(auth, provider);
  return null;
}

/** The answer of a sign-in that took the whole page, once back. */
export async function returnedSignIn(): Promise<SignedIn | null> {
  const result = await getRedirectResult(auth);
  return result && { isNew: getAdditionalUserInfo(result)?.isNewUser === true };
}

/** An address and password never make an account here. */
export async function signInWithPassword(
  email: string,
  password: string
): Promise<SignedIn> {
  await signInWithEmailAndPassword(auth, email.trim(), password);
  return { isNew: false };
}

export function signOutHere(): Promise<void> {
  return signOut(auth);
}

/** Deletes the account signed in, if it is still `uid`. */
export async function deleteJustMade(uid: string): Promise<void> {
  if (auth.currentUser?.uid !== uid) return;
  await deleteUser(auth.currentUser);
}
