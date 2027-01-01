import { Check } from "lucide-react";
import { PropsIcon } from "@/components/icons/TroposIcons";
import { Button } from "@/components/ui/Button";
import type { FinishedCircle } from "@/features/goalSpace/useFinishedCircle";
import { haptic } from "@/lib/haptic";
import CircleFaces from "./CircleFaces";
import CircleWeekBar from "./CircleWeekBar";

/**
 * What the session just saved did for the person's Circle, on the finish
 * screens: the Circle's week with it in, and one cheer to send while they
 * are here.
 */
export default function CircleFinishCard({
  circle: { title, view, offer, sent, send },
}: {
  circle: FinishedCircle;
}) {
  const others = view.rows.filter((row) => !row.isYou);
  return (
    <section
      aria-label="Your circle’s week"
      className="rounded-2xl bg-card p-4 text-left surface-flat"
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <CircleFaces people={others} count={others.length} />
        <div className="min-w-[min(10em,100%)] flex-1">
          <p className="line-clamp-2 text-sm font-semibold break-words text-foreground">
            {title}
          </p>
          <p className="font-mono text-xs tabular-nums text-muted-foreground">
            That’s {view.done} of {view.planned} this week
          </p>
        </div>
      </div>
      <CircleWeekBar bar={view.bar} />
      {offer && (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
          <p className="min-w-[min(9em,100%)] flex-1 text-sm text-muted-foreground">
            {offer.line}
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="min-h-[44px]"
            leftIcon={
              sent ? (
                <Check className="size-4" aria-hidden />
              ) : (
                <PropsIcon className="size-4" />
              )
            }
            aria-disabled={sent || undefined}
            onClick={() => {
              if (sent) return;
              haptic("light");
              send();
            }}
          >
            {sent ? "Sent" : offer.button}
          </Button>
        </div>
      )}
    </section>
  );
}
