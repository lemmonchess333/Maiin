import { useState } from "react";
import { Bookmark, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SectionLabel from "@/components/ui/SectionLabel";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { paceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import type { PaceTable } from "@/lib/runPaces";
import {
  BUILT_IN_INTERVAL_PRESETS,
  formatPaceInput,
  parsePaceInputToSecPerKm,
  resolvePresetSpec,
  useCustomIntervals,
  type IntervalSpec,
} from "@/lib/customIntervals";

export interface IntervalBuilderPanelProps {
  uid: string | null | undefined;
  value: IntervalSpec;
  unit: DistanceUnit;
  paceTable?: PaceTable | null;
  onChange: (next: IntervalSpec) => void;
}

const WARMUP_OPTIONS = [0, 300, 600, 900] as const;
const COOLDOWN_OPTIONS = [0, 300, 600] as const;

export default function IntervalBuilderPanel({
  uid,
  value,
  unit,
  paceTable = null,
  onChange,
}: IntervalBuilderPanelProps) {
  const { saved, save, remove } = useCustomIntervals(uid);
  const [workMode, setWorkMode] = useState<"distance" | "time">(() =>
    value.workDuration && !value.workDistance ? "time" : "distance"
  );
  const [repsText, setRepsText] = useState(() => String(value.reps));
  const [workDistText, setWorkDistText] = useState(() =>
    String(value.workDistance ?? 1000)
  );
  const [workMinText, setWorkMinText] = useState(() =>
    String(Math.max(1, Math.round((value.workDuration ?? 180) / 60)))
  );
  const [restText, setRestText] = useState(() => String(value.restDuration));
  const [paceText, setPaceText] = useState(() =>
    formatPaceInput(value.workPace, unit)
  );
  const [showSaveRow, setShowSaveRow] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [syncedUnit, setSyncedUnit] = useState(unit);
  const [syncedValueSig, setSyncedValueSig] = useState(
    () =>
      `${value.reps}|${value.workDistance ?? ""}|${value.workDuration ?? ""}|${value.restDuration}|${value.workPace ?? ""}`
  );

  const currentValueSig = `${value.reps}|${value.workDistance ?? ""}|${value.workDuration ?? ""}|${value.restDuration}|${value.workPace ?? ""}`;
  if (unit !== syncedUnit) {
    setSyncedUnit(unit);
    setPaceText(formatPaceInput(value.workPace, unit));
  }
  if (currentValueSig !== syncedValueSig) {
    setSyncedValueSig(currentValueSig);
    setWorkMode(value.workDuration && !value.workDistance ? "time" : "distance");
    setRepsText(String(value.reps));
    setWorkDistText(String(value.workDistance ?? 1000));
    setWorkMinText(
      String(Math.max(1, Math.round((value.workDuration ?? 180) / 60)))
    );
    setRestText(String(value.restDuration));
    if (parsePaceInputToSecPerKm(paceText, unit) !== value.workPace) {
      setPaceText(formatPaceInput(value.workPace, unit));
    }
  }

  const applyPreset = (spec: IntervalSpec) => {
    haptic("light");
    setWorkMode(spec.workDuration && !spec.workDistance ? "time" : "distance");
    setRepsText(String(spec.reps));
    setWorkDistText(String(spec.workDistance ?? 1000));
    setWorkMinText(
      String(Math.max(1, Math.round((spec.workDuration ?? 180) / 60)))
    );
    setRestText(String(spec.restDuration));
    setPaceText(formatPaceInput(spec.workPace, unit));
    onChange(spec);
  };

  const handleModeSwitch = (nextMode: "distance" | "time") => {
    setWorkMode(nextMode);
    if (nextMode === "time") {
      const { workDistance: _drop, ...rest } = value;
      const duration = value.workDuration ?? 180;
      setWorkMinText(String(Math.max(1, Math.round(duration / 60))));
      onChange({ ...rest, workDuration: duration });
    } else {
      const { workDuration: _drop, ...rest } = value;
      const dist = value.workDistance ?? 1000;
      setWorkDistText(String(dist));
      onChange({ ...rest, workDistance: dist });
    }
  };

  const handleSavePreset = () => {
    const clean = presetName.trim();
    if (!clean) return;
    const isDuplicate = saved.some(
      (p) => p.name.toLowerCase() === clean.toLowerCase()
    );
    const created = save(clean, value);
    if (!created) {
      toast.error(
        isDuplicate
          ? "A saved workout with that name already exists."
          : "You can save up to 20 custom workouts. Remove one first.",
        {
          id: isDuplicate ? "interval-preset-dup" : "interval-preset-limit",
        }
      );
      return;
    }
    haptic("light");
    toast.success(`Saved ${created.name}`, { id: "interval-preset-saved" });
    setPresetName("");
    setShowSaveRow(false);
  };

  const allPresets = [...saved, ...BUILT_IN_INTERVAL_PRESETS];

  return (
    <div className="p-4 rounded-2xl border border-border space-y-4 bg-card surface-flat dark:border-transparent">
      {/* Quick presets & user-saved interval workouts */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <SectionLabel>Workouts & presets</SectionLabel>
          <Button
            variant="ghost"
            size="md"
            className="min-h-11 text-xs"
            onClick={() => {
              haptic("light");
              setShowSaveRow((v) => !v);
            }}
          >
            <Bookmark className="size-3.5" aria-hidden="true" />
            Save current
          </Button>
        </div>

        {showSaveRow && (
          <div className="flex items-center gap-2 rounded-xl bg-muted/60 p-2">
            <input
              type="text"
              aria-label="Custom interval workout name"
              placeholder="e.g. Track 12 × 400"
              maxLength={48}
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              className="ds-input min-h-11 min-w-0 flex-1 text-sm"
            />
            <Button
              variant="secondary"
              disabled={!presetName.trim()}
              onClick={handleSavePreset}
            >
              Save
            </Button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {allPresets.map((preset) => (
            <div key={preset.id} className="inline-flex items-center gap-1">
              <Button
                variant="outline"
                size="md"
                onClick={() =>
                  applyPreset(resolvePresetSpec(preset, paceTable))
                }
                className="min-h-11 rounded-full px-3 text-xs font-medium text-foreground"
              >
                {preset.name}
              </Button>
              {!preset.builtIn && (
                <IconButton
                  variant="ghost"
                  aria-label={`Delete saved workout ${preset.name}`}
                  icon={<Trash2 className="size-3.5" aria-hidden="true" />}
                  onClick={() => {
                    haptic("light");
                    remove(preset.id);
                    toast.success(`Removed ${preset.name}`, {
                      id: "interval-preset-deleted",
                    });
                  }}
                />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Distance vs Time work toggle */}
      <div className="space-y-2">
        <SectionLabel>Work interval by</SectionLabel>
        <SegmentedControl
          ariaLabel="Interval work basis"
          value={workMode}
          onChange={handleModeSwitch}
          options={[
            { value: "distance", label: "Distance" },
            { value: "time", label: "Time" },
          ]}
        />
      </div>

      {/* Core repeat parameters */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="interval-reps"
            className="text-xs text-muted-foreground"
          >
            Repeats
          </label>
          <input
            id="interval-reps"
            type="number"
            inputMode="numeric"
            min={1}
            max={30}
            step={1}
            value={repsText}
            onChange={(e) => {
              const raw = e.target.value;
              setRepsText(raw);
              const parsed = Number(raw);
              if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= 1) {
                onChange({
                  ...value,
                  reps: Math.max(1, Math.min(30, Math.round(parsed))),
                });
              }
            }}
            onBlur={() => {
              const parsed = Number(repsText);
              const clamped =
                repsText.trim() !== "" && Number.isFinite(parsed)
                  ? Math.max(1, Math.min(30, Math.round(parsed)))
                  : value.reps;
              setRepsText(String(clamped));
              if (clamped !== value.reps) onChange({ ...value, reps: clamped });
            }}
            className="ds-input mt-1 text-sm text-center font-mono tabular-nums"
          />
        </div>

        {workMode === "distance" ? (
          <div>
            <label
              htmlFor="interval-workDistance"
              className="text-xs text-muted-foreground"
            >
              Work (m)
            </label>
            <input
              id="interval-workDistance"
              type="number"
              inputMode="numeric"
              min={100}
              max={5000}
              step={100}
              value={workDistText}
              onChange={(e) => {
                const raw = e.target.value;
                setWorkDistText(raw);
                const parsed = Number(raw);
                if (
                  raw.trim() !== "" &&
                  Number.isFinite(parsed) &&
                  parsed >= 100
                ) {
                  const { workDuration: _drop, ...rest } = value;
                  onChange({
                    ...rest,
                    workDistance: Math.max(
                      100,
                      Math.min(5000, Math.round(parsed))
                    ),
                  });
                }
              }}
              onBlur={() => {
                const parsed = Number(workDistText);
                const clamped =
                  workDistText.trim() !== "" && Number.isFinite(parsed)
                    ? Math.max(100, Math.min(5000, Math.round(parsed)))
                    : (value.workDistance ?? 1000);
                setWorkDistText(String(clamped));
                const { workDuration: _drop, ...rest } = value;
                if (clamped !== value.workDistance) {
                  onChange({ ...rest, workDistance: clamped });
                }
              }}
              className="ds-input mt-1 text-sm text-center font-mono tabular-nums"
            />
          </div>
        ) : (
          <div>
            <label
              htmlFor="interval-workDuration"
              className="text-xs text-muted-foreground"
            >
              Work (min)
            </label>
            <input
              id="interval-workDuration"
              type="number"
              inputMode="numeric"
              min={1}
              max={30}
              step={1}
              value={workMinText}
              onChange={(e) => {
                const raw = e.target.value;
                setWorkMinText(raw);
                const parsed = Number(raw);
                if (
                  raw.trim() !== "" &&
                  Number.isFinite(parsed) &&
                  parsed >= 1
                ) {
                  const { workDistance: _drop, ...rest } = value;
                  const mins = Math.max(1, Math.min(30, Math.round(parsed)));
                  onChange({
                    ...rest,
                    workDuration: mins * 60,
                  });
                }
              }}
              onBlur={() => {
                const parsed = Number(workMinText);
                const fallbackMins = Math.max(
                  1,
                  Math.round((value.workDuration ?? 180) / 60)
                );
                const mins =
                  workMinText.trim() !== "" && Number.isFinite(parsed)
                    ? Math.max(1, Math.min(30, Math.round(parsed)))
                    : fallbackMins;
                setWorkMinText(String(mins));
                const { workDistance: _drop, ...rest } = value;
                if (mins * 60 !== value.workDuration) {
                  onChange({ ...rest, workDuration: mins * 60 });
                }
              }}
              className="ds-input mt-1 text-sm text-center font-mono tabular-nums"
            />
          </div>
        )}

        <div>
          <label
            htmlFor="interval-restDuration"
            className="text-xs text-muted-foreground"
          >
            Rest (s)
          </label>
          <input
            id="interval-restDuration"
            type="number"
            inputMode="numeric"
            min={10}
            max={600}
            step={10}
            value={restText}
            onChange={(e) => {
              const raw = e.target.value;
              setRestText(raw);
              const parsed = Number(raw);
              if (
                raw.trim() !== "" &&
                Number.isFinite(parsed) &&
                parsed >= 10
              ) {
                onChange({
                  ...value,
                  restDuration: Math.max(10, Math.min(600, Math.round(parsed))),
                });
              }
            }}
            onBlur={() => {
              const parsed = Number(restText);
              const clamped =
                restText.trim() !== "" && Number.isFinite(parsed)
                  ? Math.max(10, Math.min(600, Math.round(parsed)))
                  : value.restDuration;
              setRestText(String(clamped));
              if (clamped !== value.restDuration) {
                onChange({ ...value, restDuration: clamped });
              }
            }}
            className="ds-input mt-1 text-sm text-center font-mono tabular-nums"
          />
        </div>

        <div>
          <label
            htmlFor="interval-target-pace"
            className="text-xs text-muted-foreground"
          >
            Target pace ({paceUnitLabel(unit)})
          </label>
          <input
            id="interval-target-pace"
            type="text"
            placeholder={unit === "mi" ? "7:15" : "4:30"}
            value={paceText}
            onChange={(e) => {
              const raw = e.target.value;
              setPaceText(raw);
              const parsed = parsePaceInputToSecPerKm(raw, unit);
              if (parsed !== undefined) {
                onChange({ ...value, workPace: parsed });
              } else if (!raw.trim()) {
                const { workPace: _drop, ...rest } = value;
                onChange(rest);
              }
            }}
            onBlur={() => {
              setPaceText(formatPaceInput(value.workPace, unit));
            }}
            className="ds-input mt-1 text-sm text-center font-mono tabular-nums"
          />
        </div>
      </div>

      {/* Warm-up & cool-down chips */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-2">
          <SectionLabel>Warm-up</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {WARMUP_OPTIONS.map((sec) => {
              const active = (value.warmupDuration ?? 0) === sec;
              return (
                <Button
                  key={sec}
                  variant="outline"
                  size="md"
                  aria-pressed={active}
                  onClick={() => {
                    haptic("light");
                    onChange({
                      ...value,
                      warmupDuration: sec > 0 ? sec : undefined,
                    });
                  }}
                  className={cn(
                    "min-h-11 rounded-full px-3 text-xs font-mono tabular-nums",
                    active
                      ? "border-transparent bg-segment-selected font-semibold text-segment-selected-foreground"
                      : "text-muted-foreground"
                  )}
                >
                  {sec === 0 ? "Off" : `${sec / 60} min`}
                </Button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <SectionLabel>Cool-down</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {COOLDOWN_OPTIONS.map((sec) => {
              const active = (value.cooldownDuration ?? 0) === sec;
              return (
                <Button
                  key={sec}
                  variant="outline"
                  size="md"
                  aria-pressed={active}
                  onClick={() => {
                    haptic("light");
                    onChange({
                      ...value,
                      cooldownDuration: sec > 0 ? sec : undefined,
                    });
                  }}
                  className={cn(
                    "min-h-11 rounded-full px-3 text-xs font-mono tabular-nums",
                    active
                      ? "border-transparent bg-segment-selected font-semibold text-segment-selected-foreground"
                      : "text-muted-foreground"
                  )}
                >
                  {sec === 0 ? "Off" : `${sec / 60} min`}
                </Button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
