import { useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { clearLiftPhoto, liftPhotoFrame } from "@/lib/liftHeaderPhoto";
import { DURATION_SLOW, EASE_MOVE_CSS } from "@/lib/motion";

/** Only a launch from a visible, loaded Home hero has a photo to contract.
 * The fixed slot keeps Finish and Close still. Change the clipping box
 * with object-fit cover, never stretch the person in the photograph. */
export default function WorkoutHeaderPhoto({ dayName }: { dayName: string }) {
  const [frame] = useState(() => liftPhotoFrame(dayName));
  const reduced = useReducedMotion();
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    if (!frame) return;
    clearLiftPhoto(frame);
    const image = ref.current;
    if (!image || reduced || !image.animate) return;
    const to = image.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const { left, top, width, height } = frame.rect;
    const slide = image.animate(
      [
        {
          transform: `translate(${left - to.left}px,${top - to.top}px)`,
          width: `${width}px`,
          height: `${height}px`,
        },
        {
          transform: "translate(0,0)",
          width: `${to.width}px`,
          height: `${to.height}px`,
        },
      ],
      { duration: DURATION_SLOW * 1000, easing: EASE_MOVE_CSS }
    );
    return () => slide.cancel();
  }, [frame, reduced]);
  if (!frame) return null;
  return (
    <span className="pointer-events-none relative z-10 size-[47px] shrink-0 @max-[20em]:hidden short:hidden">
      <img
        ref={ref}
        aria-hidden="true"
        alt=""
        width={47}
        height={47}
        src={frame.src}
        className="absolute top-0 left-0 size-full max-w-none rounded-xl object-cover"
        style={{ objectPosition: frame.position }}
      />
    </span>
  );
}
