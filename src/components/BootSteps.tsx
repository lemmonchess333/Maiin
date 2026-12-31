import { useEffect, useRef, useSyncExternalStore } from "react";
import { bootSteps, subscribeBootTrace } from "@/lib/bootTrace";

/**
 * What the app has done since it started, newest last (bootTrace.ts), for
 * the Diagnostics page. The list keeps to a box and scrolls to its newest
 * step, so forty rows never push what sits under it off the screen.
 */
export default function BootSteps() {
  const steps = useSyncExternalStore(subscribeBootTrace, bootSteps, bootSteps);
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [steps]);
  return (
    <ol
      ref={listRef}
      aria-label="What Tropos has done so far"
      className="max-h-48 space-y-1 overflow-y-auto rounded-xl bg-muted p-3 text-left font-mono text-micro leading-snug break-words text-muted-foreground chip-edge"
    >
      {steps.map((entry, index) => (
        <li key={index}>
          {(entry.at / 1000).toFixed(1)} s · {entry.step}
        </li>
      ))}
    </ol>
  );
}
