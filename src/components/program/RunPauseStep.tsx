/**
 * "Something hurts" and "I'm ill" on the Adjust this week sheet (D2): the
 * question and its two answers, and, once one is saved, what the plan is
 * doing about it and "How is it?". The words are `src/lib/runPause.ts`'s,
 * which also says where the rules come from; this draws them and hands the
 * answer back to save.
 */
import { useState } from "react";
import { HeartPulse } from "lucide-react";
import Button from "@/components/ui/Button";
import { optionTile, PRESS_BUTTON } from "@/components/ui/buttonClasses";
import { OptionMark } from "@/components/ui/OptionMark";
import type { RunPauseChange } from "@/features/program/runPauseChange";
import {
  BONE_QUESTION,
  PAUSE_CHECK,
  PAUSE_REASONS,
  PAUSE_SAFETY,
  GET_HELP_NOW,
  boneQuestionDue,
  pauseQuestionDue,
  pauseReasonOf,
  pauseStatusOn,
  runsAreOff,
  type PauseReason,
  type RunPause,
  type RunPauseKind,
} from "@/lib/runPause";
import { cn } from "@/lib/utils";

/** The line that says when to get help now, over the answers: under them it
 *  sat behind the buttons on a small phone at large text. */
const HelpNow = () => <p className="text-xs text-foreground">{GET_HELP_NOW}</p>;

/** Who to see, and when: the rest of what stands wherever these are asked or
 *  answered (`PAUSE_SAFETY`). */
function SafetyLines({ reason }: { reason: PauseReason }) {
  return (
    <div className="space-y-2 border-t border-border/60 pt-3">
      {PAUSE_SAFETY[reason]
        .filter((line) => line !== GET_HELP_NOW)
        .map((line) => (
          <p key={line} className="text-xs text-foreground">
            {line}
          </p>
        ))}
    </div>
  );
}

