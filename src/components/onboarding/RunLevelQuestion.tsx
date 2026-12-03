/**
 * Setup's running question: how much the person runs now, which a plan's
 * running is built from (`runFrequency`). Nothing is chosen until they
 * choose. Setup's running step and Run plan's Add running both draw it
 * (TrainWk1 step 6), using `PhotoChoiceCards` so photography carries
 * seamlessly from Welcome through every setup choice.
 */
import PhotoChoiceCards, {
  type PhotoChoice,
} from "@/components/program/PhotoChoiceCards";
import { RUN_LEVEL_PHOTO_FOCUS, RUN_LEVEL_PHOTOS } from "@/lib/planPhotos";
import type { RunLevel } from "@/lib/sportChange";

const LEVELS: PhotoChoice<RunLevel>[] = [
  {
    value: "new",
    label: "New to running",
    fact: "Starting out, or coming back after a long gap.",
    photo: RUN_LEVEL_PHOTOS.new,
    focus: RUN_LEVEL_PHOTO_FOCUS.new,
  },
  {
    value: "occasional",
    label: "Occasional runner",
    fact: "Usually one or two runs a week.",
    photo: RUN_LEVEL_PHOTOS.occasional,
    focus: RUN_LEVEL_PHOTO_FOCUS.occasional,
  },
  {
    value: "regular",
    label: "Regular runner",
    fact: "Usually three or more runs a week.",
    photo: RUN_LEVEL_PHOTOS.regular,
    focus: RUN_LEVEL_PHOTO_FOCUS.regular,
  },
];

export default function RunLevelQuestion({
  value,
  onChange,
}: {
  /** The level chosen, or null before one is. */
  value: RunLevel | null;
  onChange: (level: RunLevel) => void;
}) {
  return (
    <PhotoChoiceCards<RunLevel>
      ariaLabel="Running experience"
      selectionRole="button"
      tone="running"
      tall
      options={LEVELS}
      value={value}
      onChange={onChange}
    />
  );
}
