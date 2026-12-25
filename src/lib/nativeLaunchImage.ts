/**
 * The native launch image's hand-over to the web layer (iOS and Android).
 *
 * Capacitor's SplashScreen plugin covers the web view with the launch
 * image from launch until `launchShowDuration` (capacitor.config.ts) has
 * run out, then fades it over a further 200 ms. The launch animation
 * (LaunchSplash) starts as soon as React mounts, which on a quick phone
 * can be before that: the chevron would rise under the native image, and
 * the first thing seen would be a mark that had already finished. The web
 * layer draws the native image's frame exactly (launchSplash.test.ts pins
 * the four copies together), so once it is on screen the native image can
 * go at once, with no fade, and the rise starts in view. The one time it
 * is not the same frame is a person who picked the theme their phone is not
 * in: iOS draws the launch image before any app runs, so it can only follow
 * the phone. That one fades, so light turns to dark and does not cut. The plugin's
 * auto-hide stays as the net for a web layer that never mounts.
 *
 * A no-op on the web, where there is no native image; the plugin is only
 * loaded in the native shell.
 */
import { isNativePlatform } from "./platform";

type SplashScreenPlugin = {
  hide: (opts?: { fadeOutDuration?: number }) => Promise<void>;
};

const TURN_MS = 200;

function launchMatchesPhone(): boolean {
  const opened = document.documentElement.dataset.launch;
  if (!opened || !window.matchMedia) return true;
  const phoneDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  return (opened === "dark") === phoneDark;
}

export function hideNativeLaunchImage(): Promise<void> {
  if (!isNativePlatform()) return Promise.resolve();
  const fadeOutDuration = launchMatchesPhone() ? 0 : TURN_MS;
  return import("@capacitor/splash-screen")
    .then((mod) => {
      // Read off the module, never resolved with: the plugin is a Proxy
      // that answers `.then`, so a Promise resolved with it would call it
      // as a thenable (haptic.ts, systemChrome.ts).
      const plugin = (mod as unknown as { SplashScreen?: SplashScreenPlugin })
        .SplashScreen;
      return plugin?.hide({ fadeOutDuration });
    })
    .then(
      () => undefined,
      () => undefined
    );
}
