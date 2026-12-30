/**
 * The page the phone's own tab bar last went to. The bar is outside the
 * web page, so VoiceOver's place on it is not in `document.activeElement`,
 * and `RouteFocus` asks here before it moves focus into the page.
 */
let wentTo: string | null = null;

export function markTabBarTap(pathname: string): void {
  wentTo = pathname;
}

/** Whether the change to `pathname` was a tap on the bar. Any other change
 *  of page forgets it. */
export function tabBarTapWentTo(pathname: string): boolean {
  if (wentTo !== pathname) wentTo = null;
  return wentTo !== null;
}
