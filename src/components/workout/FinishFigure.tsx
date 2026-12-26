import type { FormArtCutout } from "@/lib/formArtCutouts";
import { cn } from "@/lib/utils";

/**
 * A finish screen's drawing: the session's figure, as wide as the screen
 * allows, standing on a short shadow (`.figure-floor`) so it sits on the
 * page rather than floating. The drawings are trimmed to the figure, so
 * the shadow under the box is under the feet, and `floor` says where along
 * it they are: a squatter's arms reach well past his heels, and centred
 * under the drawing the shadow lay beside him.
 */
export default function FinishFigure({
  src,
  className,
  leadDrawing,
  floor,
}: {
  src: string;
  /** Extra classes for the drawing, such as `exercise-drawing`. */
  className?: string;
  /** The exercise the drawing shows, for `data-lead-drawing`. */
  leadDrawing?: string;
  /** Where the drawing meets the ground (`FormArtCutout`). */
  floor?: Pick<FormArtCutout, "floorX" | "floorW">;
}) {
  return (
    <div
      className="relative flex h-full max-h-[22rem] max-w-[min(88%,22rem)] items-end justify-center"
      data-finish-drawing
    >
      <div
        aria-hidden="true"
        className="figure-floor"
        style={
          floor && {
            left: `${floor.floorX * 100}%`,
            // A little past the feet, as a soft shadow falls.
            width: `${Math.min(1, floor.floorW + 0.12) * 100}%`,
          }
        }
      />
      <img
        src={src}
        alt=""
        aria-hidden="true"
        draggable={false}
        decoding="async"
        data-lead-drawing={leadDrawing}
        className={cn(
          "relative max-h-full max-w-full h-auto w-auto object-contain",
          className
        )}
      />
    </div>
  );
}
