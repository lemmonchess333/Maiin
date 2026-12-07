// What every layout-shift config shares on the emulator rig
// (docs/agents/layout-shift-rig.md).
//
//   PORT        which preview to measure (4173 unless set)
//   DAYS_AHEAD  move the page's clock that many days on, to reach a
//               session day or a rest day without waiting for one
//   SESSION     warm measures a second visit: the session warm.cjs saved,
//               which has what the app keeps on the phone between visits
const path = require("path");

const port = process.env.PORT || "4173";
const daysAhead = Number(process.env.DAYS_AHEAD || 0);
const stateDir = path.join(process.cwd(), "out", "layout-shift", ".auth");
// The session login.cjs saves has nothing of the app's own in it: a first
// visit. warm.cjs saves a second one after opening every page once.
const firstVisitSession = path.join(stateDir, `session-${port}.json`);
const warmSession = path.join(stateDir, `session-${port}-warm.json`);

module.exports = {
  port,
  daysAhead,
  firstVisitSession,
  warmSession,
  sessionFile: process.env.SESSION === "warm" ? warmSession : firstVisitSession,
  uidFile: path.join(stateDir, "uid"),
  baseURL: `http://localhost:${port}/Maiin/`,
  network: "slow4g",
  settle: 6000,
  // The built app's CSP allows only the real Firebase hosts, so a page that
  // talks to the emulator needs it bypassed, as playwright.config.ts does for
  // the auth-emulator project.
  contextOptions: { bypassCSP: true },
  initScript: (days) => {
    if (days) {
      const Real = Date;
      const now = () => Real.now() + days * 86400000;
      globalThis.Date = new Proxy(Real, {
        construct: (target, args, newTarget) =>
          Reflect.construct(target, args.length ? args : [now()], newTarget),
        apply: () => new Real(now()).toString(),
        get: (target, key, receiver) =>
          key === "now" ? now : Reflect.get(target, key, receiver),
      });
    }
    // The Auth emulator's warning bar is not part of the app.
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = ".firebase-emulator-warning{display:none !important}";
      document.head.appendChild(style);
    });
  },
  initScriptArg: daysAhead,
  // Firestore keeps a stream open, so the network is never idle. A page is
  // loaded once its heading is up (before it the app shows its launch mark)
  // and no loading placeholder has been on screen for 3 seconds.
  ready: (page) =>
    page.waitForFunction(
      () => {
        const busy =
          !document.querySelector("#root h1") ||
          [
            ...document.querySelectorAll(
              '.ds-skeleton, [class*="animate-pulse"], [aria-busy="true"]'
            ),
          ].some((el) => el.getClientRects().length > 0);
        if (busy) {
          window.__quietSince = null;
          return false;
        }
        window.__quietSince = window.__quietSince || performance.now();
        return performance.now() - window.__quietSince > 3000;
      },
      null,
      { timeout: 90000, polling: 250 }
    ),
};
