import { useLayoutEffect, useRef } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { parseLocalDate } from "@/lib/dateHelpers";
import { EASE_MOVE_CSS } from "@/lib/motion";
import { reviewStackFrame, type ReviewCover } from "@/lib/reviewCovers";
import { formatShortWeekday } from "@/utils/formatters";
import "./weekCoverFan.css";

const ANGLES = [-2, 11, -12];

/** Home uses the compact stack. When opening the recap we start with its
 * photographed cards, fanning out in the reader's own review. */
export default function WeekCovers({
  covers,
  mini = false,
}: {
  covers: readonly ReviewCover[];
  mini?: boolean;
}) {
  const stack = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  const ids = JSON.stringify(covers.map((c) => c.key));
  useLayoutEffect(() => {
    const el = stack.current;
    if (mini || reduced || !el || !el.animate) return;
    const photos = Array.from(el.children);
    const origins = reviewStackFrame(ids);
    const moves = photos.map((photo, i) => {
      const angle = photos.length === 1 ? 0 : ANGLES[i];
      const shift = photos.length === 1 || i === 0 ? 0 : i === 1 ? -42 : 42;
      const start = origins?.[i];
      const end = photo.getBoundingClientRect();
      const from =
        start && end.width
          ? `translate(${start.x + start.width / 2 - end.x - end.width / 2}px,${start.y + start.height / 2 - end.y - end.height / 2}px) rotate(${angle}deg) scale(${start.width / end.width})`
          : `translate(${shift}%,36%) rotate(${angle / 3}deg) scale(.28)`;
      return photo.animate(
        [
          { transform: from, opacity: start ? 1 : 0 },
          { transform: `rotate(${angle}deg)`, opacity: 1 },
        ],
        {
          duration: 610,
          delay: 55 * i,
          easing: EASE_MOVE_CSS,
          fill: "backwards",
        }
      );
    });
    return () => moves.forEach((m) => m.cancel());
  }, [ids, mini, reduced]);

  return (
    <span
      className={mini ? "review-covers review-covers--mini" : "review-covers"}
      aria-hidden="true"
      ref={stack}
    >
      {covers.map((cover, i) => {
        const day = parseLocalDate(cover.day);
        return (
          <span
            key={cover.key}
            data-cover-sport={cover.sport}
            data-cover-day={
              i === 0 && !mini
                ? `${formatShortWeekday(day)} ${day.getDate()}`
                : undefined
            }
          >
            <img src={cover.photo} alt="" draggable={false} />
          </span>
        );
      })}
    </span>
  );
}
