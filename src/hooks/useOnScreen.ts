import { useEffect, useState, type RefObject } from "react";

/** True while the element is on screen and the app is open, so a picture
 *  that moves can stop when nobody can see it. `enabled` false never
 *  watches, and answers false. */
export function useOnScreen(
  ref: RefObject<Element | null>,
  enabled = true
): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    let onScreen = true;
    const sync = () =>
      setSeen(onScreen && document.visibilityState === "visible");
    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver((entries) => {
            onScreen = entries[0]?.isIntersecting ?? true;
            sync();
          });
    observer?.observe(element);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [ref, enabled]);
  return enabled && seen;
}
