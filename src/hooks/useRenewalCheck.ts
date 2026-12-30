import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { syncMissedRenewal } from "@/lib/purchaseProvider";
import { unheardRenewal } from "@/lib/storeSubscription";

/**
 * Asks the server to read RevenueCat again when a renewal was due and the
 * account never heard of it. RevenueCat stops telling the server after
 * about 80 minutes, and an end date left in the past reads as Free for
 * someone who has paid; the profile's subscription listener picks up what
 * the server then writes.
 *
 * Once an open (a launch, or a return to the app), and no more for a
 * renewal the server has answered. Only for an account whose record holds
 * a purchase, so never on the website without one.
 */
export function useRenewalCheck(): void {
  const { user, profile } = useAuth();
  const uid = user?.uid ?? null;
  const [opens, setOpens] = useState(0);
  const asking = useRef(false);
  const asked = useRef(-1);
  const answered = useRef<string | null>(null);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") setOpens((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const due = unheardRenewal(profile, new Date());
  const key = uid && due ? `${uid}|${due}` : null;
  useEffect(() => {
    if (!key || asking.current) return;
    if (asked.current === opens || answered.current === key) return;
    asking.current = true;
    asked.current = opens;
    void syncMissedRenewal().then((ok) => {
      asking.current = false;
      if (ok) answered.current = key;
    });
  }, [key, opens]);
}
