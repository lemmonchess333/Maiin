import { useState } from "react";
import { Trash2 } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import SectionLabel from "@/components/ui/SectionLabel";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import {
  CUSTOM_EXERCISE_CATEGORIES,
  CUSTOM_EXERCISE_EQUIPMENT,
  CUSTOM_EXERCISE_NAME_MAX,
  CUSTOM_EXERCISE_TIP_MAX,
  type CustomExercise,
  type CustomExerciseCategory,
  type CustomExerciseEquipment,
  type CustomExerciseInput,
} from "@/lib/customExercises";

export interface CreateExerciseSheetProps {
  open: boolean;
  onClose: () => void;
  /** Pre-filled name when launched from a search query with no results. */
  initialName?: string;
  /** Existing custom exercise when editing. */
  initial?: CustomExercise | null;
  /** Default category matching the picker's active category filter. */
  defaultCategory?: string;
  onSave: (input: CustomExerciseInput) => CustomExercise | null;
  onDelete?: (id: string) => void;
}

function resolveInitialCategory(
  initial: CustomExercise | null | undefined,
  defaultCategory: string | undefined
): CustomExerciseCategory {
  if (
    initial &&
    (CUSTOM_EXERCISE_CATEGORIES as readonly string[]).includes(initial.category)
  ) {
    return initial.category as CustomExerciseCategory;
  }
  if (
    defaultCategory &&
    (CUSTOM_EXERCISE_CATEGORIES as readonly string[]).includes(defaultCategory)
  ) {
    return defaultCategory as CustomExerciseCategory;
  }
  return "Chest";
}

function resolveInitialEquipment(
  initial: CustomExercise | null | undefined
): CustomExerciseEquipment {
  if (
    initial &&
    (CUSTOM_EXERCISE_EQUIPMENT as readonly string[]).includes(initial.equipment)
  ) {
    return initial.equipment as CustomExerciseEquipment;
  }
  return "Machine";
}

