import { cn } from "@/lib/utils";
import { HUD_CAPTION } from "./runHudTypography";

interface PaceZoneBarProps {
  currentPace: number;
  targetPace: number;
  tolerance: number;
}

/**
 * Where the runner's pace sits against the target. A grey line like the
 * others on the run, with the target's range marked on it and a white
 * marker for now: the range lights in the run's coral while the marker is
 * inside it. Off it, the words say which way and by how much, so nothing
 * rests on colour, and coral never means "slow" (DS10 call 2). Until
 * December 2026 the line was the amber, orange and blue of a pace scale,
 * three colours the rest of the run does not use.
 */
export default function PaceZoneBar({
  currentPace,
  targetPace,
  tolerance,
}: PaceZoneBarProps) {
  if (currentPace <= 0 || targetPace <= 0) return null;

  const diff = currentPace - targetPace;
  const pct = Math.max(-1, Math.min(1, diff / (tolerance * 2)));
  const onPace = Math.abs(diff) <= tolerance;

  // The marker sits at 50 + pct x 48 per cent, and the tolerance is half
  // of pct's range, so the target's range reaches 24 per cent either side.
  const band = 24;
  const roundedDiff = Math.round(Math.abs(diff));

  return (
    <div data-on-pace={onPace ? "true" : "false"}>
      <div
        className="mb-2 flex items-baseline justify-between"
        style={{ ...HUD_CAPTION, lineHeight: 1.2 }}
      >
        <span>Fast</span>
        <span className="font-semibold text-stage-foreground">
          {onPace ? (
            "On pace"
          ) : (
            <>
              <span className="font-figure tabular-nums">{roundedDiff}</span> s{" "}
              {diff > 0 ? "slow" : "fast"}
            </>
          )}
        </span>
        <span>Slow</span>
      </div>
      <div className="relative h-[14px]">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-1/2 h-[4px] -translate-y-1/2 overflow-hidden rounded-full bg-white/15"
        >
          <div
            data-testid="pace-target"
            className={cn(
              "absolute inset-y-0 transition-colors duration-200",
              onPace ? "bg-running" : "bg-white/40"
            )}
            style={{ left: `${50 - band}%`, width: `${band * 2}%` }}
          />
        </div>
        {/* A full-width layer slid by the marker's place, the marker at its
            left edge: a translate is a percentage of the layer, so of the
            track, where animating `left` laid out every frame. */}
        <div
          className="absolute inset-0 ease-out duration-300 motion-safe:transition-transform"
          style={{ transform: `translateX(${50 + pct * 48}%)` }}
        >
          <div className="absolute left-0 top-0 size-[14px] -translate-x-1/2 rounded-full border-2 border-stage bg-stage-foreground" />
        </div>
      </div>
    </div>
  );
}
