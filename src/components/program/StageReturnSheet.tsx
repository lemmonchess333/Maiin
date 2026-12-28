/**
 * The runner's welcome back where there is no race ahead, offered from two
 * weeks away (`runReturnFrom`, the running half of the one return check). A
 * race plan's is the fell-behind sheet in its welcome-back register, which
 * can rebuild the plan. This starts one easy first run: the plan's own next
 * session where that is an easy one (E2: it was 20 minutes without a walk
 * for everybody, someone on 90 second runs among them), else the short easy
 * run.
 *
 * Three weeks or more away, someone on a ladder of stages is asked first
 * where to pick up (`returnQuestion`): a few stages back, or where they left
 * off. The plan had stepped back by itself and said nothing.
 *
 * Its register is `LiftReturnSheet`'s: the gap as a fact with no verdict
 * on it, no count of missed runs, no streak, nothing about what was lost.
 * The running coral is the sheet's identity, as on `FellBehindSheet`.
 */
import { useEffect, useRef, useState } from "react";
import { RunIcon } from "@/components/icons/TroposIcons";
import SectionLabel from "@/components/ui/SectionLabel";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { ChoiceSheet, type Choice } from "@/components/ui/ChoiceSheet";
import { unlockSpeech } from "@/lib/speechUnlock";
import type { UserProfile } from "@/lib/auth";
import { runTemplateName } from "@/lib/runLabels";
import { runSessionAbout } from "@/lib/runSessionAbout";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { isRunWalkTemplateId, RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  returnQuestion,
  returnRun,
  type ReturnRun,
  type ReturnStage,
} from "@/features/program/ladderChoice";
import type { ProgramOutcome } from "@/features/program/programOutcome";
import type { ProgramState } from "@/features/program/programTypes";
import { returnGap } from "@/features/program/runReturn";
import {
  track as trackLifecycleEvent,
  type ReturnChoice,
} from "@/lib/lifecycleAnalytics";

const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id);

export interface StageReturnProps {
  open: boolean;
  /** Close without starting anything. Persists, so this absence is not
   *  raised again. */
  onClose: () => void;
  /** Open the Run page on the run, starting as it opens. */
  onStart: (run: ReturnRun) => void;
  /** Whole days since the last run that counts. */
  daysAway: number;
  profile: UserProfile | null;
  programState: ProgramState | null;
  todayKey: string;
  /** E2: write the stage chosen. A refusal is said by the writer. */
  returnToStage: (
    choice: ReturnStage,
    daysAway: number
  ) => Promise<ProgramOutcome>;
}

export default function StageReturnSheet({
  open,
  onClose,
  onStart,
  daysAway,
  profile,
  programState,
  todayKey,
  returnToStage,
}: StageReturnProps) {
  const unit = useDistanceUnit();
  // Answered, the sheet goes on to the run, whatever the plan reads next.
  const [answered, setAnswered] = useState(false);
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

  const question = answered
    ? null
    : returnQuestion(programState, profile, todayKey, daysAway);
  const run = returnRun(programState, profile, todayKey);
  const template = templateOf(run.templateId);
  const name = template ? runTemplateName(template.name, unit) : "";
  const walks = run.planned && isRunWalkTemplateId(run.templateId);

  const pickUp = async (choice: ReturnStage) => {
    if ((await returnToStage(choice, daysAway)).status !== "applied")
      throw new Error("The stage wasn’t changed");
    reportChoice(choice === "back" ? "stages_back" : "left_off");
    setAnswered(true);
  };

  const notNow: Choice = {
    id: "skip",
    label: "Not now",
    variant: "ghost",
    onSelect: async () => {
      reportChoice("skip");
    },
  };
  // The sheet closes itself once a choice resolves (`ChoiceSheet`), unless
  // the choice leads to the run.
  const choices: Choice[] = question
    ? [
        {
          id: "back",
          label:
            question.leftOff.stage - question.back.stage === 1
              ? "Start a stage back"
              : "Start a few stages back",
          sublabel: templateOf(question.back.templateId)?.name,
          pendingLabel: "Saving…",
          variant: "sport",
          staysOpen: true,
          onSelect: () => pickUp("back"),
        },
        {
          id: "left-off",
          label: "Where I left off",
          sublabel: templateOf(question.leftOff.templateId)?.name,
          pendingLabel: "Saving…",
          variant: "secondary",
          staysOpen: true,
          onSelect: () => pickUp("left-off"),
        },
        notNow,
      ]
    : [
        {
          id: "easy-run",
          label: walks ? `Start ${name}` : "Start with an easy run",
          variant: "sport",
          onSelect: async () => {
            // The run starts as the Run page opens, so its voice cues are
            // unlocked here, inside the tap, as the run card's Start does.
            unlockSpeech();
            reportChoice("easy_run");
            onStart(run);
          },
        },
        notNow,
      ];

  const body = question
    ? "Where do you want to pick up? Going back a little first is the gentler way in."
    : walks && template
      ? `Pick up with ${name}. ${runSessionAbout(template).what}`
      : run.planned
        ? `Your plan starts you back easy: ${template?.estimatedDuration ?? 20} minutes at a pace you could talk at.`
        : `A short, easy run is a good way back in: ${template?.estimatedDuration ?? 20} minutes at a pace you could talk at.`;

  return (
    <ChoiceSheet
      open={open}
      onClose={() => {
        reportChoice("dismissed");
        onClose();
      }}
      title="Welcome back"
      description={
        question ? "Where to pick up your plan" : "Start again with an easy run"
      }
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
        <InlineNumerals>{body}</InlineNumerals>
      </p>
    </ChoiceSheet>
  );
}
