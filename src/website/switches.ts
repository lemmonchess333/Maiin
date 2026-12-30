/**
 * What the site says by a setting of the build and not by its code.
 */

/**
 * Before the app is on the App Store, where its listing does not open: the
 * badge, the QR code and every "Get the app" give way to a line that says
 * so. The publishing workflow sets it until the owner's `APP_RELEASED`
 * variable is `on` (deploy-hosting.yml); a build anywhere else is the site
 * as it stands after release.
 */
export const BEFORE_RELEASE = import.meta.env.VITE_BEFORE_RELEASE === "on";
