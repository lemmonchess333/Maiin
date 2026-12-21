import { useEffect, useLayoutEffect, useRef } from "react";
import { useAuth, useUid } from "@/lib/auth";
import { isNativePlatform } from "@/lib/platform";

/* Imported here and nowhere else in the first load: the steps, and the
   state they share with Home's row, load only on the phone. */
const loadHealthRunSteps = () => import("@/lib/healthRunSteps");

/**
 * Runs from Apple Health (Run31), once for the signed-in app: on the
 * phone, Health is looked at when the app opens and each time it comes
 * back to the front, whichever screen is showing. Draws nothing, and
 * carries nothing into the app's first load: the screens that draw the
 * line apply what the phone already knows before they paint
 * (`useHealthRuns`).
 *
 * The web has no Health to look at: its sample is set by those screens,
 * and the steps are loaded only if the sample is walked through.
 */
export default function HealthRunsRoot() {
  const uid = useUid();
  const { profile } = useAuth();
  const weightKg = useRef(profile?.weightKg);
  useLayoutEffect(() => {
    weightKg.current = profile?.weightKg;
  }, [profile?.weightKg]);

  useEffect(() => {
    if (!uid || !isNativePlatform()) return;
    let live = true;
    const steps = loadHealthRunSteps();
    steps
      .then((s) => (live ? s.openHealthRuns(uid, weightKg.current) : undefined))
      .catch(() => {});
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      steps
        .then((s) =>
          live ? s.passHealthRuns(uid, weightKg.current) : undefined
        )
        .catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [uid]);

  return null;
}
