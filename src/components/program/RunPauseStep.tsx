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
import type { RunPauseChange } from "@/features/program/runPauseChange";
import {
  BONE_QUESTION,
  PAUSE_CHECK,
  PAUSE_REASONS,
  PAUSE_SAFETY,
  PAUSE_STATUS,
  boneQuestionDue,
  pauseQuestionDue,
  runsAreOff,
  type PauseReason,
  type RunPause,
  type RunPauseKind,
} from "@/lib/runPause";
import { cn } from "@/lib/utils";

/** The two lines that stand wherever these are asked or answered. */
function SafetyLines() {
  return (
    <div className="space-y-2 border-t border-border/60 pt-3">
      {PAUSE_SAFETY.map((line) => (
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
  const { label, question, answers } = PAUSE_REASONS[reason];
  const [picked, setPicked] = useState<RunPauseKind | null>(null);
  return (
    <>
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <HeartPulse className="size-4 text-running" aria-hidden="true" />
        {label}
      </div>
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
                "w-full min-h-[56px] rounded-xl bg-muted px-4 py-3 text-left active:scale-[0.97] transition-transform disabled:opacity-50 disabled:pointer-events-none",
                on ? "ring-2 ring-inset ring-running" : "chip-edge"
              )}
            >
              <span className="block text-sm font-semibold text-foreground">
                {answer.label}
              </span>
              <span className="block text-xs text-muted-foreground">
                {answer.result}
              </span>
            </button>
          );
        })}
      <SafetyLines />
      <div className="flex gap-2 pt-1">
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
  onChange,
  onWorse,
}: {
  pause: RunPause;
  /** Local "YYYY-MM-DD". */
  todayKey: string;
  busy: boolean;
  onChange: (change: RunPauseChange) => void;
  /** Ask the question again, with the answer that takes the runs off. */
  onWorse: () => void;
}) {
  const { title, body } = PAUSE_STATUS[pause.kind];
  const off = runsAreOff(pause);
  const asking = pauseQuestionDue(pause, todayKey);
  const cleared = pause.kind === "stopped" && pause.bone === true;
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

      {boneQuestionDue(pause, todayKey) && (
        <div className="space-y-2 pt-1">
          <p className="text-sm font-semibold text-foreground">
            {BONE_QUESTION.question}
          </p>
          <div className="flex gap-2">
            {row(BONE_QUESTION.yes, { kind: "same", bone: true })}
            {row(BONE_QUESTION.no, { kind: "same", bone: false })}
          </div>
        </div>
      )}

      {pause.kind === "ladder" ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {row(PAUSE_CHECK.ladderWorse, { kind: "pause", pause: "stopped" })}
          {row(PAUSE_CHECK.ladderDone, { kind: "better" })}
        </div>
      ) : (
        <div className="space-y-2 pt-1">
          <p className="text-sm font-semibold text-foreground">
            {PAUSE_CHECK.question}
          </p>
          {cleared ? (
            row(BONE_QUESTION.start, { kind: "pause", pause: "ladder" }, true)
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {PAUSE_CHECK.betterResult}
              </p>
              {row(PAUSE_CHECK.better, { kind: "better" }, true)}
            </>
          )}
          <div className="flex gap-2">
            {asking &&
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
      <SafetyLines />
    </>
  );
}
