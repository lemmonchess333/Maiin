import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { RaceIcon } from "@/components/icons/TroposIcons";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { localDateString } from "@/lib/dateHelpers";
import { EASE_MOVE_CSS } from "@/lib/motion";
import { THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { raceCoverOrigin, releaseRaceCover } from "./raceCover";
import { formatRaceEventDate } from "./raceDates";
import { raceDistanceLabel } from "./raceBrowse";
import type { SpaceEventInfo } from "./spaceDefs";
import "./ticketEntrance.css";

/** The date belongs to the event. Never infer a start time, entry,
 * assigned day or bib number from someone's training goal. */
export function RaceTicketStub({
  event,
  compact = false,
}: {
  event: SpaceEventInfo;
  compact?: boolean;
}) {
  const past = event.dateKey < localDateString();
  return (
    <div
      className={cn(
        "race-ticket-stub relative flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-stage font-bold leading-tight",
        compact ? "text-micro py-2 px-4" : "text-sm px-5 py-3"
      )}
    >
      <span className="min-w-0 break-words font-mono tabular-nums">
        {past ? "Next date TBA" : formatRaceEventDate(event)}
      </span>
      <span aria-hidden="true" className="race-ticket-checks" />
      {!compact && <span>{raceDistanceLabel(event)}</span>}
    </div>
  );
}

const SHADE = `linear-gradient(to top, ${THEME.scrim} calc(100% - 2.5rem), transparent)`;

/** Animate the clipping rectangle, preserving the photograph's aspect ratio. */
export default function RaceTicket({
  event,
  photo,
  children,
}: {
  event: SpaceEventInfo;
  photo: string | null;
  children: ReactNode;
}) {
  const cover = useRef<HTMLImageElement>(null);
  const [origin] = useState(() => raceCoverOrigin(photo));
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    releaseRaceCover(origin);
    const image = cover.current;
    if (reduced || !origin || !image?.animate) return;
    const to = image.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const move = image.animate(
      [
        {
          transform: `translate(${origin.left - to.left}px, ${origin.top - to.top}px)`,
          width: `${origin.width}px`,
          height: `${origin.height}px`,
        },
        {
          transform: "translate(0,0)",
          width: `${to.width}px`,
          height: `${to.height}px`,
        },
      ],
      { duration: 450, easing: EASE_MOVE_CSS }
    );
    return () => move.cancel();
  }, [origin, reduced]);
  return (
    <div className="race-ticket mt-3">
      <div className="dark on-photo relative flex min-h-60 flex-col justify-end rounded-t-2xl bg-stage">
        {photo ? (
          <img
            ref={cover}
            alt=""
            src={photo}
            className="absolute inset-0 size-full rounded-t-2xl object-cover pointer-events-none"
          />
        ) : (
          <RaceIcon
            className="absolute right-3 top-3 size-28 text-running opacity-40"
            aria-hidden
          />
        )}
        <div
          className="race-ticket-title relative px-4 pt-10 pb-4"
          style={{ background: SHADE }}
        >
          {children}
        </div>
      </div>
      <RaceTicketStub event={event} />
    </div>
  );
}
