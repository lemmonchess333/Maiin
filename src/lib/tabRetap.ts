/**
 * A tap on the tab already open, on either tab bar (the web's
 * `BottomNavigation` or the iPhone's own, `NativeTabBar`): back to the top
 * of the page, as every iPhone app's tabs do. On Social it also refreshes
 * the feed (Soc5's cross-cutting pin (3)), which Social listens for.
 */
export const SOCIAL_TAB_RETAP_EVENT = "tropos:social-tab-retap";

export function retapTab(to: string, reducedMotion: boolean): void {
  try {
    window.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
  } catch {
    window.scrollTo(0, 0);
  }
  if (to === "/social") {
    window.dispatchEvent(new CustomEvent(SOCIAL_TAB_RETAP_EVENT));
  }
}
