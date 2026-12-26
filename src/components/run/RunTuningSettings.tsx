/**
 * Pgm6's two knobs, for a race plan and a plan with no race date: how long
 * the long runs get, and how much faster running a week holds. Under each
 * the plan says what the choice taken gives, and why a choice that would
 * change nothing in it is off (B8, `tuningEffectOf`).
 */
import SectionHeading from "@/components/ui/SectionHeading";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type {
  TuningChoice,
  TuningEffect,
} from "@/features/program/tuningEffect";
import type {
  RunDifficultyPreset,
  RunTuning,
  RunVolumePreset,
} from "@/features/program/runScheduler";

const VOLUMES: readonly { value: RunVolumePreset; label: string }[] = [
  { value: "lighter", label: "Lighter" },
  { value: "standard", label: "Standard" },
  { value: "bigger", label: "Bigger" },
];
const DIFFICULTIES: readonly { value: RunDifficultyPreset; label: string }[] = [
  { value: "gentler", label: "Gentler" },
  { value: "standard", label: "Standard" },
  { value: "harder", label: "Harder" },
];

function Knob<T extends string>({
  title,
  about,
  ariaLabel,
  options,
  value,
  onChange,
  effect,
}: {
  title: string;
  about: string;
  ariaLabel: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  effect: Record<T, TuningChoice> | null;
}) {
  const holds = effect?.[value].holds;
  const off = options.flatMap((option) => {
    const why = effect?.[option.value].off;
    return why ? [{ ...option, why }] : [];
  });
  return (
    <div className="space-y-2">
      <div>
        <SectionHeading size="compact">{title}</SectionHeading>
        <p className="mt-1 text-xs text-muted-foreground">{about}</p>
      </div>
      <SegmentedControl
        options={options.map((option) => ({
          ...option,
          // The choice a plan was saved with stays readable when it no
          // longer changes anything; the line under it says so.
          disabled: option.value !== value && !!effect?.[option.value].off,
        }))}
        value={value}
        onChange={onChange}
        ariaLabel={ariaLabel}
      />
      {holds && (
        <p className="text-xs text-foreground" aria-live="polite">
          {holds}
        </p>
      )}
      {off.map((option) => (
        <p key={option.value} className="text-xs text-muted-foreground">
          {option.value === value
            ? `${option.label} makes no difference here. ${option.why}`
            : `${option.label} is off. ${option.why}`}
        </p>
      ))}
    </div>
  );
}

export default function RunTuningSettings({
  value,
  onChange,
  effect,
}: {
  value: RunTuning;
  onChange: (next: RunTuning) => void;
  /** What each choice does to the plan as edited; null while there is no
   *  plan to read it from. */
  effect: TuningEffect | null;
}) {
  return (
    <>
      <Knob
        title="Long-run volume"
        about="How long your longest runs get."
        ariaLabel="Long-run volume"
        options={VOLUMES}
        value={value.volume}
        onChange={(volume) => onChange({ ...value, volume })}
        effect={effect?.volume ?? null}
      />
      <Knob
        title="Intensity"
        about="How much faster running each week has."
        ariaLabel="Plan intensity"
        options={DIFFICULTIES}
        value={value.difficulty}
        onChange={(difficulty) => onChange({ ...value, difficulty })}
        effect={effect?.difficulty ?? null}
      />
    </>
  );
}
