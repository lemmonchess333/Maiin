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
 * The same welcome photograph heads both paths through `RunReturnFrame`.
 */
import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import RunReturnFrame from "./RunReturnFrame";
import InlineNumerals from "@/components/ui/InlineNumerals";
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
  firstName?: string;
  lastRunTemplateId?: string;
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
  firstName,
  lastRunTemplateId,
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

  const [saving, setSaving] = useState<ReturnStage | null>(null);
  const [failed, setFailed] = useState(false);
  const pickUp = async (choice: ReturnStage) => {
    if (saving) return;
    setSaving(choice);
    setFailed(false);
    try {
      if ((await returnToStage(choice, daysAway)).status !== "applied") {
        setFailed(true);
        return;
      }
      reportChoice(choice === "back" ? "stages_back" : "left_off");
      setAnswered(true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(null);
    }
  };
  const skip = (
    <Button
      variant="ghost"
      fullWidth
      disabled={!!saving}
      onClick={() => {
        reportChoice("skip");
        onClose();
      }}
    >
      Not now
    </Button>
  );

  return (
    <RunReturnFrame
      open={open}
      onClose={() => {
        reportChoice("dismissed");
        onClose();
      }}
      firstName={firstName}
      lastRunTemplateId={lastRunTemplateId}
      daysAway={daysAway}
      saving={!!saving}
      description={
        question ? "Where to pick up your plan" : "Start again with an easy run"
      }
      footer={
        !question && (
          <>
            <Button
              variant="neutral"
              fullWidth
              size="lg"
              onClick={() => {
                // Unlock voice only on the tap that actually starts the run.
                unlockSpeech();
                reportChoice("easy_run");
                onStart(run);
                onClose();
              }}
            >
              {walks ? `Start ${name}` : "Start with an easy run"}
            </Button>
            {skip}
          </>
        )
      }
    >
      {question ? (
        <>
          <p className="text-base text-pretty">
            Where do you want to pick up? Going back a little first is the
            gentler way in.
          </p>
          {(["back", "left-off"] as const).map((choice) => {
            const back = choice === "back";
            const session = templateOf(
              (back ? question.back : question.leftOff).templateId
            );
            const label = !back
              ? "Where I left off"
              : question.leftOff.stage - question.back.stage === 1
                ? "Start a stage back"
                : "Start a few stages back";
            return (
              <Button
                key={choice}
                variant={back ? "neutral" : "secondary"}
                fullWidth
                size="lg"
                disabled={!!saving}
                onClick={() => void pickUp(choice)}
              >
                {saving === choice ? (
                  "Saving…"
                ) : (
                  <span>
                    <span className="block">{label}</span>
                    <span className="block text-sm font-normal">
                      {session && runTemplateName(session.name, unit)}
                    </span>
                  </span>
                )}
              </Button>
            );
          })}
          {failed && <p role="alert">Couldn’t save your choice. Try again.</p>}
          {skip}
        </>
      ) : (
        <p className="text-sm text-muted-foreground text-pretty">
          <InlineNumerals>
            {walks && template
              ? `Pick up with ${name}. ${runSessionAbout(template).what}`
              : run.planned
                ? `Your plan starts you back easy: ${template?.estimatedDuration ?? 20} minutes at a pace you could talk at.`
                : `A short, easy run is a good way back in: ${template?.estimatedDuration ?? 20} minutes at a pace you could talk at.`}
          </InlineNumerals>
        </p>
      )}
    </RunReturnFrame>
  );
}
