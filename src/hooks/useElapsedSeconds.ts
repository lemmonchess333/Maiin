import { useEffect, useState } from "react";

export function elapsedSecondsSince(
  startedAt: number,
  now = Date.now()
): number {
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

/** A paint pulse, never the source of elapsed time. Hidden iOS WebViews do
 * not need repaints; returning to the app immediately reads the real clock. */
export function useElapsedSeconds(startedAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // Align the pulse with the saved start, including after pause or resume.
    let interval: ReturnType<typeof setInterval> | undefined;
    const onVisibility = () => {
      clearInterval(interval);
      if (document.hidden) return;
      const now = Date.now();
      setNow(now);
      const offset = Math.max(0, now - startedAt) % 1000;
      // When resumed partway through a second, wait just for its remainder.
      // Then keep one ordinary interval until the next visibility change.
      const tick = () => setNow(Date.now());
      interval = offset
        ? setInterval(() => {
            clearInterval(interval);
            tick();
            interval = setInterval(tick, 1000);
          }, 1000 - offset)
        : setInterval(tick, 1000);
    };
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [startedAt]);
  return elapsedSecondsSince(startedAt, now);
}
