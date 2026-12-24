import { useLayoutEffect, useRef } from "react";
import type { FlightClock } from "@/lib/flyover/clock";

/**
 * Runs `write` on every change of the flight's clock, and after every
 * render of the component. `write` puts what it has to say straight on its
 * own node, so a figure can run at the phone's full rate with nothing
 * rendering.
 */
export function useOnFlightClock(clock: FlightClock, write: () => void) {
  const latest = useRef(write);
  useLayoutEffect(() => {
    latest.current = write;
    write();
  });
  useLayoutEffect(() => clock.subscribe(() => latest.current()), [clock]);
}
