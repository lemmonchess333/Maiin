import { PUBLIC_APP_ORIGIN } from "@/lib/publicLinks";
import { isNativePlatform } from "@/lib/platform";

/** ActivityKit hands the URL to its own host. Keep workout data out of
 * the address. Only the mounted rest can respond to this exact URL. */
export const LIFT_ACTIVITY_LINK =
  PUBLIC_APP_ORIGIN + "/program?from=lift-activity";

export function listenForLiftTap(open: () => void) {
  if (!isNativePlatform()) return;
  let active = true;
  const listener = import("@capacitor/app")
    .then(({ App }) =>
      App.addListener("appUrlOpen", ({ url }) => {
        if (active && url === LIFT_ACTIVITY_LINK) open();
      })
    )
    .catch(() => null);
  return () => {
    active = false;
    void listener.then((handle) => handle?.remove()).catch(() => {});
  };
}
