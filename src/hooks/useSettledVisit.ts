import { useLayoutEffect, useState } from "react";
import { useLatestCallback } from "./useLatestCallback";

/**
 * Whether to show something above what a page already shows, decided once for
 * each visit and before the page is painted.
 *
 * `wanted` often turns true a moment after the page is drawn: a check of the
 * account answers, the workouts are counted. A card put in then pushes the
 * ones under it down as a finger reaches for them. So a visit keeps the
 * answer it opened with, and the next one has the new answer: when the tab
 * is opened again (Layout keeps it mounted behind the others), or when the
 * app is left and opened again, for someone who only looks at one page.
 */
export function useSettledVisit(wanted: boolean): boolean {
  const [shown, setShown] = useState(wanted);
  const settle = useLatestCallback(() => setShown(wanted));
  useLayoutEffect(() => {
    settle();
    const onLeave = () => {
      if (document.visibilityState === "hidden") settle();
    };
    document.addEventListener("visibilitychange", onLeave);
    return () => document.removeEventListener("visibilitychange", onLeave);
  }, [settle]);
  return shown;
}
