/**
 * Setup's running question: how much the person runs now, which a plan's
 * running is built from (`runFrequency`). Nothing is chosen until they
 * choose. Setup's running step and Run plan's Add running both draw it
 * (TrainWk1 step 6), using `OptionCard` + drawn route tiles (`ChoiceArt`)
 * in coral so running setup matches lifting setup without stock photos.
 */
import OptionCard from "@/components/onboarding/OptionCard";
import ChoiceArt from "@/components/onboarding/ChoiceArt";
import type { RunLevel } from "@/lib/sportChange";

const LEVELS = [
  {
    id: "new",
    label: "New to running",
    desc: "Starting out, or coming back after a long gap.",
    distance: 1,
  },
  {
    id: "occasional",
    label: "Occasional runner",
    desc: "Usually one or two runs a week.",
    distance: 2,
  },
  {
    id: "regular",
    label: "Regular runner",
    desc: "Usually three or more runs a week.",
    distance: 3,
  },
] as const satisfies readonly {
  id: RunLevel;
  label: string;
  desc: string;
  distance: 1 | 2 | 3;
}[];

export default function RunLevelQuestion({
  value,
  onChange,
}: {
  /** The level chosen, or null before one is. */
  value: RunLevel | null;
  onChange: (level: RunLevel) => void;
}) {
  return (
    <div role="group" aria-label="Running experience" className="space-y-3">
      {LEVELS.map((level) => (
        <OptionCard
          key={level.id}
          tone="running"
          selected={value === level.id}
          onSelect={() => onChange(level.id)}
          icon={<ChoiceArt art={{ kind: "route", distance: level.distance }} />}
          label={level.label}
          desc={level.desc}
        />
      ))}
    </div>
  );
}
