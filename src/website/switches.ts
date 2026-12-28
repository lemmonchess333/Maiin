/**
 * What the site shows by a setting of the build and not by its code.
 *
 * Two decide whether the website has accounts and sells Pro by card. Both are set by the owner, in the Hosting workflow, and
 * both are off until then:
 *
 * - `VITE_WEB_ACCOUNT=on`: `/account`, `/pro/buy` and `/pro/information`
 *   exist. Off, they are the 404, nothing links to them and the build
 *   holds none of their code.
 * - `VITE_REVENUECAT_WEB_PURCHASE_TOKEN`: after release, `/pro/buy` can
 *   take a payment.
 *
 * On with no token is how selling stops: `/account` stays, so nobody loses
 * the way to cancel. A token with the first switch off is a mistake, and
 * fails the build (`refuseHalfASwitch`, scripts/website/websiteEntry.ts).
 */

/** A `VITE_` value: from the build, or from the shell for a script that
 *  runs outside Vite (`scripts/website/check-site.ts`). */
function read(fromBuild: () => unknown, name: string): string {
  let value: unknown;
  try {
    value = fromBuild();
  } catch {
    // Outside Vite `import.meta.env` is undefined.
  }
  if (value === undefined && typeof process !== "undefined")
    value = process.env?.[name];
  return typeof value === "string" ? value.trim() : "";
}

export const WEB_ACCOUNT =
  read(() => import.meta.env.VITE_WEB_ACCOUNT, "VITE_WEB_ACCOUNT") === "on";

/**
 * Before the app is on the App Store, where its listing answers 404: the
 * badge, the QR code and every "Get the app" give way to a line that says
 * so. The publishing workflow sets it until the owner's `APP_RELEASED`
 * variable is `on` (deploy-hosting.yml). Standalone website builds
 * default to pre-release as well (vite.config.ts).
 */
export const BEFORE_RELEASE =
  read(() => import.meta.env.VITE_BEFORE_RELEASE, "VITE_BEFORE_RELEASE") ===
  "on";

// Keep standalone previews as safe as deploy-hosting's check-web-env gate.
export const WEB_SELLING =
  !BEFORE_RELEASE &&
  WEB_ACCOUNT &&
  read(
    () => import.meta.env.VITE_REVENUECAT_WEB_PURCHASE_TOKEN,
    "VITE_REVENUECAT_WEB_PURCHASE_TOKEN"
  ) !== "";
