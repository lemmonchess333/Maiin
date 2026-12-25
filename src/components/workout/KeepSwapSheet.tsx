/**
 * The question Finish asks about today's swaps (Lift4 (11)): keep them in
 * the plan, or not. Kept, each takes the planned lift's place from the next
 * session, starting from today's sets; not kept, the plan keeps its lifts,
 * which today's sets say nothing about. Closing it without an answer saves
 * nothing, and Finish asks again.
 *
 * A swap made three sessions running is asked about on its own (`plan`,
 * `swapRuns.ts`): whether to change the plan, and what changes. "Keep my
 * plan" is remembered, and Finish stops asking about that swap.
 */
import SectionLabel from "@/components/ui/SectionLabel";
import { ChoiceSheet, type Choice } from "@/components/ui/ChoiceSheet";
import { SWAP_RUN, type SwapQuestion } from "@/features/program/swapRuns";

export interface SwapToKeep {
  /** The exercise done today. */
  today: string;
  /** The planned lift it stood in for. */
  planned: string;
}

interface KeepSwapSheetProps {
  open: boolean;
  /** Whether to change the plan for one swap made three sessions running,
   *  or the usual question about today's. */
  kind?: SwapQuestion["kind"];
  /** The session's name, where only this day's sessions swapped it. */
  onDay?: string;
  swaps: SwapToKeep[];
  onDecide: (keep: boolean) => Promise<void>;
  onClose: () => void;
}

export default function KeepSwapSheet({
  open,
  kind = "today",
  onDay,
  swaps,
  onDecide,
  onClose,
}: KeepSwapSheetProps) {
  const one = swaps.length === 1 ? swaps[0] : null;
  if (kind === "plan" && one) {
    const title = `Put ${one.today} in your plan?`;
    return (
      <ChoiceSheet
        open={open}
        onClose={onClose}
        title={title}
        description="Today’s swap"
        hideHeader
        choices={[
          {
            id: "change",
            label: "Change my plan",
            sublabel: `${one.today} takes the place of ${one.planned} from your next session, starting from today’s sets`,
            pendingLabel: "Saving…",
            variant: "primary",
            onSelect: () => onDecide(true),
          },
          {
            id: "keepPlan",
            label: "Keep my plan",
            sublabel: `${one.planned} stays, and you won’t be asked about this swap again`,
            pendingLabel: "Saving…",
            variant: "secondary",
            onSelect: () => onDecide(false),
          },
        ]}
        logTag="keepSwap"
      >
        <div>
          <SectionLabel>Today’s swap</SectionLabel>
          <p className="text-base font-semibold text-foreground mt-0.5">
            {title}
          </p>
        </div>
        <p className="text-sm text-muted-foreground">
          {`You’ve done it in place of ${one.planned} the last ${SWAP_RUN} times${onDay ? ` on ${onDay}` : ""}. Swapped for the day, it starts where you left it. In your plan, it moves up as you do.`}
        </p>
      </ChoiceSheet>
    );
  }
  const choices: Choice[] = [
    {
      id: "keep",
      label: one ? "Keep it in my plan" : "Keep them in my plan",
      sublabel: "From your next session, starting from today’s sets",
      pendingLabel: "Saving…",
      variant: "primary",
      onSelect: () => onDecide(true),
    },
    {
      id: "today",
      label: "Just for today",
      sublabel: one
        ? `Your plan keeps ${one.planned}`
        : "Your plan keeps its lifts",
      pendingLabel: "Saving…",
      variant: "secondary",
      onSelect: () => onDecide(false),
    },
  ];
  return (
    <ChoiceSheet
      open={open}
      onClose={onClose}
      title={
        one ? `Keep ${one.today} in your plan?` : "Keep these in your plan?"
      }
      description="Today’s swaps"
      hideHeader
      choices={choices}
      logTag="keepSwap"
    >
      <div>
        <SectionLabel>{one ? "Today’s swap" : "Today’s swaps"}</SectionLabel>
        <p className="text-base font-semibold text-foreground mt-0.5">
          {one ? `Keep ${one.today} in your plan?` : "Keep these in your plan?"}
        </p>
      </div>
      {one ? (
        <p className="text-sm text-muted-foreground">
          {`It would take the place of ${one.planned} from your next session.`}
        </p>
      ) : (
        <ul className="text-sm text-muted-foreground space-y-1">
          {swaps.map((swap) => (
            <li key={`${swap.today}-${swap.planned}`}>
              {`${swap.today} in place of ${swap.planned}`}
            </li>
          ))}
        </ul>
      )}
    </ChoiceSheet>
  );
}
