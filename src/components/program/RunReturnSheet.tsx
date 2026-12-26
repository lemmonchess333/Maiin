/**
 * The free runner's welcome back, offered from two weeks away
 * (`runReturnFrom`, the running half of the one return check), and a plan
 * with no race date's, whose own first run back it starts. A race plan's welcome back is the fell-behind sheet
 * in its welcome-back register, which can rebuild the plan; free running
 * has no plan to change, so this offers the one thing that helps, an easy
 * first run, and nothing else.
 *
 * Its register is `LiftReturnSheet`'s: the gap as a fact with no verdict
 * on it, no count of missed runs, no streak, nothing about what was lost.
 * The running coral is the sheet's identity, as on `FellBehindSheet`.
 */
import { useEffect, useRef } from "react";
import { RunIcon } from "@/components/icons/TroposIcons";
import SectionLabel from "@/components/ui/SectionLabel";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { ChoiceSheet, type Choice } from "@/components/ui/ChoiceSheet";
import { unlockSpeech } from "@/lib/speechUnlock";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  RETURN_RUN_TEMPLATE_ID,
  returnGap,
} from "@/features/program/runReturn";
import {
  track as trackLifecycleEvent,
  type ReturnChoice,
} from "@/lib/lifecycleAnalytics";

/** The easy run's length, read from the run the button starts, so the
 *  sheet cannot describe one run and start another. */
const minutesOf = (templateId: string) =>
  RUN_TEMPLATES.find((t) => t.id === templateId)?.estimatedDuration ?? 20;

interface RunReturnSheetProps {
  open: boolean;
  /** Close without starting anything. Persists, so this absence is not
   *  raised again. */
  onClose: () => void;
  /** Open the Run page on the easy run, starting as it opens. */
  onEasyRun: () => void;
  /** Whole days since the last run that counts. */
  daysAway: number;
  /** The run the button starts: the plan's own first run back, where the
   *  person has a plan with no race date, else the short easy run. */
  templateId?: string;
}

export default function RunReturnSheet({
  open,
  onClose,
  onEasyRun,
  daysAway,
  templateId = RETURN_RUN_TEMPLATE_ID,
}: RunReturnSheetProps) {
  // Reported at most once per opening, and re-armed per opening, as the
  // lift sheet does: the close that follows a choice would otherwise land a
  // second answer on top of the real one.
  const choiceReported = useRef(false);
  useEffect(() => {
    if (open) choiceReported.current = false;
  }, [open]);
  const reportChoice = (choice: ReturnChoice) => {
    if (choiceReported.current) return;
    choiceReported.current = true;
    trackLifecycleEvent("return_choice", {
      returnSurface: "run-return",
      choice,
    });
  };

  // The sheet closes itself once a choice resolves (`ChoiceSheet`).
  const choices: Choice[] = [
    {
      id: "easy-run",
      label: "Start with an easy run",
      variant: "sport",
      onSelect: async () => {
        // The run starts as the Run page opens, so its voice cues are
        // unlocked here, inside the tap, as the run card's Start does.
        unlockSpeech();
        reportChoice("easy_run");
        onEasyRun();
      },
    },
    {
      id: "skip",
      label: "Not now",
      variant: "ghost",
      onSelect: async () => {
        reportChoice("skip");
      },
    },
  ];

  return (
    <ChoiceSheet
      open={open}
      onClose={() => {
        reportChoice("dismissed");
        onClose();
      }}
      title="Welcome back"
      description="Start again with an easy run"
      hideHeader
      choices={choices}
      logTag="runReturn"
    >
      <div className="flex items-start gap-2.5">
        <RunIcon
          className="mt-0.5 size-5 shrink-0 text-running"
          aria-hidden="true"
        />
        <div>
          <SectionLabel>Welcome back</SectionLabel>
          <p className="text-base font-semibold text-foreground mt-0.5 text-pretty">
            <InlineNumerals>
              {`It’s been ${returnGap(daysAway)} since your last run`}
            </InlineNumerals>
          </p>
        </div>
      </div>

      <p className="text-sm text-muted-foreground text-pretty">
        <InlineNumerals>
          {templateId === RETURN_RUN_TEMPLATE_ID
            ? `A short, easy run is a good way back in: ${minutesOf(templateId)} minutes at a pace you could talk at.`
            : `Your plan starts you back easy: ${minutesOf(templateId)} minutes at a pace you could talk at.`}
        </InlineNumerals>
      </p>
    </ChoiceSheet>
  );
}
