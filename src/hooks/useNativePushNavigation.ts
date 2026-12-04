import { useEffect, useEffectEvent, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { listenForNativePushActions } from "@/lib/nativePush";
import { nativePushRoute } from "@/lib/nativePushRoute";
import { logger } from "@/lib/logger";
import { pushReminderKind } from "@/lib/reminderAttention";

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
    // Opened from a reminder's push: its answer (App1 Q62), for this
    // account's own pushes only. Loaded on the tap, so a first visit's
    // code still starts no Firestore.
    const kind = route
      ? pushReminderKind((data as { type?: unknown }).type)
      : null;
    if (kind)
      void import("@/lib/reminderAnswers")
        .then(({ markReminderAnswered }) => markReminderAnswered(uid, kind))
        .catch((error) => {
          logger.warn("[push] saving the reminder's answer failed", error);
        });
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
    void listenForNativePushActions((data) => {
      if (!cancelled) receive(data);
    })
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