export default function CreateExerciseSheet({
  open,
  onClose,
  initialName = "",
  initial = null,
  defaultCategory,
  onSave,
  onDelete,
}: CreateExerciseSheetProps) {
  const [name, setName] = useState(initial?.name ?? initialName);
  const [category, setCategory] = useState<CustomExerciseCategory>(() =>
    resolveInitialCategory(initial, defaultCategory)
  );
  const [equipment, setEquipment] = useState<CustomExerciseEquipment>(() =>
    resolveInitialEquipment(initial)
  );
  const [mechanic, setMechanic] = useState<"compound" | "isolation">(
    initial?.mechanic === "isolation" ? "isolation" : "compound"
  );
  const [tip, setTip] = useState(initial?.tip ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const canSave = name.trim().length > 0;

  const handleSubmit = () => {
    if (!canSave) return;
    const saved = onSave({
      name: name.trim(),
      category,
      equipment,
      mechanic,
      ...(tip.trim() ? { tip: tip.trim() } : {}),
    });
    if (!saved) {
      toast.error("An exercise with that name already exists.", {
        id: "custom-exercise-dup",
      });
      return;
    }
    haptic("light");
    toast.success(
      initial ? `Updated ${saved.name}` : `Created ${saved.name}`,
      { id: "custom-exercise-saved" }
    );
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={initial ? "Edit custom exercise" : "New custom exercise"}
      description="Works with plate math, muscle maps, and PR tracking just like built-in lifts."
      maxHeight="max-h-[90dvh]"
      overlayClassName="z-[84]"
      className="z-[85]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-5">
        <div className="space-y-2">
          <label
            htmlFor="custom-exercise-name"
            className="text-sm font-medium text-muted-foreground"
          >
            Exercise name
          </label>
          <input
            id="custom-exercise-name"
            type="text"
            value={name}
            placeholder="e.g. Pendulum Squat"
            maxLength={CUSTOM_EXERCISE_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            className="ds-input px-3 py-3 text-base"
          />
        </div>

        <div className="space-y-2">
          <SectionLabel>Muscle group</SectionLabel>
          <div
            role="group"
            aria-label="Muscle group"
            className="flex flex-wrap gap-2"
          >
            {CUSTOM_EXERCISE_CATEGORIES.map((cat) => (
              <Button
                key={cat}
                variant="outline"
                size="sm"
                aria-pressed={category === cat}
                onClick={() => {
                  haptic("light");
                  setCategory(cat);
                }}
                className={cn(
                  "rounded-full px-3.5 text-xs",
                  category === cat
                    ? "border-transparent bg-segment-selected font-semibold text-segment-selected-foreground hover:bg-segment-selected/90"
                    : "font-medium text-muted-foreground"
                )}
              >
                {cat}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <SectionLabel>Equipment</SectionLabel>
          <div
            role="group"
            aria-label="Equipment"
            className="flex flex-wrap gap-2"
          >
            {CUSTOM_EXERCISE_EQUIPMENT.map((eq) => (
              <Button
                key={eq}
                variant="outline"
                size="sm"
                aria-pressed={equipment === eq}
                onClick={() => {
                  haptic("light");
                  setEquipment(eq);
                }}
                className={cn(
                  "rounded-full px-3.5 text-xs",
                  equipment === eq
                    ? "border-transparent bg-segment-selected font-semibold text-segment-selected-foreground hover:bg-segment-selected/90"
                    : "font-medium text-muted-foreground"
                )}
              >
                {eq === "Cable Machine" ? "Cable" : eq}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <SectionLabel>Movement type</SectionLabel>
          <div
            role="group"
            aria-label="Movement type"
            className="grid grid-cols-2 gap-2"
          >
            {(
              [
                ["compound", "Compound", "Multi-joint lift"],
                ["isolation", "Isolation", "Single-joint lift"],
              ] as const
            ).map(([value, label, sub]) => (
              <Button
                key={value}
                variant="outline"
                aria-pressed={mechanic === value}
                onClick={() => {
                  haptic("light");
                  setMechanic(value);
                }}
                className={cn(
                  "h-auto flex-col items-start gap-0.5 rounded-xl px-3 py-2.5 text-left",
                  mechanic === value
                    ? "border-primary bg-primary/10 text-foreground"
                    : "text-foreground"
                )}
              >
                <span className="text-sm font-semibold">{label}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {sub}
                </span>
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="custom-exercise-tip"
            className="text-sm font-medium text-muted-foreground"
          >
            Setup cue (optional)
          </label>
          <input
            id="custom-exercise-tip"
            type="text"
            value={tip}
            placeholder="e.g. Seat height 4, pause 1s at the bottom"
            maxLength={CUSTOM_EXERCISE_TIP_MAX}
            onChange={(e) => setTip(e.target.value)}
            className="ds-input px-3 py-3 text-base"
          />
        </div>

        <div className="space-y-2 pt-1">
          <Button
            variant="primary"
            fullWidth
            disabled={!canSave}
            onClick={handleSubmit}
          >
            {initial ? "Save changes" : "Create exercise"}
          </Button>

          {initial && onDelete && !confirmDelete && (
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setConfirmDelete(true)}
              className="text-destructive-strong"
            >
              <Trash2 className="size-4" aria-hidden="true" />
              Delete custom exercise
            </Button>
          )}

          {initial && onDelete && confirmDelete && (
            <div className="rounded-xl bg-muted/60 p-3 space-y-2">
              <p className="text-xs text-muted-foreground">
                Remove {initial.name} from your picker? Past workout logs stay
                intact.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive-tinted"
                  fullWidth
                  onClick={() => {
                    haptic("light");
                    onDelete(initial.id);
                    toast.success(`Removed ${initial.name}`, {
                      id: "custom-exercise-deleted",
                    });
                    onClose();
                  }}
                >
                  Remove
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
