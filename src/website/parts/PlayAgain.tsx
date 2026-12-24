import { RotateCcw } from "lucide-react";
import type { PlayOnce } from "@/website/parts/usePlayOnce";

/**
 * "Play again", under a live part that has played (`usePlayOnce`). Its
 * place is kept from the start, so nothing moves when it arrives; with
 * Reduce Motion, or without a script, it never does.
 */
export default function PlayAgain({
  part,
  label = "Play again",
}: {
  part: Pick<PlayOnce, "phase" | "played" | "replay">;
  label?: string;
}) {
  const ready = part.played && part.phase === "done";
  return (
    <button
      type="button"
      className={ready ? "site-again" : "site-again invisible"}
      onClick={part.replay}
    >
      <RotateCcw className="size-[16px]" aria-hidden="true" />
      {label}
    </button>
  );
}
