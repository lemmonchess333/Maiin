import { useState, type ReactNode } from "react";
import { ArrowRight, Check, Clock, SkipForward } from "lucide-react";
import AnswerRows, { type Answer } from "@/components/ui/AnswerRows";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Card } from "@/components/ui/Card";
import InlineNumerals from "@/components/ui/InlineNumerals";
import RouteShape from "@/components/run/RouteShape";
import RunTemplateIcon from "@/components/run/RunTemplateIcon";
import SessionShape from "@/components/run/SessionShape";
import { haptic } from "@/lib/haptic";
import type { CountQuestion } from "@/lib/plannedRun";
import type { RouteCoordinate } from "@/lib/routeSegments";
import { cn } from "@/lib/utils";

/** How long the tick is seen before the sheet goes. */
const TICK_MS = 450;

function Side({
  picture,
  kicker,
  name,
  detail,
  ran = false,
}: {
  picture: ReactNode;
  kicker: string;
  name: string;
  detail: string | null;
  /** What was run is lit; what was planned stands back. */
  ran?: boolean;
}) {
  return (
    /* With no room for the two side by side (large text) each is a row, its
       picture beside its words, and the arrow between them goes. */
    <div className="min-w-0 grow text-center @max-[14.5em]:flex @max-[14.5em]:w-full @max-[14.5em]:items-center @max-[14.5em]:gap-4 @max-[14.5em]:text-left">
      <span
        className={cn(
          "flex h-[64px] shrink-0 items-center justify-center @max-[14.5em]:w-[72px]",
          ran ? "text-running-strong" : "text-muted-foreground opacity-80"
        )}
      >
        {picture}
      </span>
      <div className="min-w-0">
        <p
          className={cn(
            "mt-1 text-xs",
            ran ? "text-running-strong" : "text-muted-foreground"
          )}
        >
          {kicker}
        </p>
        <p
          className={cn(
            "text-base leading-tight",
            ran ? "font-bold" : "font-medium text-muted-foreground"
          )}
        >
          {name}
        </p>
        {detail && (
          <p className={cn("mt-1 text-xs", !ran && "text-muted-foreground")}>
            <InlineNumerals>{detail}</InlineNumerals>
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Did that run count? (owner, 26 December 2026, DESIGN_DECISIONS §14bc)
 * A run the plan did not ask for leaves the planned one open, so the finish
 * asks once, after the save and any reward: what was planned beside what
 * was run, and three answers that each say what they do. The question was a
 * card of buttons half below the first screen, headed "Off-plan save".
 *
 * Closing it is Decide later. A change the plan would not take keeps the
 * sheet: its writer has said why (`declineWithReason`).
 */
export default function RunCountSheet({
  open,
  question,
  ran,
  onCount,
  onSkip,
  onLater,
  onDone,
}: {
  open: boolean;
  question: CountQuestion;
  ran: {
    name: string;
    detail: string;
    points: ReadonlyArray<Pick<RouteCoordinate, "lat" | "lon" | "breakBefore">>;
  };
  /** Each says whether the plan took the change. */
  onCount: () => Promise<boolean>;
  onSkip: () => Promise<boolean>;
  onLater: () => void;
  /** Counted or skipped, seen, and the sheet can go. */
  onDone: (answer: "completed" | "skipped") => void;
}) {
  const { planned, yes, no, later } = question;
  const [picked, setPicked] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const answers: Answer[] = yes
    ? [
        { id: "count", icon: Check, ...yes },
        { id: "skip", icon: SkipForward, ...no },
        { id: "later", icon: Clock, ...later },
      ]
    : // The race: only a run logged as the race ticks it off.
      [
        { id: "later", icon: Check, ...later },
        { id: "skip", icon: SkipForward, ...no },
      ];

  const pick = async (id: string) => {
    haptic("light");
    if (id === "later") {
      onLater();
      return;
    }
    setPicked(id);
    const took = await (id === "count" ? onCount() : onSkip());
    if (!took) {
      setPicked(null);
      return;
    }
    haptic("success");
    setDone(true);
    window.setTimeout(
      () => onDone(id === "count" ? "completed" : "skipped"),
      TICK_MS
    );
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        // A change on its way is not left behind by a swipe.
        if (!next && !picked) onLater();
      }}
      title={question.title}
      description="Your run is saved either way"
    >
      <div className="min-h-0 space-y-3 overflow-y-auto px-[16px] pb-6 pt-1">
        <Card tone="flat" size="compact" className="@container">
          <div className="flex items-center justify-center gap-2 @max-[14.5em]:flex-col">
            <Side
              picture={
                <SessionShape
                  bars={planned.bars}
                  className="h-[44px] w-auto max-w-full"
                />
              }
              kicker="Planned"
              name={planned.name}
              detail={planned.detail}
            />
            <ArrowRight
              aria-hidden="true"
              className="mb-14 size-[20px] shrink-0 text-muted-foreground @max-[14.5em]:hidden"
            />
            <Side
              ran
              picture={
                ran.points.length > 1 ? (
                  <RouteShape points={ran.points} className="size-[62px]" />
                ) : (
                  <RunTemplateIcon className="size-[40px]" />
                )
              }
              kicker="You ran"
              name={ran.name}
              detail={ran.detail}
            />
          </div>
        </Card>
        <AnswerRows
          label={question.title}
          answers={answers}
          picked={picked}
          done={done}
          onPick={(id) => void pick(id)}
        />
      </div>
    </BottomSheet>
  );
}
