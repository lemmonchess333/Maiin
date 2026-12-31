import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { RaceIcon } from "@/components/icons/TroposIcons";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { localDateString } from "@/lib/dateHelpers";
import { EASE_MOVE_CSS } from "@/lib/motion";
import { PhotoHeroFrame } from "@/components/home/SessionHero";
import { raceCoverOrigin, releaseRaceCover } from "./raceCover";
import { formatRaceEventDate } from "./raceDates";
import { raceDistanceLabel } from "./raceBrowse";
import type { SpaceEventInfo } from "./spaceDefs";
import "./ticketEntrance.css";

/** Animate the clipping rectangle, preserving the photograph's aspect ratio. */
export default function RaceTicket({
  event,
  photo,
  children,
  sample = false,
}: {
  event: SpaceEventInfo;
  photo: string | null;
  children: ReactNode;
  sample?: boolean;
}) {
  const cover = useRef<HTMLDivElement>(null);
  const [origin] = useState(() => raceCoverOrigin(photo));
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    releaseRaceCover(origin);
    const image = cover.current?.querySelector("img");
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
    <div ref={cover}>
      <PhotoHeroFrame
        photo={photo}
        short={!sample}
        card={sample}
        preview={
          !photo && (
            <RaceIcon
              className="absolute right-3 top-3 size-28 text-running opacity-40"
              aria-hidden
            />
          )
        }
      >
        <div className="race-ticket-title">
          {children}
          {sample && (
            <p className="mt-2 text-sm font-semibold">
              {event.dateKey < localDateString()
                ? "Next date TBA"
                : formatRaceEventDate(event)}
              {" · "}
              {raceDistanceLabel(event)}
            </p>
          )}
        </div>
      </PhotoHeroFrame>
    </div>
  );
}
