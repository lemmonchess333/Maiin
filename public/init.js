/**
 * Pre-React boot script. Two jobs:
 *   1. Apply dark mode synchronously before the first paint so users
 *      with the dark preference don't see a flash of light theme.
 *   2. Restore the route from the query string set by 404.html (the
 *      GitHub Pages SPA redirect hack).
 *
 * 2026-05-26 audit PR 4 (finding #9) — moved out of an inline
 * `<script>` block in index.html so the page CSP can drop
 * `'unsafe-inline'` from `script-src`. Inline scripts are XSS
 * amplifiers; an external file works because we control the path
 * and the file lives in our `public/` (copied verbatim by Vite to
 * the output bucket). `<script src="...">` without async/defer
 * preserves the synchronous before-paint behaviour the inline
 * script had.
 */
(function () {
  // Dark is the app's default theme. Apply it unless the user has
  // EXPLICITLY chosen light in-app (stored as "false"). A missing
  // preference — a new user, or before the signed-in profile loads —
  // boots dark, so there's no flash of light on first paint.
  var d = localStorage.getItem("tropos-dark-mode");
  var isDark =
    d === "system"
      ? !window.matchMedia ||
        window.matchMedia("(prefers-color-scheme: dark)").matches
      : d !== "false";
  if (isDark) {
    document.documentElement.classList.add("dark");
  }
  // The launch overlay's first frame (#boot-splash in index.html) shows
  // while the bundle loads. Not when a test drives the browser, where it
  // would only sit over the first frames every spec waits through
  // (LaunchSplash asks the same question). LaunchSplash takes the frame
  // over; if the app never mounts, it comes down after 12 s so whatever
  // did render can be seen.
  if (!navigator.webdriver) {
    document.documentElement.classList.add("booting");
    setTimeout(function () {
      document.documentElement.classList.remove("booting");
    }, 12000);
  }
  // GitHub Pages SPA redirect: restore route from query string set by 404.html
  (function (l) {
    if (l.search[1] === "/") {
      var decoded = l.search
        .slice(1)
        .split("&")
        .map(function (s) {
          return s.replace(/~and~/g, "&");
        })
        .join("?");
      window.history.replaceState(
        null,
        null,
        l.pathname.slice(0, -1) + decoded + l.hash
      );
    }
  })(window.location);
})();
