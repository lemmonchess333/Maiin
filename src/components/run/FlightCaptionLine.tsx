import { useState } from "react";
import { LINE } from "@/lib/flyover/light";
import type { FlightCaption } from "@/lib/flyover/moments";
import { cn } from "@/lib/utils";

/** The one line over the distance that says what is worth saying: "Fastest
 *  km 4:41". Its place is kept with nothing in it, so nothing moves when it
 *  comes. */
export default function FlightCaptionLine({
  caption,
}: {
  caption: FlightCaption | null;
}) {
  /* What it said last stays to be faded out. */
  const [last, setLast] = useState(caption);
  if (caption && caption !== last) setLast(caption);
  const said = caption ?? last;
  return (
    <p
      data-testid="flight-caption"
      aria-hidden={!caption}
      className={cn(
        "flex min-h-7 flex-wrap items-baseline gap-x-[8px] text-xl/7 font-semibold text-stage-foreground transition-opacity motion-reduce:transition-none",
        caption ? "opacity-100 duration-150" : "opacity-0 duration-[250ms]"
      )}
      style={said?.kind === "fastest" ? { color: LINE.best } : undefined}
    >
      {said && (
        <>
          <span>{said.label}</span>{" "}
          <span className="font-mono font-bold tabular-nums">
            {said.figure}
          </span>
        </>
      )}
    </p>
  );
}
