import rigatoniUrl from "@/assets/pro-demo/rigatoni.webp";
import { cn } from "@/lib/utils";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { SCAN_DEMO_RESULT } from "./scanDemoResult";

/** The scanner's frame: a corner at each corner of the photo. */
const CORNERS = [
  "left-2 top-2 rounded-tl-md border-l-2 border-t-2",
  "right-2 top-2 rounded-tr-md border-r-2 border-t-2",
  "bottom-2 left-2 rounded-bl-md border-b-2 border-l-2",
  "bottom-2 right-2 rounded-br-md border-b-2 border-r-2",
] as const;

/**
 * A meal photo being read, at the size of a thumbnail: the Pro demo's own
 * plate (`ScanDemo`) in the scanner's frame, a line passing down it, and
 * what the scanner said of it. For a screen with no room for the moving
 * phone, the trial offer that ends setup, so the offer shows the product
 * beside its words (owner, 6 December 2026, DESIGN_GUIDE §14w).
 *
 * A sample, and a screen reader hears it called one, in the demo's own
 * words. The figures are the demo's (`scanDemoResult.ts`), so the two
 * cannot say different things of one plate. Over a photograph the words
 * take the stage's colours, as on the welcome.
 *
 * Motion is CSS (`animations.css`, "The trial offer's scan"): the line
 * passes, the result comes up, and it starts again. Transform and opacity
 * only; under Reduce Motion the photo stands read, with its result.
 */
export default function ScanTile({ className }: { className?: string }) {
  const r = SCAN_DEMO_RESULT;
  return (
    <div
      role="img"
      aria-label={`Sample: a meal photo of ${r.title.toLowerCase()}, read by Pro as ${r.calories} ${CALORIE_UNIT} and ${r.protein}g protein`}
      data-scan-tile=""
      className={cn(
        "relative isolate overflow-hidden rounded-2xl bg-muted",
        className
      )}
    >
      <img
        src={rigatoniUrl}
        alt=""
        aria-hidden="true"
        decoding="async"
        draggable={false}
        className="absolute inset-0 size-full object-cover"
      />
      {CORNERS.map((corner) => (
        <span
          key={corner}
          aria-hidden="true"
          className={cn("absolute size-3.5 border-stage-foreground", corner)}
        />
      ))}
      {/* The line rides a layer as tall as the photo, so its travel is
          the photo's height at any size. */}
      <span
        aria-hidden="true"
        className="scan-tile-line pointer-events-none absolute inset-x-2 inset-y-2 opacity-0"
      >
        <span className="block h-0.5 rounded-full bg-stage-foreground" />
      </span>
      <span
        aria-hidden="true"
        className="scan-tile-result absolute inset-x-1.5 bottom-1.5 rounded-xl bg-stage px-2 py-1.5 text-stage-foreground"
      >
        {/* A caption's number, so the inline tier: a figure stands at
            display size, and a thumbnail has no room for one. */}
        <span className="block font-mono text-base font-bold leading-none">
          {r.calories}{" "}
          <span className="text-micro font-semibold">{CALORIE_UNIT}</span>
        </span>
        <span className="mt-1 block text-micro leading-none text-stage-muted">
          {r.protein}g protein
        </span>
      </span>
    </div>
  );
}
