/**
 * Points a built web bundle at the Firebase emulators, for the iPhone
 * Simulator screens (`.github/workflows/ios-screens.yml`).
 *
 * The capture rig builds with `VITE_USE_EMULATORS=true`, so the app talks
 * to the emulators on 127.0.0.1, and Playwright's `bypassCSP` lets that
 * traffic past index.html's policy, which allows Firebase's own hosts and
 * no loopback. Inside the iPhone app nothing bypasses the policy: the web
 * view enforces the `<meta>` CSP as written, so every call to the Auth and
 * Firestore emulators is refused and sign-in never answers. This adds the
 * emulators' origins to `connect-src` (and Storage's to `img-src`), and
 * hides the emulator's "Running in emulator mode" banner, which the
 * capture specs hide the same way because it sits over the tab bar.
 *
 * It also adds `ios-screens-console.js`, which sends each console line,
 * uncaught error and load the policy refused to the runner
 * (`scripts/ios/console_relay.py`, at `CONSOLE_RELAY`): on the Simulator
 * nothing else keeps the web view's console, since Capacitor prints it to
 * the app's standard output, which goes nowhere.
 *
 * It refuses a bundle without the e2e build's marker
 * (`TROPOS_E2E_BUILD_DO_NOT_DEPLOY`, vite.config.ts), so it can only ever
 * widen the policy of a bundle no deploy accepts.
 *
 *   npx tsx scripts/ios/emulator-web-bundle.ts dist
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The file `vite build --mode=test` emits, and every deploy refuses. */
export const E2E_MARKER = "TROPOS_E2E_BUILD_DO_NOT_DEPLOY";

/** Where the emulator build sends each service (`src/lib/firebaseApp.ts`
 *  for Auth, `src/lib/firebase.ts` for the rest; firebase.json's ports). */
export const EMULATOR_ORIGINS = {
  auth: "http://127.0.0.1:9099",
  firestore: "http://127.0.0.1:8080",
  storage: "http://127.0.0.1:9199",
  functions: "http://127.0.0.1:5001",
} as const;

/** Where the console relay listens on the runner. */
export const CONSOLE_RELAY = "http://127.0.0.1:9877";
export const CONSOLE_SCRIPT = "ios-screens-console.js";

const BANNER_STYLE =
  '<style id="ios-screens-emulator">.firebase-emulator-warning{display:none !important}</style>';

/** A classic script, so it runs before the app's deferred modules and sees
 *  their first line. Plain ES5 and no dependency: it must not fail where
 *  the app might. */
export const CONSOLE_SOURCE = `(function () {
  var relay = ${JSON.stringify(CONSOLE_RELAY)} + "/console?";
  function text(value) {
    if (value instanceof Error) return value.name + ": " + value.message;
    if (value && typeof value === "object") {
      try { return JSON.stringify(value); } catch (e) { return String(value); }
    }
    return String(value);
  }
  function send(level, values) {
    try {
      var line = Array.prototype.map.call(values, text).join(" ").slice(0, 2000);
      fetch(relay + "l=" + level + "&m=" + encodeURIComponent(line), { mode: "no-cors" })
        .catch(function () {});
    } catch (e) {}
  }
  ["log", "info", "warn", "error", "debug"].forEach(function (level) {
    var original = console[level];
    console[level] = function () {
      send(level, arguments);
      return original.apply(console, arguments);
    };
  });
  addEventListener("error", function (e) {
    send("uncaught", [e.message + " at " + e.filename + ":" + e.lineno]);
  });
  addEventListener("unhandledrejection", function (e) {
    send("unhandled", [e.reason]);
  });
  document.addEventListener("securitypolicyviolation", function (e) {
    send("csp", [e.violatedDirective + " refused " + e.blockedURI]);
  });
  send("info", ["console relay on " + location.href]);
})();
`;

function addSources(html: string, directive: string, sources: string[]) {
  const needle = `${directive} 'self'`;
  const found = html.split(needle).length - 1;
  if (found !== 1)
    throw new Error(
      `index.html should have one "${needle}" in its CSP, found ${found}`
    );
  return html.replace(needle, `${needle} ${sources.join(" ")}`);
}

/** index.html with the emulators allowed and their banner hidden. */
export function pointAtEmulators(html: string): string {
  if (html.includes('id="ios-screens-emulator"')) return html;
  if (!html.includes('http-equiv="Content-Security-Policy"'))
    throw new Error("index.html has no Content-Security-Policy meta tag");
  let out = addSources(html, "connect-src", [
    ...Object.values(EMULATOR_ORIGINS),
    CONSOLE_RELAY,
  ]);
  out = addSources(out, "img-src", [EMULATOR_ORIGINS.storage]);
  const head = out.split("</head>").length - 1;
  if (head !== 1)
    throw new Error(`index.html should have one </head>, found ${head}`);
  return out.replace(
    "</head>",
    `${BANNER_STYLE}\n<script src="/${CONSOLE_SCRIPT}"></script>\n</head>`
  );
}

/** Patches `<dist>/index.html` in place; refuses a deployable bundle. */
export function patchBundle(dist: string): void {
  if (!existsSync(join(dist, E2E_MARKER)))
    throw new Error(
      `${dist} has no ${E2E_MARKER}: only an e2e build (vite build --mode=test) may be pointed at the emulators`
    );
  const file = join(dist, "index.html");
  writeFileSync(file, pointAtEmulators(readFileSync(file, "utf8")));
  writeFileSync(join(dist, CONSOLE_SCRIPT), CONSOLE_SOURCE);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2];
  if (!dist) {
    console.error("usage: tsx scripts/ios/emulator-web-bundle.ts <dist>");
    process.exit(2);
  }
  patchBundle(dist);
  console.log(`Pointed ${dist}/index.html at the Firebase emulators`);
}
