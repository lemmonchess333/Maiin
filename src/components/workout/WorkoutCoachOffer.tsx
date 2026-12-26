import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { SECONDARY_ON_CARD_EDGE } from "@/components/ui/buttonClasses";
import { IconButton } from "@/components/ui/IconButton";
import { cn } from "@/lib/utils";

/**
 * Asked in a workout's first rest, above the countdown, until it is
 * answered once: whether the coach should call the sets. A rest is when the
 * person has a hand free, and the end of this one is what they would hear.
 *
 * Not drawn where larger text leaves no room for it (a 320 px phone from 1.35x):
 * it hid the set list, then pushed Log set off the screen. The button in the
 * workout's header turns the coach on there.
 */
export default function WorkoutCoachOffer({
  onAccept,
  onDecline,
}: {
  onAccept: () => void;
  onDecline: () => void;
}) {
  return (
    <div className="@container">
      <div
        role="group"
        aria-label="Coach"
        className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 @max-[16em]:hidden"
      >
        <p className="min-w-[min(100%,9em)] flex-1 text-sm leading-snug text-foreground">
          <span className="font-semibold">Hear your next set</span>
          <span className="block text-xs text-muted-foreground">
            A coach calls it as your rest ends.
          </span>
        </p>
        <div className="ml-auto flex items-center">
          <Button
            variant="secondary"
            className={cn("whitespace-nowrap", SECONDARY_ON_CARD_EDGE)}
            onClick={onAccept}
          >
            Turn on
          </Button>
          <IconButton
            variant="ghost"
            aria-label="Not now"
            onClick={onDecline}
            icon={
              <X className="size-4 text-muted-foreground" aria-hidden="true" />
            }
          />
        </div>
      </div>
    </div>
  );
}
