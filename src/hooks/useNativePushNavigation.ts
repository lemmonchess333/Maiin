import { useEffect, useEffectEvent, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { nativePushRoute } from "@/lib/nativePushRoute";
import { logger } from "@/lib/logger";

/** Hold a cold-start tap until Auth and the router are ready. */
export function useNativePushNavigation(
  uid: string | null,
  ready: boolean
): void {
  const navigate = useNavigate();
  const pending = useRef<unknown>(null);
  const consume = useEffectEvent(() => {
    if (!uid || !ready || pending.current === null) return;
    const data = pending.current;
    pending.current = null;
    const route = nativePushRoute(data, uid);
    if (route) void navigate(route);
  });
  const receive = useEffectEvent((data: unknown) => {
    pending.current = data;
    consume();
  });

  useEffect(() => {
    consume();
  }, [uid, ready]);
  useEffect(() => {
    let cancelled = false;
    let stop = () => {};
    void import("@/lib/nativePush")
      .then(({ listenForNativePushActions }) =>
        listenForNativePushActions((data) => {
          if (!cancelled) receive(data);
        })
      )
      .then((unsubscribe) => {
        if (cancelled) unsubscribe();
        else stop = unsubscribe;
      })
      .catch((error) => {
        if (!cancelled)
          logger.warn("[push] native notification tap listener failed", error);
      });
    return () => {
      cancelled = true;
      stop();
    };
  }, []);
}
