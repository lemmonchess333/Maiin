/**
 * The one card that waits for the person: reminders the phone is holding
 * back, runs that cannot reach Apple Health. It says what is waiting, that
 * it is safe, why, and what to tap, and it is there only while that is true
 * (owner, 26 December 2026, DESIGN_DECISIONS §14ba).
 *
 * `state` is the caller's own fact, read again whenever it changes:
 *   waiting  the card, with its soft amber light
 *   done     what was waiting came right while the card was on screen: a
 *            green tick, one success haptic, then it folds away
 *   none     nothing to say
 * `done` with no card before it shows nothing: a page opened on a phone
 * where all is well has no news.
 *
 * It brings its own space with it, so the page closes up behind it in one
 * movement instead of jumping by a gap once it has gone.
 */
import {
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";
import { Check } from "lucide-react";
import { cardClasses } from "@/components/ui/cardClasses";
import { Collapse } from "@/components/ui/Collapse";
import FollowHeight from "@/components/ui/FollowHeight";
import TintedIcon from "@/components/ui/TintedIcon";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

export type AttentionState = "waiting" | "done" | "none";

/** Long enough to read two short lines. */
const DONE_MS = 2400;

export interface AttentionCardProps {
  state: AttentionState;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  /** Under the title: that what is waiting is safe. */
  detail: ReactNode;
  /** Why, and the way out of it. */
  children?: ReactNode;
  /** Buttons, the one that helps first. They share a row while they fit. */
  actions?: ReactNode;
  /** The same two lines, once it has come right. */
  doneTitle: string;
  doneDetail: ReactNode;
}

export default function AttentionCard({
  state,
  icon,
  title,
  detail,
  children,
  actions,
  doneTitle,
  doneDetail,
}: AttentionCardProps) {
  const [seen, setSeen] = useState(state);
  const [shown, setShown] = useState<AttentionState>(
    state === "waiting" ? "waiting" : "none"
  );
  if (state !== seen) {
    setSeen(state);
    setShown(
      state === "waiting"
        ? "waiting"
        : state === "done" && seen === "waiting"
          ? "done"
          : "none"
    );
  }
  useEffect(() => {
    if (shown !== "done") return;
    haptic("success");
    const timer = setTimeout(() => setShown("none"), DONE_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  const done = shown === "done";
  return (
    /* 24px, the gap between two groups of a Settings page (`space-y-6`),
       given back so that with nothing shown the page starts where it would
       have. Above, not below: `space-y` sets the margin below. A flow
       root, so that while it is empty its two margins do not fold into the
       page title's own. */
    <div className="-mt-6 flow-root">
      {/* 16 under the page's title: the card is what the page says first. */}
      <Collapse open={shown !== "none"} className="pt-4">
        {() => (
          <div
            role="status"
            className={cardClasses({
              tone: "flat",
              className: "relative overflow-hidden",
            })}
          >
            <span
              aria-hidden="true"
              className={cn(
                "card-light card-light-waiting absolute inset-0 motion-safe:transition-opacity motion-safe:duration-300",
                done && "opacity-0"
              )}
            />
            <FollowHeight className="relative">
              {/* The disc gives its line to the words once they are larger
                  than the card can hold beside it. */}
              <div className="@container">
                <div className="flex items-center gap-3 @max-[13em]:flex-wrap">
                  <TintedIcon
                    key={done ? "done" : "waiting"}
                    icon={done ? Check : icon}
                    tone={done ? "done" : "waiting"}
                    size="lead"
                    className={done ? "tick-in" : undefined}
                  />
                  <div className="min-w-0 flex-1 @max-[13em]:basis-full">
                    <p className="text-h3 font-bold">
                      {done ? doneTitle : title}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {done ? doneDetail : detail}
                    </p>
                  </div>
                </div>
              </div>
              {!done && children && (
                <div className="mt-3 text-sm text-pretty">{children}</div>
              )}
              {!done && actions && (
                <div className="mt-4 flex flex-wrap gap-2 [&>*]:min-w-fit [&>*]:flex-1">
                  {actions}
                </div>
              )}
            </FollowHeight>
          </div>
        )}
      </Collapse>
    </div>
  );
}
