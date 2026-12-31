/**
 * Pre-React boot script. Two jobs:
 *   1. Set the theme synchronously before the first paint, so nobody
 *      sees a flash of the other one.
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
  // The theme this device last drew (src/lib/themePreference.ts): "true" is
  // dark, "false" is light. Anything else, "system" or nothing at all,
  // follows the phone, so the first frame is already the right one for a
  // new user and before the signed-in profile loads.
  var root = document.documentElement;
  var stored = localStorage.getItem("tropos-dark-mode");
  var isDark =
    stored === "true" ||
    (stored !== "false" &&
      (!window.matchMedia ||
        window.matchMedia("(prefers-color-scheme: dark)").matches));
  if (isDark) {
    root.classList.add("dark");
  } else {
    // The browser's bar opens on the light page too, not on the dark one
    // index.html names (coldStartChrome.test.ts holds this to the token).
    var bar = document.querySelector('meta[name="theme-color"]');
    if (bar) bar.setAttribute("content", "#f2f2f5");
  }
  // The launch overlay's first frame (#boot-splash in index.html) shows
  // while the bundle loads. Not when a test drives the browser, where it
  // would only sit over the first frames every spec waits through
  // (LaunchSplash asks the same question). LaunchSplash takes the frame
  // over; if the app never mounts, it comes down after 12 s so whatever
  // did render can be seen.
  // `data-launch` is the theme the launch opened in. The overlay keeps it
  // to the end, so a different one arriving with the profile turns the page
  // out of sight beneath it.
  if (!navigator.webdriver) {
    root.classList.add("booting");
    root.setAttribute("data-launch", isDark ? "dark" : "light");
    setTimeout(function () {
      // Still booting: LaunchSplash never came to take the frame over.
      if (!root.classList.contains("booting")) return;
      root.classList.remove("booting");
      root.removeAttribute("data-launch");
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
