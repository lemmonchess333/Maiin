import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  BikeIcon,
  EllipticalIcon,
  RowIcon,
  SkiErgIcon,
  SwimIcon,
  WalkIcon,
  type TroposIcon,
} from "@/components/icons/TroposIcons";
import FigureField from "@/components/food/FigureField";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import FilterChip from "@/components/ui/FilterChip";
import IconButton from "@/components/ui/IconButton";
import { OptionMark } from "@/components/ui/OptionMark";
import { SHEET_TILE, optionTile } from "@/components/ui/buttonClasses";
import SectionLabel from "@/components/ui/SectionLabel";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { distanceToMetres, distanceUnitLabel } from "@/lib/distanceUnits";
import { distanceLabel } from "@/lib/runLabels";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { formatShortWeekdayDayMonth, joinFacts } from "@/utils/formatters";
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

/** One mark per activity: a swimmer and a rower were both a heartbeat. */
const SPORT_ICON: Readonly<Record<CrossTrainingSport, TroposIcon>> = {
  bike: BikeIcon,
  swim: SwimIcon,
  row: RowIcon,
  elliptical: EllipticalIcon,
  skierg: SkiErgIcon,
  walk: WalkIcon,
};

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
      <div className="min-h-0 flex-1 overflow-y-auto px-[16px] py-4 space-y-5">
        {/* Sport selector */}
        <section aria-label="Cross-training sport" className="space-y-2">
          <SectionLabel>Activity</SectionLabel>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-2">
            {CROSS_TRAINING_SPORTS.map((id) => {
              const meta = CROSS_TRAINING_SPORT_META[id];
              const active = sport === id;
              const Icon = SPORT_ICON[id];
              return (
                <Button
                  key={id}
                  variant="ghost"
                  aria-pressed={active}
                  onClick={() => {
                    haptic("light");
                    setSport(id);
                    setDistanceText("");
                  }}
                  className={cn(
                    "h-auto justify-start gap-2.5 whitespace-normal rounded-xl px-3 py-2.5 text-left font-normal text-foreground",
                    optionTile(active, "sheet")
                  )}
                >
                  <Icon className="size-5 shrink-0" filled={active} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">
                      {meta.shortLabel}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {meta.impactLabel}
                    </span>
                  </span>
                  <OptionMark picked={active} />
                </Button>
              );
            })}
          </div>
        </section>

        {/* Duration */}
        <section aria-label="Session duration" className="space-y-2">
          <SectionLabel>Duration</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {DURATION_PRESETS.map((mins) => (
              <FilterChip
                key={mins}
                picked={durationMin === mins}
                onClick={() => {
                  haptic("light");
                  setDurationText(String(mins));
                }}
              >
                {mins} min
              </FilterChip>
            ))}
          </div>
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

        {/* The exact time, and the two figures a machine or a watch gives. */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
          <FigureField
            id="xt-duration"
            label="Time"
            ariaLabel="Duration in minutes"
            unit="min"
            type="text"
            value={durationText}
            onChange={(next) => setDurationText(next.replace(/[^\d]/g, ""))}
            /* What is saved is 1 to 600, so what is shown is too. */
            onBlur={() => {
              if (durationText !== "")
                setDurationText(
                  String(Math.min(600, Math.max(1, Number(durationText))))
                );
            }}
          />
          <FigureField
            id="xt-distance"
            label="Distance, optional"
            unit={
              sportMeta.distanceUnit === "m" ? "m" : distanceUnitLabel(unit)
            }
            type="text"
            placeholder={sportMeta.distanceUnit === "m" ? "2000" : "15"}
            value={distanceText}
            onChange={setDistanceText}
          />
          <FigureField
            id="xt-hr"
            label="Heart rate, optional"
            ariaLabel="Average heart rate, optional"
            unit="bpm"
            placeholder="138"
            value={avgHrText}
            onChange={setAvgHrText}
          />
        </div>

        <input
          type="text"
          aria-label="Cross-training note"
          maxLength={140}
          placeholder="Note, optional"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="ds-input"
        />

        {/* What it will count as, before it is saved. */}
        <dl className={cn("rounded-xl p-3 space-y-2 text-sm", SHEET_TILE)}>
          {[
            ["Aerobic credit", `+${preview.loadAU.toFixed(0)}`],
            ["The same as an easy run of", `about ${preview.runEquivMin} min`],
            ["Energy", `about ${preview.calories} ${CALORIE_UNIT}`],
          ].map(([term, figure]) => (
            <div
              key={term}
              className="flex items-baseline justify-between gap-3"
            >
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="shrink-0 font-semibold text-foreground">
                {figure}
              </dd>
            </div>
          ))}
        </dl>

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
          <section
            aria-label="Recent cross-training"
            className="space-y-2 pt-2"
          >
            <SectionLabel>Recent sessions</SectionLabel>
            <div className={cn("overflow-hidden rounded-xl", SHEET_TILE)}>
              {sessions.slice(0, 8).map((item) => {
                const meta = CROSS_TRAINING_SPORT_META[item.sport];
                const day = formatShortWeekdayDayMonth(
                  parseLocalDate(item.date)
                );
                return (
                  <div
                    key={item.id}
                    className="row-divider [--row-start:16px] flex items-center justify-between gap-2 py-2 pl-[16px] pr-1"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground">
                        {joinFacts([meta.label, `${item.durationMin} min`])}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {joinFacts([
                          day,
                          item.effort,
                          !!item.distanceM &&
                            (meta.distanceUnit === "m"
                              ? `${item.distanceM} m`
                              : distanceLabel(item.distanceM, unit)),
                          `+${crossTrainingLoadAU(item).toFixed(0)} load`,
                        ])}
                      </p>
                    </div>
                    <IconButton
                      variant="ghost"
                      aria-label={`Delete ${meta.label} session on ${day}`}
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
