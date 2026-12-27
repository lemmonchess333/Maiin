import type { ComponentType, SVGProps } from "react";
import { Check } from "lucide-react";
import { Card } from "@/components/ui/Card";
import TintedIcon from "@/components/ui/TintedIcon";
import { cn } from "@/lib/utils";

export interface Answer {
  id: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  /** What picking it does, in a few words. */
  sub: string;
  disabled?: boolean;
}

/**
 * One question's answers, a tap each, in one group (owner, 26 December
 * 2026, DESIGN_DECISIONS §14bc). They are drawn alike on purpose: a choice
 * about what is counted or who sees something is the person's, so none is
 * filled or pushed, and each says what it will do before it is tapped.
 *
 * The one tapped (`picked`) keeps its light while the others step back, and
 * turns to a tick once what it does is done (`done`).
 */
export default function AnswerRows({
  label,
  answers,
  picked,
  done = false,
  onPick,
}: {
  /** The question, for a screen reader. */
  label: string;
  answers: readonly Answer[];
  picked?: string | null;
  done?: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <Card tone="flat" padded={false} className="overflow-hidden">
      <ul aria-label={label}>
        {answers.map(({ id, icon, title, sub, disabled }) => {
          const mine = picked === id;
          const ticked = mine && done;
          return (
            <li key={id} className="group/answer">
              <button
                type="button"
                aria-labelledby={`answer-${id}`}
                aria-describedby={`answer-${id}-sub`}
                aria-busy={(mine && !done) || undefined}
                disabled={disabled}
                onClick={() => {
                  if (!picked) onPick(id);
                }}
                className={cn(
                  "answer-row flex w-full items-center gap-3 pl-[14px] text-left",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
                  (disabled || (picked && !mine)) && "opacity-40"
                )}
              >
                <TintedIcon
                  key={ticked ? "tick" : "icon"}
                  icon={ticked ? Check : icon}
                  tone={ticked ? "done" : "plain"}
                  className={ticked ? "tick-in" : undefined}
                />
                <span className="flex min-h-[62px] min-w-0 flex-1 flex-col justify-center border-b border-border py-2 pr-[14px] group-last/answer:border-b-0">
                  <span
                    id={`answer-${id}`}
                    className="text-base font-semibold leading-snug"
                  >
                    {title}
                  </span>
                  <span
                    id={`answer-${id}-sub`}
                    className="text-sm leading-snug text-muted-foreground"
                  >
                    {sub}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
