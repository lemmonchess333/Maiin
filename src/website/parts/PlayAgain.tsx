import { RotateCcw, Square } from "lucide-react";
import type { PlayOnce } from "@/website/parts/usePlayOnce";

/**
 * "Stop" under a live part while it plays, and "Play again" once it has
 * (`usePlayOnce`): whatever moves for more than five seconds can be stopped
 * (WCAG 2.2.2, held by `siteMotion.test.tsx`). Its place is kept from the
 * start, so nothing moves when it arrives; with Reduce Motion, or without a
 * script, it never does.
 */
export default function PlayAgain({
  part,
  label = "Play again",
}: {
  part: Pick<PlayOnce, "phase" | "played" | "replay" | "stop">;
  label?: string;
}) {
  const playing = part.phase === "playing";
  const ready = part.played && part.phase === "done";
  const Icon = playing ? Square : RotateCcw;
  return (
    <button
      type="button"
      className={playing || ready ? "site-again" : "site-again invisible"}
      onClick={playing ? part.stop : part.replay}
    >
      <Icon className="size-[16px]" aria-hidden="true" />
      {playing ? "Stop" : label}
    </button>
  );
}
