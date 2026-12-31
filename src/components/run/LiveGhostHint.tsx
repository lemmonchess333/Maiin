import ProHint from "@/components/paywall/ProHint";
import { LIVE_GHOST_UPGRADE_PATH } from "@/lib/liveGhost";

/**
 * What a free account sees where "Race your best" stands for Pro (owner, 31
 * December 2026): one line, on a route or in a race they have run before,
 * and nothing in the way of the run. It names no time, because a free
 * account reads only its last few runs to know the route
 * (`FREE_ROUTE_RUNS`), and the best of those may not be their best.
 */
export default function LiveGhostHint({
  raceName,
  onDismiss,
}: {
  /** The race they have run before; null on a route. */
  raceName: string | null;
  onDismiss: () => void;
}) {
  return (
    <ProHint
      to={LIVE_GHOST_UPGRADE_PATH}
      event={{ source: "live_ghost" }}
      onDismiss={onDismiss}
    >
      You’ve run {raceName ?? "this route"} before. Race your best live with Pro
    </ProHint>
  );
}
