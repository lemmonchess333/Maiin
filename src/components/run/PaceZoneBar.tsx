import { THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";

interface PaceZoneBarProps {
  currentPace: number;
  targetPace: number;
  tolerance: number;
}

export default function PaceZoneBar({
  currentPace,
  targetPace,
  tolerance,
}: PaceZoneBarProps) {
  if (currentPace <= 0 || targetPace <= 0) return null;

  const diff = currentPace - targetPace;
  const pct = Math.max(-1, Math.min(1, diff / (tolerance * 2)));
  const onPace = Math.abs(diff) <= tolerance;

  /* The bar is the pace scale, light to dark from fast to slow
     (`THEME.pace`, DS10 call 2): the band either side of the target is the
     average's amber, and the marker is white with its words above it, so
     "slow" is a word and a place, never the clock's running coral. */
  // The marker sits at 50 + pct x 48 per cent, and the tolerance is half
  // of pct's range, so the target's band reaches 24 per cent either side.
  const band = 24;
  const roundedDiff = Math.round(Math.abs(diff));

  return (
    <div className="mx-4 mt-2" data-on-pace={onPace ? "true" : "false"}>
      <div className="flex justify-between text-xs text-white/50 mb-1">
        <span>Fast</span>
        <span
          className={cn(
            "font-medium transition-colors duration-200",
            onPace ? "text-white font-semibold" : "text-white/75"
          )}
        >
          {onPace ? (
            "On pace"
          ) : diff > 0 ? (
            <>
              <span className="font-mono tabular-nums">+{roundedDiff}s</span>{" "}
              slow
            </>
          ) : (
            <>
              <span className="font-mono tabular-nums">−{roundedDiff}s</span>{" "}
              fast
            </>
          )}
        </span>
        <span>Slow</span>
      </div>
      <div className="h-2 bg-white/10 rounded-full relative overflow-hidden">
        <div aria-hidden="true" className="absolute inset-0 flex">
          <div
            className="h-full opacity-70"
            style={{ width: `${50 - band}%`, background: THEME.pace.fast }}
          />
          <div
            className={cn(
              "h-full transition-opacity duration-200",
              onPace ? "opacity-95" : "opacity-70"
            )}
            style={{ width: `${band * 2}%`, background: THEME.pace.average }}
          />
          <div
            className="h-full flex-1 opacity-70"
            style={{ background: THEME.pace.slow }}
          />
        </div>
        {/* A full-width layer slid by the marker's place, the marker at its
            left edge: a translate is a percentage of the layer, so of the
            track, where animating `left` laid out every frame. Uses canonical
            EASE_OUT and respects prefers-reduced-motion. */}
        <div
          className="absolute inset-0 motion-safe:transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            transform: `translateX(${Math.min(95, Math.max(2, 50 + pct * 48))}%)`,
          }}
        >
          <div className="absolute top-0 left-0 h-full w-3 rounded-full">
            <div
              className={cn(
                // eslint-disable-next-line no-restricted-syntax -- the marker sits on the run's always-dark stage; white is the neutral there in both themes.
                "size-full rounded-full bg-white motion-safe:transition-transform duration-200",
                onPace
                  ? "scale-110 shadow-[0_0_0_2px_rgba(255,255,255,0.35),0_0_0_1.5px_rgba(0,0,0,0.6)]"
                  : "shadow-[0_0_0_1.5px_rgba(0,0,0,0.6)]"
              )}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
