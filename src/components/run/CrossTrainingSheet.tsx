import { useMemo, useState } from "react";
import { Activity, Bike, Flame, Trash2, Waves } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SectionLabel from "@/components/ui/SectionLabel";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { localDateString } from "@/lib/dateHelpers";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import {
  distanceToMetres,
  distanceUnitLabel,
} from "@/lib/distanceUnits";
import { distanceLabel } from "@/lib/runLabels";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import {
  CROSS_TRAINING_SPORTS,
  CROSS_TRAINING_SPORT_META,
  crossTrainingLoadAU,
  crossTrainingRunEquivMin,
  estimateCrossTrainingCalories,
  useCrossTrainingSessions,
  type CrossTrainingEffort,
  type CrossTrainingSport,
} from "@/lib/crossTraining";

export interface CrossTrainingSheetProps {
  open: boolean;
  onClose: () => void;
  uid: string | null | undefined;
  weightKg?: number | null;
  defaultDateKey?: string;
}

const DURATION_PRESETS = [20, 30, 45, 60] as const;

const EFFORT_OPTIONS: { value: CrossTrainingEffort; label: string }[] = [
  { value: "easy", label: "Easy" },
  { value: "moderate", label: "Moderate" },
  { value: "hard", label: "Hard" },
];

export default function CrossTrainingSheet({
  open,
  onClose,
  uid,
  weightKg = null,
  defaultDateKey,
}: CrossTrainingSheetProps) {
  const unit = useDistanceUnit();
  const { sessions, add, remove } = useCrossTrainingSessions(uid);
  const [sport, setSport] = useState<CrossTrainingSport>("bike");
  const [durationText, setDurationText] = useState<string>("45");
  const [effort, setEffort] = useState<CrossTrainingEffort>("easy");
  const [distanceText, setDistanceText] = useState("");
  const [avgHrText, setAvgHrText] = useState("");
  const [note, setNote] = useState("");
  const dateKey = defaultDateKey ?? localDateString(new Date());

  const parsedDuration = Number(durationText.trim());
  const durationMin =
    durationText.trim() !== "" &&
    Number.isFinite(parsedDuration) &&
    parsedDuration >= 1
      ? Math.min(600, Math.round(parsedDuration))
      : 0;

  const sportMeta = CROSS_TRAINING_SPORT_META[sport];

  const preview = useMemo(() => {
    const sample = { sport, durationMin, effort };
    return {
      loadAU: crossTrainingLoadAU(sample),
      runEquivMin: crossTrainingRunEquivMin(sample),
      calories: estimateCrossTrainingCalories(sample, weightKg),
    };
  }, [sport, durationMin, effort, weightKg]);

  const handleLog = () => {
    if (!Number.isFinite(durationMin) || durationMin < 1) return;
    const rawDist = Number(distanceText.trim().replace(",", "."));
    let distanceM: number | undefined;
    if (distanceText.trim() && Number.isFinite(rawDist) && rawDist > 0) {
      distanceM =
        sportMeta.distanceUnit === "m"
          ? Math.round(rawDist)
          : Math.round(distanceToMetres(rawDist, unit));
    }
    const rawHr = Number(avgHrText);
    const avgHr =
      avgHrText.trim() && Number.isFinite(rawHr) && rawHr >= 40 && rawHr <= 230
        ? Math.round(rawHr)
        : undefined;

    const created = add({
      date: dateKey,
      sport,
      durationMin,
      effort,
      distanceM,
      avgHr,
      note: note.trim() || undefined,
    });
    if (!created) return;

    haptic("light");
    toast.success(`Logged ${sportMeta.label} (${durationMin} min)`, {
      id: "cross-training-logged",
    });
    setDistanceText("");
    setAvgHrText("");
    setNote("");
  };

  const distanceFieldLabel =
    sportMeta.distanceUnit === "m"
      ? "Distance (m, optional)"
      : `Distance (${distanceUnitLabel(unit)}, optional)`;

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Cross-training cardio"
      description="Counts toward your aerobic fitness trend without inflating running distance or shoe wear."
      maxHeight="max-h-[90dvh]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Sport selector */}
        <section aria-label="Cross-training sport" className="space-y-2">
          <SectionLabel>Modality</SectionLabel>
          <div className="grid grid-cols-2 gap-2">
            {CROSS_TRAINING_SPORTS.map((id) => {
              const meta = CROSS_TRAINING_SPORT_META[id];
              const active = sport === id;
              const Icon =
                id === "bike" ? Bike : id === "swim" ? Waves : Activity;
              return (
                <Button
                  key={id}
                  variant="outline"
                  aria-pressed={active}
                  onClick={() => {
                    haptic("light");
                    setSport(id);
                    setDistanceText("");
                  }}
                  className={cn(
                    "h-auto justify-start gap-2.5 rounded-xl px-3 py-2.5 text-left font-normal",
                    active
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border/60 text-foreground"
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      "size-4 shrink-0",
                      active ? "text-running" : "text-muted-foreground"
                    )}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">
                      {meta.shortLabel}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {meta.impactLabel}
                    </span>
                  </span>
                </Button>
              );
            })}
          </div>
        </section>

        {/* Duration */}
        <section aria-label="Session duration" className="space-y-2">
          <SectionLabel>Duration (min)</SectionLabel>
          <div className="grid grid-cols-4 gap-2">
            {DURATION_PRESETS.map((mins) => {
              const active = durationMin === mins;
              return (
                <Button
                  key={mins}
                  variant="outline"
                  size="sm"
                  aria-pressed={active}
                  onClick={() => {
                    haptic("light");
                    setDurationText(String(mins));
                  }}
                  className={cn(
                    "min-h-11 rounded-xl font-mono tabular-nums text-xs",
                    active
                      ? "border-transparent bg-segment-selected font-semibold text-segment-selected-foreground"
                      : "text-muted-foreground"
                  )}
                >
                  {mins} min
                </Button>
              );
            })}
          </div>
          <input
            type="text"
            inputMode="numeric"
            aria-label="Duration in minutes"
            value={durationText}
            onChange={(e) =>
              setDurationText(e.target.value.replace(/[^\d]/g, ""))
            }
            onBlur={() => {
              if (!durationText.trim()) return;
              const n = Number(durationText.trim());
              if (Number.isFinite(n)) {
                setDurationText(String(Math.max(1, Math.min(600, Math.round(n)))));
              }
            }}
            className="ds-input text-center font-mono tabular-nums text-sm"
          />
        </section>

        {/* Effort */}
        <section aria-label="Session effort" className="space-y-2">
          <SectionLabel>Effort</SectionLabel>
          <SegmentedControl
            ariaLabel="Cross-training effort"
            value={effort}
            onChange={setEffort}
            options={EFFORT_OPTIONS}
          />
        </section>

        {/* Optional distance & HR */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label
              htmlFor="xt-distance"
              className="text-xs text-muted-foreground"
            >
              {distanceFieldLabel}
            </label>
            <input
              id="xt-distance"
              type="text"
              inputMode="decimal"
              placeholder={sportMeta.distanceUnit === "m" ? "2000" : "15"}
              value={distanceText}
              onChange={(e) => setDistanceText(e.target.value)}
              className="ds-input font-mono tabular-nums text-sm"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="xt-hr" className="text-xs text-muted-foreground">
              Avg HR (bpm, optional)
            </label>
            <input
              id="xt-hr"
              type="number"
              inputMode="numeric"
              min={40}
              max={230}
              placeholder="138"
              value={avgHrText}
              onChange={(e) => setAvgHrText(e.target.value)}
              className="ds-input font-mono tabular-nums text-sm"
            />
          </div>
        </div>

        <input
          type="text"
          aria-label="Cross-training note"
          maxLength={140}
          placeholder="Optional note (e.g. Zone 2 spin, legs feeling fresher)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="ds-input text-sm"
        />

        {/* Live aerobic credit preview */}
        <div className="rounded-xl bg-muted/60 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Aerobic credit</span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums font-semibold text-foreground">
              <Flame className="size-3.5 text-running" aria-hidden="true" />+
              {preview.loadAU.toFixed(0)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Run-equivalent aerobic time</span>
            <span className="font-mono tabular-nums font-medium text-foreground">
              ~{preview.runEquivMin} min easy run
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Estimated energy</span>
            <span className="font-mono tabular-nums font-medium text-foreground">
              ~{preview.calories} {CALORIE_UNIT}
            </span>
          </div>
        </div>

        <Button
          variant="sport"
          fullWidth
          disabled={!Number.isFinite(durationMin) || durationMin < 1}
          onClick={handleLog}
        >
          Log {sportMeta.label.toLowerCase()}
        </Button>

        {/* Recent cross-training log */}
        {sessions.length > 0 && (
          <section aria-label="Recent cross-training" className="space-y-2 pt-2">
            <SectionLabel>Recent sessions</SectionLabel>
            <div className="space-y-2">
              {sessions.slice(0, 8).map((item) => {
                const meta = CROSS_TRAINING_SPORT_META[item.sport];
                const load = crossTrainingLoadAU(item);
                const distTag = item.distanceM
                  ? meta.distanceUnit === "m"
                    ? `${item.distanceM} m`
                    : distanceLabel(item.distanceM, unit)
                  : null;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 pl-3 pr-1 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">
                        {meta.label} ·{" "}
                        <span className="font-mono tabular-nums">
                          {item.durationMin} min
                        </span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        <span className="font-mono tabular-nums">
                          {item.date}
                        </span>
                        {" · "}
                        {item.effort}
                        {distTag ? (
                          <>
                            {" · "}
                            <span className="font-mono tabular-nums">
                              {distTag}
                            </span>
                          </>
                        ) : null}
                        {" · "}
                        <span className="font-mono tabular-nums">
                          +{load.toFixed(0)} load
                        </span>
                      </p>
                    </div>
                    <IconButton
                      variant="ghost"
                      aria-label={`Delete ${meta.label} session on ${item.date}`}
                      icon={<Trash2 className="size-4" aria-hidden="true" />}
                      onClick={() => {
                        haptic("light");
                        remove(item.id);
                        toast.success("Session removed", {
                          id: "cross-training-removed",
                        });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </BottomSheet>
  );
}
