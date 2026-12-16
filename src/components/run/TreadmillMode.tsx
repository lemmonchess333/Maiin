// The display register's wide italic cut, as FinishHero loads it.
import "@fontsource-variable/archivo/wdth-italic.css";
import { useState, type ReactNode } from "react";
import { Pause, Play } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { RunControlButton } from "@/components/ui/RunControlButton";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { distanceIn, distanceUnitLabel } from "@/lib/distanceUnits";
import {
  manualDistanceMetres,
  type ManualDistanceDraft,
} from "@/lib/manualDistanceDraft";
import { THEME } from "@/lib/theme";
import { haptic } from "@/lib/haptic";

interface TreadmillModeProps {
  elapsed: number;
  formatTime: (s: number) => string;
  onSave: (distance: number) => void;
  onDiscard: () => void;
  distanceDraft: ManualDistanceDraft | null;
  onDistanceDraftChange: (draft: ManualDistanceDraft) => void;
  sessionGuidance?: ReactNode;
  isPaused?: boolean;
  onPause?: () => void;
  onResume?: () => void;
  /* The same component renders for both a treadmill run (the setup's
     "On a treadmill" switch, `place: 'treadmill'`, whatever the run's
     type, Pgm8) and `activityType: 'manual'` (GPS never locked outdoors
     and the user chose "Track without GPS").
     Branch only the user-visible copy — the input id stays
     `treadmill-distance` to keep accessibility selectors stable. */
  mode?: "treadmill" | "manual";
}

