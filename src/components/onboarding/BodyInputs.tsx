import { useEffect, useId, useState } from "react";
import SegmentedControl from "@/components/ui/SegmentedControl";
import WeightScaleDial from "@/components/home/WeightScaleDial";
import { HEIGHT_CM, WEIGHT_KG, heightRangeInFeet } from "@/lib/bodyMetrics";
import { cn } from "@/lib/utils";
import {
  kgToLb,
  lbToKg,
  kgToStonePounds,
  stonePoundsToKg,
} from "@/lib/weightUnits";

type WeightUnit = "kg" | "lbs" | "st";
const valueBaseClass =
  "ds-input w-full min-w-0 min-h-16 text-center font-figure tabular-nums placeholder:text-muted-foreground/40";
/* Each box says its unit under it, and, before anything is entered, shows
   the figure the dial points at as its placeholder: an unanswered box
   stays empty (nothing advances on numbers nobody entered), but an empty
   80px box with no unit read as a fault, not a field. */
function UnitCaption({ children }: { children: string }) {
  return (
    <span
      aria-hidden="true"
      className="block text-center text-sm text-muted-foreground"
    >
      {children}
    </span>
  );
}
const numeric = (text: string) =>
  /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : NaN;

/** Canonical kg/cm change only through input, never unit presentation. No log writes. */
export default function BodyInputs({
  answered,
  onAnsweredChange,
  weightKg,
  heightCm,
  weightUnit,
  heightUnit,
  onWeight,
  onHeight,
  onWeightUnit,
  onHeightUnit,
  onValidityChange,
}: {
  /** Whether these are the USER's figures. False on a fresh account: the
   *  fields render empty and nothing is reported valid, so the caller
   *  cannot advance on numbers nobody entered. Read once, to seed — a
   *  resumed draft comes back with its answers in the boxes. */
  answered: boolean;
  onAnsweredChange: (answered: boolean) => void;
  /** Still numbers rather than nullable: the dial has to point somewhere
   *  while unanswered, and the plan preview on earlier steps estimates
   *  against them. `answered` is what says whether they mean anything. */
  weightKg: number;
  heightCm: number;
  weightUnit: WeightUnit;
  heightUnit: "cm" | "ft";
  onWeight: (kg: number) => void;
  onHeight: (cm: number) => void;
  onWeightUnit: (unit: WeightUnit) => void;
  onHeightUnit: (unit: "cm" | "ft") => void;
  onValidityChange: (valid: boolean) => void;
}) {
  const errorId = useId();
  const weightErrorId = `${errorId}-weight`;
  const heightErrorId = `${errorId}-height`;
  const weightText = (kg: number, unit: WeightUnit) =>
    unit === "st"
      ? String(kgToStonePounds(kg).stone)
      : (unit === "lbs" ? kgToLb(kg) : kg).toFixed(1);
  const heightText = (cm: number, unit: "cm" | "ft") =>
    unit === "cm"
      ? String(Number(cm.toFixed(1)))
      : String(Math.floor(Math.round(cm / 2.54) / 12));
  const [weightAnswered, setWeightAnswered] = useState(answered);
  const [heightAnswered, setHeightAnswered] = useState(answered);
  const [weight, setWeight] = useState(() =>
    answered ? weightText(weightKg, weightUnit) : ""
  );
  const [pounds, setPounds] = useState(() =>
    answered ? String(kgToStonePounds(weightKg).pounds) : ""
  );
  const [height, setHeight] = useState(() =>
    answered ? heightText(heightCm, heightUnit) : ""
  );
  const [inches, setInches] = useState(() =>
    answered ? String(Math.round(heightCm / 2.54) % 12) : ""
  );
  const [weightValid, setWeightValid] = useState(true);
  const [heightValid, setHeightValid] = useState(true);
  /* Unanswered is reported as NOT valid, so one gate covers both. An empty
     field is not an error the user has made, though, so it draws no
     `aria-invalid` and no message — the two are tracked separately for
     exactly that reason. */
  useEffect(
    () =>
      onValidityChange(
        weightValid && heightValid && weightAnswered && heightAnswered
      ),
    [weightValid, heightValid, weightAnswered, heightAnswered, onValidityChange]
  );
  useEffect(
    // Only validated numbers reach the parent's draft. A nonempty typo
    // must not mark its old/default number as the person's answer: after
    // Back or a restart that would return as a valid measurement.
    () =>
      onAnsweredChange(
        weightValid && heightValid && weightAnswered && heightAnswered
      ),
    [weightValid, heightValid, weightAnswered, heightAnswered, onAnsweredChange]
  );
  const editWeight = (text: string, remainder: string) => {
    setWeight(text);
    setPounds(remainder);
    const hasMain = text.trim() !== "";
    const hasRemainder = weightUnit === "st" && remainder.trim() !== "";
    setWeightAnswered(hasMain);
    if (!hasMain) {
      const remValid =
        !hasRemainder ||
        (Number.isFinite(numeric(remainder)) &&
          numeric(remainder) >= 0 &&
          numeric(remainder) < 14);
      setWeightValid(remValid);
      return;
    }
    const main = numeric(text);
    const remaining = remainder.trim() === "" ? 0 : numeric(remainder);
    const kg =
      weightUnit === "st"
        ? stonePoundsToKg(main, remaining)
        : weightUnit === "lbs"
          ? lbToKg(main)
          : main;
    const valid =
      Number.isFinite(kg) &&
      kg >= WEIGHT_KG.min &&
      kg <= WEIGHT_KG.max &&
      (weightUnit !== "st" ||
        (Number.isInteger(main) && remaining >= 0 && remaining < 14));
    setWeightValid(valid);
    if (valid) onWeight(kg);
  };
  const editHeight = (text: string, remainder: string) => {
    setHeight(text);
    setInches(remainder);
    const hasMain = text.trim() !== "";
    const hasRemainder = heightUnit === "ft" && remainder.trim() !== "";
    setHeightAnswered(hasMain);
    if (!hasMain) {
      const remValid =
        !hasRemainder ||
        (Number.isFinite(numeric(remainder)) &&
          numeric(remainder) >= 0 &&
          numeric(remainder) < 12);
      setHeightValid(remValid);
      return;
    }
    const main = numeric(text);
    const remaining = remainder.trim() === "" ? 0 : numeric(remainder);
    const cm = heightUnit === "cm" ? main : (main * 12 + remaining) * 2.54;
    const valid =
      Number.isFinite(cm) &&
      cm >= HEIGHT_CM.min &&
      cm <= HEIGHT_CM.max &&
      (heightUnit !== "ft" ||
        (Number.isInteger(main) && remaining >= 0 && remaining < 12));
    setHeightValid(valid);
    if (valid) onHeight(cm);
  };
  return (
    <div className="space-y-6">
      <section
        className="rounded-2xl bg-card surface-flat p-4 space-y-3"
        aria-label="Starting weight"
      >
        {/* The unit control drops under its heading at larger text, and
            never grows past the card. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 className="text-base font-semibold">Weight</h2>
          <SegmentedControl<WeightUnit>
            ariaLabel="Weight unit"
            className="w-44 max-w-full shrink-0"
            value={weightUnit}
            options={[
              { value: "kg", label: "kg" },
              { value: "lbs", label: "lb" },
              { value: "st", label: "st" },
            ]}
            onChange={(next) => {
              // A unit correction must not accept the last valid/default value.
              const keepAnswer = weightValid && weightAnswered;
              setWeight(keepAnswer ? weightText(weightKg, next) : "");
              setPounds(
                keepAnswer ? String(kgToStonePounds(weightKg).pounds) : ""
              );
              setWeightAnswered(keepAnswer);
              setWeightValid(true);
              onWeightUnit(next);
            }}
          />
        </div>
        <div className="flex gap-3">
          <div className="flex-1 min-w-0">
            <label className="block">
              <span className="sr-only">
                Weight ({weightUnit === "lbs" ? "lb" : weightUnit})
              </span>
              <input
                inputMode="decimal"
                className={cn(
                  "ds-input",
                  valueBaseClass,
                  weightUnit === "st" ? "px-2 text-h1" : "text-display"
                )}
                value={weight}
                placeholder={weightText(weightKg, weightUnit)}
                aria-invalid={!weightValid}
                aria-describedby={!weightValid ? weightErrorId : undefined}
                onChange={(event) => editWeight(event.target.value, pounds)}
              />
            </label>
            <UnitCaption>
              {weightUnit === "lbs" ? "lb" : weightUnit}
            </UnitCaption>
          </div>
          {weightUnit === "st" && (
            <div className="flex-1 min-w-0">
              <label className="block">
                <span className="sr-only">Pounds</span>
                <input
                  inputMode="decimal"
                  className={cn("ds-input", valueBaseClass, "px-2 text-h1")}
                  value={pounds}
                  placeholder={String(kgToStonePounds(weightKg).pounds)}
                  aria-invalid={!weightValid}
                  aria-describedby={!weightValid ? weightErrorId : undefined}
                  onChange={(event) => editWeight(weight, event.target.value)}
                />
              </label>
              <UnitCaption>lb</UnitCaption>
            </div>
          )}
        </div>
        {!weightValid && (
          <p
            id={weightErrorId}
            role="alert"
            className="text-sm text-destructive-strong"
          >
            {weightUnit === "st"
              ? `Enter ${WEIGHT_KG.min}–${WEIGHT_KG.max} kg, or the equivalent in stone and pounds.`
              : `Enter ${WEIGHT_KG.min}–${WEIGHT_KG.max} kg, or the equivalent in pounds.`}
          </p>
        )}
        <WeightScaleDial
          key={weightUnit}
          unit={weightUnit === "lbs" ? "lb" : weightUnit}
          value={weightUnit === "kg" ? weightKg : kgToLb(weightKg)}
          minimum={weightUnit === "kg" ? WEIGHT_KG.min : kgToLb(WEIGHT_KG.min)}
          maximum={weightUnit === "kg" ? WEIGHT_KG.max : kgToLb(WEIGHT_KG.max)}
          onChange={(value) => {
            const kg = weightUnit === "kg" ? value : lbToKg(value);
            onWeight(kg);
            setWeight(weightText(kg, weightUnit));
            setPounds(String(kgToStonePounds(kg).pounds));
            setWeightValid(true);
            setWeightAnswered(true);
          }}
        />
        <p className="text-sm text-muted-foreground">
          Spin the scale or tap the number to type. This sets up your plan; it
          doesn’t log a weigh-in.
        </p>
      </section>
      <section
        className="rounded-2xl bg-card surface-flat p-4 space-y-3"
        aria-label="Height"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 className="text-base font-semibold">Height</h2>
          <SegmentedControl<"cm" | "ft">
            ariaLabel="Height unit"
            className="w-36 max-w-full shrink-0"
            value={heightUnit}
            options={[
              { value: "cm", label: "cm" },
              { value: "ft", label: "ft / in" },
            ]}
            onChange={(next) => {
              const keepAnswer = heightValid && heightAnswered;
              setHeight(keepAnswer ? heightText(heightCm, next) : "");
              setInches(
                keepAnswer ? String(Math.round(heightCm / 2.54) % 12) : ""
              );
              setHeightAnswered(keepAnswer);
              setHeightValid(true);
              onHeightUnit(next);
            }}
          />
        </div>
        <div className="flex gap-3">
          <div className="flex-1 min-w-0">
            <label className="block">
              <span className="sr-only">Height ({heightUnit})</span>
              <input
                inputMode="decimal"
                enterKeyHint={heightUnit === "ft" ? "next" : "done"}
                className={cn(
                  "ds-input",
                  valueBaseClass,
                  heightUnit === "ft" ? "px-2 text-h1" : "text-display"
                )}
                value={height}
                placeholder={heightText(heightCm, heightUnit)}
                aria-invalid={!heightValid}
                aria-describedby={!heightValid ? heightErrorId : undefined}
                onChange={(event) => editHeight(event.target.value, inches)}
              />
            </label>
            <UnitCaption>{heightUnit}</UnitCaption>
          </div>
          {heightUnit === "ft" && (
            <div className="flex-1 min-w-0">
              <label className="block">
                <span className="sr-only">Inches</span>
                <input
                  inputMode="decimal"
                  enterKeyHint="done"
                  className={cn("ds-input", valueBaseClass, "px-2 text-h1")}
                  value={inches}
                  placeholder={String(Math.round(heightCm / 2.54) % 12)}
                  aria-invalid={!heightValid}
                  aria-describedby={!heightValid ? heightErrorId : undefined}
                  onChange={(event) => editHeight(height, event.target.value)}
                />
              </label>
              <UnitCaption>in</UnitCaption>
            </div>
          )}
        </div>
        {!heightValid && (
          <p
            id={heightErrorId}
            role="alert"
            className="text-sm text-destructive-strong"
          >
            Enter {HEIGHT_CM.min}–{HEIGHT_CM.max} cm ({heightRangeInFeet()}).
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Tap the number to type your height.
        </p>
      </section>
    </div>
  );
}
