/**
 * Starts the app again at `path`, by reloading in place.
 *
 * Never `location.assign` or `location.href` for this. WebKit, which is the
 * iPhone app's engine, keeps the page being left alive in case the person
 * goes back to it, and a Firestore write it had begun stays open with it: the
 * new page's every read of the phone's copy then waits on that write, so the
 * app stops at its loading screen, and reloading does not free it. Seen on 30
 * December 2026 in WebKit 2.52: three starts of three stuck when the page was
 * left during a run, none of four when it was reloaded. A reload replaces the
 * page, so nothing is kept.
 */
export function restartApp(path: string = import.meta.env.BASE_URL || "/") {
  window.history.replaceState(null, "", path);
  window.location.reload();
}
