import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Self-hosted fonts (was Google Fonts CDN), bundled by Vite (hashed,
// same-origin) so the service worker's stale-while-revalidate caches
// them for offline, and no third-party request leaks the user's IP to
// Google on every load. Each subset is fetched on demand via
// unicode-range. @font-face family on first paint: "Barlow" (four static
// weights 400–700 with size-adjust, declared in styles/barlow.css) for all
// everyday UI copy and stat figures. "Archivo Variable" (`--font-arena`) loads
// lazily only on finish, live-workout/run HUD, medal, and share-card surfaces.
import "./styles/barlow.css";
import "./index.css";
import App from "./App.tsx";
import { registerServiceWorker } from "./lib/register-sw";
import { initErrorMonitoring } from "./lib/errorReporting";
import { startSystemChromeSync } from "./lib/systemChrome";
import { startSystemTextSizeSync } from "./lib/systemTextSize";
import { startReducedTransparencySync } from "./lib/reducedTransparency";
import { captureInviteFromUrl } from "./lib/pendingInvite";
import { traceBoot, watchBootErrors } from "./lib/bootTrace";
import { startPerfMonitors } from "./lib/perfTelemetry";

// Name each step of starting up, and keep any error beside them, for the
// notice under a startup spinner that never clears (bootTrace.ts).
watchBootErrors();
traceBoot("App code started");

// An invite link's code (Soc15), kept for setup and taken out of the
// address before the router reads it.
captureInviteFromUrl();

traceBoot("Drawing the app");
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Register service worker for offline support
registerServiceWorker();

// The status bar's text and the browser bar's colour follow the theme.
startSystemChromeSync();

// On iPhone, the text follows the phone's text size (Dynamic Type).
startSystemTextSizeSync();

// Under Reduce Transparency, the frosted surfaces draw solid (DS6).
startReducedTransparencySync();

// Attach window.error and unhandledrejection listeners. captureError is
// already called at known failure sites throughout the app; this catches
// the long tail of uncaught errors that would otherwise never reach
// errorReporting's Firestore sink.
initErrorMonitoring();

// Real-phone speed telemetry: interaction-gated long-frame monitor and
// visibility/pagehide flush for frame + Firestore read deltas.
startPerfMonitors();

// Dev/test-only brand font bake-off override. The dynamic import inside this
// MODE guard (and the candidate font it pulls in) is dead-code-eliminated
// from the real production build (mode "production"); it runs in `vite dev`
// and the e2e/test build so the rig can mock font combos on real screens.
if (import.meta.env.MODE !== "production") {
  import("./dev/fontBakeoff").then((m) => m.initFontBakeoff()).catch(() => {});
}
