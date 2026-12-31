import { useEffect, useEffectEvent, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { isNativePlatform } from "@/lib/platform";
import { logger } from "@/lib/logger";

const LIFT = Symbol("lift");

/**
 * Opens the page a tapped Home Screen or Lock Screen widget names (Wid1):
 * today's session in Train, Food, or Home (`widgetLinks.ts`). A tap that
 * starts the app is held until sign-in and setup are done, as a tapped
 * notification's is (`useLocalNotificationNavigation`). The links module
 * loads on the phone only.
 */
export function useWidgetLinkNavigation(
  ready: boolean,
  uid?: string | null
): void {
  const navigate = useNavigate();
  const pending = useRef<string | typeof LIFT | null>(null);
  const requestState = useRef({ generation: 0 });
  const consume = useEffectEvent(() => {
    if (!ready || pending.current === null) return;
    const route = pending.current;
    pending.current = null;
    if (route !== LIFT) {
      void navigate(route);
      return;
    }
    if (!uid) return;
    const request = requestState.current.generation;
    const current = () => requestState.current.generation === request;
    void import("@/lib/liftActivityLink")
      .then(({ openLiftActivity }) =>
        current() ? openLiftActivity(uid, current) : undefined
      )
      .then((target) => {
        if (current() && target) void navigate(target);
      })
      .catch((error) => logger.warn("[widgets] lift return failed", error));
  });
  const receive = useEffectEvent((route: string | typeof LIFT) => {
    requestState.current.generation++;
    pending.current = route;
    consume();
  });

  useEffect(() => {
    const requests = requestState.current;
    consume();
    return () => {
      requests.generation++;
    };
  }, [ready, uid]);
  useEffect(() => {
    if (!isNativePlatform()) return;
    let cancelled = false;
    let stop = () => {};
    void import("@/lib/widgetLinks")
      .then(({ listenForWidgetLinks }) =>
        listenForWidgetLinks(
          (route) => {
            if (!cancelled) receive(route);
          },
          () => {
            if (!cancelled) receive(LIFT);
          }
        )
      )
      .then((unsubscribe) => {
        if (cancelled) unsubscribe();
        else stop = unsubscribe;
      })
      .catch((error) => {
        if (!cancelled) logger.warn("[widgets] link listener failed", error);
      });
    return () => {
      cancelled = true;
      stop();
    };
  }, []);
}