/** The question and its answers, one picked and then saved. */
export function RunPauseAsk({
  reason,
  current,
  busy,
  onBack,
  onSave,
}: {
  reason: PauseReason;
  /** What the plan is already doing, when this is asked again. */
  current: RunPauseKind | null;
  busy: boolean;
  onBack: () => void;
  onSave: (kind: RunPauseKind) => void;
}) {
  const { label, note, question, answers } = PAUSE_REASONS[reason];
  const [picked, setPicked] = useState<RunPauseKind | null>(null);
  return (
    <>
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <HeartPulse className="size-4 text-running" aria-hidden="true" />
        {label}
      </div>
      <HelpNow />
      <p className="text-sm text-muted-foreground">{question}</p>
      {answers
        .filter((answer) => answer.kind !== current)
        .map((answer) => {
          const on = picked === answer.kind;
          return (
            <button
              key={answer.kind}
              type="button"
              aria-pressed={on}
              disabled={busy}
              onClick={() => setPicked(answer.kind)}
              className={cn(
                "flex w-full min-h-[56px] items-center gap-3 rounded-xl px-4 py-3 text-left disabled:opacity-50 disabled:pointer-events-none",
                PRESS_BUTTON,
                optionTile(on, "sheet")
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">
                  {answer.label}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {answer.result}
                </span>
              </span>
              <OptionMark picked={on} />
            </button>
          );
        })}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <SafetyLines reason={reason} />
      {/* Stays in view: at large text on a small phone the answers and the
          lines under them are taller than the sheet. It covers the sheet's
          own bottom padding. */}
      <div className="sticky -bottom-6 z-10 -mx-[16px] -mb-6 flex gap-2 border-t border-border/60 bg-background px-[16px] pb-6 pt-3">
        <Button variant="outline" fullWidth onClick={onBack} disabled={busy}>
          Back
        </Button>
        {picked && (
          <Button
            variant="sport"
            fullWidth
            loading={busy}
            aria-label="Change my runs"
            disabled={busy}
            onClick={() => onSave(picked)}
          >
            Change my runs
          </Button>
        )}
      </div>
    </>
  );
}

/** What the plan is doing about it now, and the ways on. */
export function RunPauseStatus({
  pause,
  todayKey,
  busy,
  takesBack = false,
  onChange,
  onWorse,
}: {
  pause: RunPause;
  /** Local "YYYY-MM-DD". */
  todayKey: string;
  busy: boolean;
  /** "Better" puts the week back as it was. */
  takesBack?: boolean;
  onChange: (change: RunPauseChange) => void;
  /** Ask the question again, with the answer that takes the runs off. */
  onWorse: () => void;
}) {
  const { title, body } = pauseStatusOn(pause, todayKey);
  const off = runsAreOff(pause);
  const asking = pauseQuestionDue(pause, todayKey);
  const cleared = pause.kind === "stopped" && pause.bone === true;
  // The question about a bone injury stands alone: "Better" beside it was a
  // way past it.
  const asksBone = boneQuestionDue(pause, todayKey);
  // Leaving the run and walk is asked once more.
  const [leaving, setLeaving] = useState(false);
  const row = (label: string, change: RunPauseChange, primary = false) => (
    <Button
      key={label}
      variant={primary ? "sport" : "outline"}
      fullWidth
      disabled={busy}
      onClick={() => onChange(change)}
    >
      {label}
    </Button>
  );
  return (
    <>
      <div className="rounded-xl bg-running/[0.08] px-4 py-3 space-y-1">
        <div className="flex items-center gap-2">
          <HeartPulse
            className="size-4 text-running shrink-0"
            aria-hidden="true"
          />
          <span className="text-sm font-semibold text-foreground">{title}</span>
        </div>
        <p className="text-xs text-foreground">
          {cleared ? BONE_QUESTION.wait : body}
        </p>
      </div>

      <HelpNow />

      {asksBone && (
        <div className="space-y-2 pt-1">
          <p className="text-sm font-semibold text-foreground">
            {BONE_QUESTION.question}
          </p>
          <div className="flex flex-wrap gap-2">
            {row(BONE_QUESTION.yes, { kind: "same", bone: true })}
            {row(BONE_QUESTION.no, { kind: "same", bone: false })}
          </div>
        </div>
      )}

      {asksBone ? null : pause.kind === "ladder" ? (
        leaving ? (
          <div className="space-y-2 pt-1">
            <p className="text-sm font-semibold text-foreground">
              {PAUSE_CHECK.ladderAsk}
            </p>
            {row(PAUSE_CHECK.ladderYes, { kind: "better" }, true)}
            <Button
              variant="outline"
              fullWidth
              disabled={busy}
              onClick={() => setLeaving(false)}
            >
              {PAUSE_CHECK.ladderNo}
            </Button>
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            {row(PAUSE_CHECK.ladderWorse, { kind: "pause", pause: "stopped" })}
            <Button
              variant="outline"
              fullWidth
              disabled={busy}
              onClick={() => setLeaving(true)}
            >
              {PAUSE_CHECK.ladderDone}
            </Button>
          </div>
        )
      ) : (
        <div className="space-y-2 pt-1">
          <p className="text-sm font-semibold text-foreground">
            {cleared ? BONE_QUESTION.cleared : PAUSE_CHECK.question}
          </p>
          {cleared ? (
            <>
              {row(
                BONE_QUESTION.start,
                { kind: "pause", pause: "ladder" },
                true
              )}
              {row(BONE_QUESTION.notYet, { kind: "same" })}
              <Button
                variant="ghost"
                fullWidth
                disabled={busy}
                onClick={() => onChange({ kind: "same", bone: false })}
              >
                {BONE_QUESTION.undo}
              </Button>
            </>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {takesBack
                  ? PAUSE_CHECK.takenBackResult
                  : PAUSE_CHECK.betterResult}
              </p>
              {row(PAUSE_CHECK.better, { kind: "better" }, true)}
            </>
          )}
          <div className="flex gap-2">
            {asking &&
              !cleared &&
              row(off ? PAUSE_CHECK.notYet : PAUSE_CHECK.same, {
                kind: "same",
              })}
            {!off && (
              <Button
                variant="outline"
                fullWidth
                disabled={busy}
                onClick={onWorse}
              >
                {PAUSE_CHECK.worse}
              </Button>
            )}
          </div>
        </div>
      )}
      <SafetyLines reason={pauseReasonOf(pause)} />
    </>
  );
}
