import { Flame } from "lucide-react";

/**
 * Transient centered gold flame celebration overlay shown when the user
 * double-taps a feed or Space post card to give Props. Reuses the design
 * system's `ds-props-pop` (`--ease-overshoot`) and `ds-props-halo` GPU
 * keyframes (Reduce-Motion-safe, zero filter cost in WKWebView).
 */
export function PropsBurstOverlay({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div
      aria-hidden="true"
      data-testid="props-double-tap-burst"
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
    >
      <span className="relative inline-flex items-center justify-center rounded-full bg-stage/75 p-4 ds-props-pop">
        <span className="pointer-events-none absolute inset-0 rounded-full border-2 border-achievement ds-props-halo" />
        <Flame className="size-11 fill-current text-achievement" />
      </span>
    </div>
  );
}

export default PropsBurstOverlay;
