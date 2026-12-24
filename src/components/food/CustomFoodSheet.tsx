import { useRef, useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import FigureField from "./FigureField";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { validateFoodEntry } from "@/lib/foodValidation";
import { FOOD_NAME_MAX } from "@/lib/mealEntry";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import type { CustomFoodInput, FoodFavourite } from "@/hooks/useFoodFavourites";

const SERVING_SIZE_MAX = 60;
const formatMacroInput = (n: number) => String(Math.round(n * 10) / 10);

const MACRO_FIELDS = [
  { key: "calories", label: "Calories", unit: CALORIE_UNIT },
  { key: "protein", label: "Protein", unit: "g" },
  { key: "carbs", label: "Carbs", unit: "g" },
  { key: "fat", label: "Fat", unit: "g" },
] as const;

type MacroKey = (typeof MACRO_FIELDS)[number]["key"];
type SaveResult = "saved" | "taken" | "failed";

export interface CustomFoodSheetProps {
  open: boolean;
  /** Existing food when editing; omitted when creating a new custom food. */
  initial?: FoodFavourite | null;
  onClose: () => void;
  onSave: (input: CustomFoodInput) => Promise<SaveResult>;
  /** Optional create-and-log shortcut offered from the Food diary. */
  onSaveAndLog?: (input: CustomFoodInput) => Promise<SaveResult>;
  onDelete?: () => void;
}

export default function CustomFoodSheet({
  open,
  initial = null,
  onClose,
  onSave,
  onSaveAndLog,
  onDelete,
}: CustomFoodSheetProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [servingSize, setServingSize] = useState(initial?.servingSize ?? "");
  const [figures, setFigures] = useState<Record<MacroKey, string>>({
    calories: initial ? String(Math.round(initial.calories)) : "",
    protein: initial ? formatMacroInput(initial.protein) : "",
    carbs: initial ? formatMacroInput(initial.carbs) : "",
    fat: initial ? formatMacroInput(initial.fat) : "",
  });
  const [fiberRaw, setFiberRaw] = useState(
    initial?.fiber != null ? formatMacroInput(initial.fiber) : ""
  );
  const [saving, setSaving] = useState(false);
  /* Why the figures cannot be saved, said under them rather than in a
     toast over them. */
  const [blocked, setBlocked] = useState<string | null>(null);
  const [warnPending, setWarnPending] = useState<{
    title: string;
    description: string;
    input: CustomFoodInput;
    andLog: boolean;
  } | null>(null);
  const pending = useRef(false);

  const parsed = Object.fromEntries(
    MACRO_FIELDS.map(({ key }) => {
      const raw = figures[key].trim();
      const n = raw === "" ? 0 : Number(raw.replace(",", "."));
      return [key, Number.isFinite(n) && n >= 0 ? n : null];
    })
  ) as Record<MacroKey, number | null>;

  const fiberTrim = fiberRaw.trim();
  const parsedFiber =
    fiberTrim === ""
      ? undefined
      : (() => {
          const n = Number(fiberTrim.replace(",", "."));
          return Number.isFinite(n) && n >= 0 ? n : null;
        })();

  const invalid =
    MACRO_FIELDS.some(({ key }) => parsed[key] === null) ||
    parsedFiber === null;
  const canSave = !!name.trim() && !invalid && !saving;

  const commitSave = async (input: CustomFoodInput, andLog: boolean) => {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      const handler = andLog && onSaveAndLog ? onSaveAndLog : onSave;
      const result = await handler(input);
      if (result === "taken") {
        toast.error(`${input.name} is already in your pantry.`, {
          id: "custom-food-name-taken",
        });
        return;
      }
      if (result === "failed") {
        toast.error("Couldn’t save. Try again.", {
          id: "custom-food-save-error",
        });
        return;
      }
      haptic("light");
      onClose();
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const submit = async (andLog: boolean) => {
    if (!canSave || pending.current) return;
    const input: CustomFoodInput = {
      name: name.trim(),
      servingSize: servingSize.trim() || "1 serving",
      calories: parsed.calories ?? 0,
      protein: parsed.protein ?? 0,
      carbs: parsed.carbs ?? 0,
      fat: parsed.fat ?? 0,
      ...(parsedFiber !== undefined && parsedFiber !== null
        ? { fiber: parsedFiber }
        : {}),
    };
    const verdict = validateFoodEntry(input);
    if (verdict.kind === "blocked") {
      setBlocked(verdict.reason);
      return;
    }
    if (verdict.kind === "warn") {
      setWarnPending({
        title: verdict.title,
        description: verdict.description,
        input,
        andLog,
      });
      return;
    }
    await commitSave(input, andLog);
  };

  const figureField = ({ key, label, unit }: (typeof MACRO_FIELDS)[number]) => (
    <FigureField
      key={key}
      id={`custom-food-${key}`}
      type="text"
      large={key === "calories"}
      label={label}
      unit={unit}
      ariaLabel={`${label} (${unit})`}
      value={figures[key]}
      invalid={parsed[key] === null}
      describedBy={invalid || blocked ? "custom-food-error" : undefined}
      disabled={saving}
      onChange={(value) => {
        setBlocked(null);
        setFigures((prev) => ({ ...prev, [key]: value }));
      }}
    />
  );

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          if (!next && !pending.current) onClose();
        }}
        title={initial ? "Edit custom food" : "New custom food"}
        description={
          initial
            ? initial.name
            : "Saved in your pantry so you can log it in a tap."
        }
        dismissible={!saving}
        maxHeight="max-h-[85dvh]"
      >
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="custom-food-name"
              className="text-sm font-medium text-muted-foreground"
            >
              Name
            </label>
            <input
              id="custom-food-name"
              type="text"
              value={name}
              placeholder="e.g. Protein oats"
              maxLength={FOOD_NAME_MAX}
              disabled={saving}
              onChange={(e) => setName(e.target.value)}
              className="ds-input px-3 py-3 text-base"
            />
          </div>
          <div className="space-y-2">
            <label
              htmlFor="custom-food-serving"
              className="text-sm font-medium text-muted-foreground"
            >
              Serving
            </label>
            <input
              id="custom-food-serving"
              type="text"
              value={servingSize}
              placeholder="1 serving"
              maxLength={SERVING_SIZE_MAX}
              disabled={saving}
              onChange={(e) => setServingSize(e.target.value)}
              className="ds-input px-3 py-3 text-base"
            />
          </div>
          {MACRO_FIELDS.slice(0, 1).map(figureField)}
          <div className="grid grid-cols-3 gap-2">
            {MACRO_FIELDS.slice(1).map(figureField)}
          </div>
          <FigureField
            id="custom-food-fiber"
            type="text"
            label="Fibre (optional)"
            ariaLabel="Fibre (g)"
            unit="g"
            placeholder=""
            value={fiberRaw}
            invalid={parsedFiber === null}
            describedBy={invalid || blocked ? "custom-food-error" : undefined}
            disabled={saving}
            onChange={(value) => {
              setBlocked(null);
              setFiberRaw(value);
            }}
          />
          {(invalid || blocked) && (
            <p
              id="custom-food-error"
              role="alert"
              className="text-sm text-destructive-strong"
            >
              {invalid ? "Enter 0 or more." : blocked}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Figures are for one serving. Custom foods stay in your pantry and
            are never pruned.
          </p>
          {onDelete && (
            <Button
              variant="ghost"
              fullWidth
              className="text-destructive-strong"
              disabled={saving}
              onClick={() => {
                haptic("light");
                onDelete();
              }}
            >
              Remove from pantry
            </Button>
          )}
        </div>
        <div className="shrink-0 border-t border-border/40 px-4 pt-3 pb-4">
          {onSaveAndLog && !initial ? (
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                disabled={!canSave}
                loading={saving}
                onClick={() => void submit(false)}
              >
                Save food
              </Button>
              <Button
                variant="nutrition"
                size="lg"
                fullWidth
                disabled={!canSave}
                loading={saving}
                onClick={() => void submit(true)}
              >
                Save &amp; log
              </Button>
            </div>
          ) : (
            <Button
              variant="neutral"
              size="lg"
              fullWidth
              loading={saving}
              disabled={!canSave}
              onClick={() => void submit(false)}
            >
              {saving ? "Saving…" : initial ? "Save" : "Save food"}
            </Button>
          )}
        </div>
      </BottomSheet>
      <ConfirmDialog
        open={warnPending !== null}
        title={warnPending?.title ?? ""}
        description={warnPending?.description ?? ""}
        confirmLabel="Save anyway"
        cancelLabel="Edit"
        overSheet
        onConfirm={() => {
          const next = warnPending;
          setWarnPending(null);
          if (next) void commitSave(next.input, next.andLog);
        }}
        onCancel={() => setWarnPending(null)}
      />
    </>
  );
}
