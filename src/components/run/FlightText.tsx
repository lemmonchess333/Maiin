import { useRef, type ComponentProps } from "react";
import type { FlightClock } from "@/lib/flyover/clock";
import { useOnFlightClock } from "@/hooks/useFlightClock";

interface FlightTextProps extends Omit<ComponentProps<"span">, "children"> {
  clock: FlightClock;
  /** What it says now. Called every frame, written only when it changes. */
  say: () => string;
}

/** A figure that runs with the flight: it changes its own words as the
 *  clock goes, and nothing around it renders. */
export default function FlightText({ clock, say, ...rest }: FlightTextProps) {
  const ref = useRef<HTMLSpanElement>(null);
  useOnFlightClock(clock, () => {
    const node = ref.current;
    const text = say();
    if (node && node.textContent !== text) node.textContent = text;
  });
  return <span ref={ref} {...rest} />;
}
