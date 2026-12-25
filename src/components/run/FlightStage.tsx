import type { RefObject } from "react";
import type { FlightPlayer } from "@/hooks/useFlightPlayer";
import { cn } from "@/lib/utils";

/**
 * The flight's map, full-bleed, up out of the dark once it has drawn. While
 * a video is made of it the map is a story's shape and films that, behind
 * the last picture it had on the screen.
 */
export default function FlightStage({
  player: { ready, filming, handsOff, hands },
  containerRef,
  stillRef,
}: {
  player: FlightPlayer;
  containerRef: RefObject<HTMLDivElement | null>;
  stillRef: RefObject<HTMLCanvasElement | null>;
}) {
  const over =
    "pointer-events-none absolute inset-0 z-[1] size-full transition-opacity duration-300 motion-reduce:transition-none";
  return (
    <div
      className={cn(
        // From the right, so the credit in that corner stays where it is
        // on a map of any width.
        "absolute inset-0 flex justify-end overflow-hidden transition-opacity duration-500 motion-reduce:transition-none",
        ready ? "opacity-100" : "opacity-0"
      )}
    >
      <div
        ref={containerRef}
        data-map-theme="dark"
        className={cn(
          // It changes size for a video, and at once: Reduce Motion gives
          // every change in the app a moment (`animations.css`), and the
          // map, and the light and the line on it, would still measure the
          // old one.
          "size-full shrink-0 transition-none [&_canvas]:transition-none",
          // The map alone: its credit can always be opened.
          handsOff && "[&_.maplibregl-canvas-container]:pointer-events-none"
        )}
        {...hands}
      />
      {/* Over the map and under its credit. It is there at once, and goes
          once the map is back behind it. */}
      <canvas
        ref={stillRef}
        aria-hidden="true"
        className={cn(over, filming ? "opacity-100 duration-0" : "opacity-0")}
      />
      <div
        className={cn(over, "bg-stage", filming ? "opacity-50" : "opacity-0")}
      />
    </div>
  );
}
