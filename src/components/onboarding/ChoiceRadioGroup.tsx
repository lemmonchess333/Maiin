import { useId, useRef } from "react";
import { Check } from "lucide-react";
import Button from "@/components/ui/Button";
import ChoiceArt, {
  type ChoiceArtSpec,
} from "@/components/onboarding/ChoiceArt";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

export type ChoiceRadioTone = "lifting" | "running" | "neutral";

export interface ChoiceRadioOption<T extends string> {
  value: T;
  label: string;
  desc?: string;
  art?: ChoiceArtSpec;
  tone?: ChoiceRadioTone;
}

const TONE: Record<ChoiceRadioTone, { selected: string; accent: string }> = {
  lifting: {
    selected: "bg-card border-primary ring-1 ring-primary",
    accent: "text-lifting-strong",
  },
  running: {
    selected: "bg-card border-running ring-1 ring-running",
    accent: "text-running-strong",
  },
  neutral: {
    selected: "bg-card border-foreground ring-1 ring-foreground",
    accent: "text-foreground",
  },
};

/**
 * Single-select choice cards backed by Tropos's drawn `ChoiceArt` and the
 * shared `Button` primitive. Keeps full WAI-ARIA radiogroup semantics
 * (roving tabindex, arrow/Home/End keys, label-only `aria-labelledby`,
 * description in `aria-describedby`) while matching `OptionCard`'s flat
 * surface and `@max-[15em]:hidden` large-text treatment.
 */
export default function ChoiceRadioGroup<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  tone = "lifting",
}: {
  ariaLabel: string;
  options: readonly ChoiceRadioOption<T>[];
  value: T | null | undefined;
  onChange: (next: T) => void;
  tone?: ChoiceRadioTone;
}) {
  const groupId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = options.findIndex((o) => o.value === value);
  const tabbable = selectedIndex >= 0 ? selectedIndex : 0;

  function select(index: number) {
    const option = options[index];
    if (!option) return;
    refs.current[index]?.focus();
    if (option.value !== value) {
      haptic("select");
      onChange(option.value);
    }
  }

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const last = options.length - 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? index === last
          ? 0
          : index + 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? index === 0
            ? last
            : index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : e.key === " " || e.key === "Enter"
                ? index
                : null;
    if (next === null) return;
    e.preventDefault();
    select(next);
  }

  return (
    <div role="radiogroup" aria-label={ariaLabel} className="space-y-3">
      {options.map((option, index) => {
        const selected = index === selectedIndex;
        const toneClasses = TONE[option.tone ?? tone];
        const optionId = `${groupId}-${option.value}`;
        return (
          <div key={option.value} className="@container">
            <Button
              ref={(el) => {
                refs.current[index] = el;
              }}
              variant="outline"
              fullWidth
              role="radio"
              aria-checked={selected}
              aria-labelledby={`${optionId}-label`}
              aria-describedby={option.desc ? `${optionId}-desc` : undefined}
              tabIndex={index === tabbable ? 0 : -1}
              onClick={() => select(index)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className={cn(
                "h-auto justify-start gap-3 p-[16px] rounded-2xl text-left whitespace-normal",
                selected
                  ? toneClasses.selected
                  : "bg-card surface-flat dark:border-transparent"
              )}
            >
              {option.art && (
                <span
                  className={cn(
                    "shrink-0 @max-[15em]:hidden",
                    toneClasses.accent
                  )}
                  aria-hidden="true"
                >
                  <ChoiceArt art={option.art} />
                </span>
              )}
              <span className="flex-1 min-w-0 break-words hyphens-auto">
                <span
                  id={`${optionId}-label`}
                  className="block text-base font-semibold"
                >
                  {option.label}
                </span>
                {option.desc && (
                  <span
                    id={`${optionId}-desc`}
                    className="block mt-1 text-sm font-normal text-muted-foreground"
                  >
                    {option.desc}
                  </span>
                )}
              </span>
              <span className="w-[16px] shrink-0" aria-hidden="true">
                {selected && (
                  <Check className={cn("size-[16px]", toneClasses.accent)} />
                )}
              </span>
            </Button>
          </div>
        );
      })}
    </div>
  );
}