export default function TreadmillMode({
  elapsed,
  formatTime,
  onSave,
  onDiscard,
  distanceDraft,
  onDistanceDraftChange,
  sessionGuidance,
  isPaused = false,
  onPause,
  onResume,
  mode = "treadmill",
}: TreadmillModeProps) {
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const preferredUnit = useDistanceUnit();
  const distance = distanceDraft?.raw ?? "";
  // Never reinterpret nonempty restored text under a changed preference.
  const unit = distance ? distanceDraft!.unit : preferredUnit;
  const unitLabel = distanceUnitLabel(unit);
  const distanceMetres = manualDistanceMetres(distance, unit);
  // Same physical bounds as the summary's EditDistance. Offer hundredths
  // inside those bounds, independent of the runner's display preference.
  const minimum = Math.ceil(distanceIn(50, unit) * 100) / 100;
  const maximum = Math.floor(distanceIn(100000, unit) * 100) / 100;
  const distanceValid = distanceMetres !== null;

  /* Mode-aware copy. Treadmill users read distance off the
     machine display; manual users (GPS-fallback "Track without
     GPS" path) recall distance covered themselves. The wording
     differs because the source differs — keeping treadmill copy
     in manual mode (or vice versa) reads wrong even when the
     underlying input is identical. The helper text below the
     input nudges the user toward the right action without making
     it feel like a tutorial. */
  const title = mode === "manual" ? "Manual run" : "Treadmill run";
  const saveLabel =
    mode === "manual" ? "Save manual run" : "Save treadmill run";
  const distanceLabel =
    mode === "manual" ? "Distance covered" : "Distance from treadmill";
  const helperCopy =
    mode === "manual"
      ? "Record time now, then enter distance covered."
      : "Enter the distance shown on the treadmill.";

  /* Confirm only when there's data at stake. A long timer running but
     no distance entered still counts (the elapsed time is the user's
     work). A typed distance even with elapsed under 30s also counts.
     Below both thresholds — fresh entry, accidental tap — discard
     immediately so the user isn't gated by a redundant confirm. */
  const hasDataAtStake = elapsed >= 30 || distance.trim() !== "";
  const saveDisabled = !distanceValid;
  // DESIGN_GUIDE §14x: one filled button on a mid-session screen. Once a
  // valid distance is entered, Save takes the coral fill and Resume steps
  // back to the translucent puck so two filled actions never compete.
  const resumeLeads = isPaused && !distanceValid;
  const handleDiscardClick = () => {
    if (hasDataAtStake) {
      haptic("warning");
      setShowDiscardConfirm(true);
    } else {
      haptic("medium");
      onDiscard();
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-var(--safe-top)-var(--safe-bottom)-3rem)] w-full max-w-lg flex-col justify-between gap-6 px-4 py-6 pb-[calc(1.5rem+var(--safe-bottom))]">
      <div className="flex flex-1 flex-col items-center justify-center gap-5 py-4 text-center">
        <div className="space-y-2">
          <div className="flex items-center justify-center gap-2">
            <p className="text-xs font-medium text-white/60">{title}</p>
            {isPaused ? (
              <span className="rounded-full bg-white/12 px-2.5 py-0.5 text-micro font-semibold text-white/90">
                Paused
              </span>
            ) : null}
          </div>
          <p
            data-mid-session-figure
            className="ds-display-figure text-white"
            role="timer"
            aria-label="Elapsed time"
          >
            {formatTime(elapsed)}
          </p>
        </div>

        {sessionGuidance ? (
          <div className="w-full">{sessionGuidance}</div>
        ) : null}

        {onPause && onResume && (
          <div className="flex justify-center pt-1">
            <RunControlButton
              size="lg"
              variant={resumeLeads ? "primary" : "neutral"}
              aria-label={isPaused ? "Resume run" : "Pause run"}
              label={isPaused ? "Resume" : "Pause"}
              icon={
                isPaused ? (
                  <Play className="size-7 text-white" aria-hidden="true" />
                ) : (
                  <Pause className="size-7 text-white" aria-hidden="true" />
                )
              }
              onClick={isPaused ? onResume : onPause}
            />
          </div>
        )}
      </div>

      <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.06] p-4">
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="treadmill-distance"
              className="text-sm font-medium text-white/80"
            >
              {distanceLabel}
            </label>
            <span
              id="treadmill-distance-unit"
              className="text-xs font-semibold text-white/60"
            >
              {unitLabel}
            </span>
          </div>
          <input
            id="treadmill-distance"
            type="text"
            inputMode="decimal"
            value={distance}
            onChange={(e) =>
              onDistanceDraftChange({ version: 1, raw: e.target.value, unit })
            }
            placeholder="0.00"
            aria-describedby="treadmill-distance-help treadmill-distance-unit"
            aria-invalid={distance !== "" && !distanceValid ? true : undefined}
            /* min-w-0: keeps the field shrink-safe inside narrow viewports. */
            className="w-full min-w-0 rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-center font-figure text-2xl tabular-nums text-white placeholder:text-white/30 focus-visible:border-white/50 focus-visible:outline-none"
          />
          {/* Inline validation: empty input shows the helper copy
              (so the user knows what to do); below-floor input shows
              the validation copy (so they know what to fix). */}
          {distance && !distanceValid ? (
            <p id="treadmill-distance-help" className="text-xs text-white/70">
              Distance must be between {minimum} {unitLabel} and {maximum}{" "}
              {unitLabel}.
            </p>
          ) : (
            <p id="treadmill-distance-help" className="text-xs text-white/65">
              {helperCopy}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Button
            variant="sport"
            size="lg"
            fullWidth
            onClick={() => {
              if (distanceMetres !== null) {
                haptic("finish");
                onSave(distanceMetres);
              }
            }}
            disabled={saveDisabled}
            className="disabled:opacity-100 disabled:bg-white/12 disabled:text-white/45"
          >
            {saveLabel}
          </Button>
          <Button
            variant="ghost"
            fullWidth
            onClick={handleDiscardClick}
            /* Fixed destructive red for the same always-dark reason —
               THEME.swipe.destructive is the one fixed destructive value
               in the palette (≈5.4:1 on this ground; the old red-400 was
               raw Tailwind palette, and a theme-aware token would hand
               light-mode users the dark-red light step on black). */
            className="hover:bg-white/10"
            style={{ color: THEME.swipe.destructive }}
          >
            Discard
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={showDiscardConfirm}
        title="Discard this run?"
        description="This can’t be undone."
        confirmLabel="Discard"
        destructive
        tone="dark"
        onConfirm={() => {
          haptic("heavy");
          setShowDiscardConfirm(false);
          onDiscard();
        }}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    </div>
  );
}
