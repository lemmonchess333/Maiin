import { useId, useRef } from "react";
import Button from "@/components/ui/Button";
import OptionMark from "@/components/ui/OptionMark";
import { optionTile } from "@/components/ui/buttonClasses";
import ChoiceArt, {
  type ChoiceArtSpec,
} from "@/components/onboarding/ChoiceArt";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

export interface ChoiceRadioOption<T extends string> {
  value: T;
  label: string;
  desc?: string;
  art?: ChoiceArtSpec;
}

/**
 * Single-select choice cards backed by Tropos's drawn `ChoiceArt` and the
 * shared `Button` primitive. Keeps full WAI-ARIA radiogroup semantics
 * (roving tabindex, arrow/Home/End keys, label-only `aria-labelledby`,
 * description in `aria-describedby`) while matching `OptionCard`'s flat
 * surface and `@max-[15em]:hidden` large-text treatment.
 */
export default function ChoiceRadioGroup<T extends string>({
  ariaLabel,
  pills = false,
  options,
  value,
  onChange,
}: {
  ariaLabel: string;
  pills?: boolean;
  options: readonly ChoiceRadioOption<T>[];
  value: T | null | undefined;
  onChange: (next: T) => void;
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
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={pills ? "flex flex-wrap gap-2" : "space-y-3"}
    >
      {options.map((option, index) => {
        const selected = index === selectedIndex;
        const optionId = `${groupId}-${option.value}`;
        return (
          <div
            key={option.value}
            className={pills ? "max-w-full" : "@container"}
          >
            <Button
              ref={(el) => {
                refs.current[index] = el;
              }}
              variant={pills ? (selected ? "neutral" : "secondary") : "ghost"}
              fullWidth={!pills}
              role="radio"
              aria-checked={selected}
              aria-labelledby={`${optionId}-label`}
              aria-describedby={option.desc ? `${optionId}-desc` : undefined}
              tabIndex={index === tabbable ? 0 : -1}
              onClick={() => select(index)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className={
                pills
                  ? "h-auto min-h-11 px-3 py-2 whitespace-normal"
                  : cn(
                      "h-auto justify-start gap-3 p-[16px] rounded-2xl text-left whitespace-normal hover:bg-card",
                      optionTile(selected, "page")
                    )
              }
            >
              {!pills && option.art && (
                <span
                  className="shrink-0 @max-[15em]:hidden"
                  aria-hidden="true"
                >
                  <ChoiceArt art={option.art} />
                </span>
              )}
              <span className="flex-1 min-w-0 break-words @max-[15em]:hyphens-auto">
                <span
                  id={`${optionId}-label`}
                  className={
                    pills
                      ? "block text-sm font-semibold"
                      : "block text-base font-semibold"
                  }
                >
                  {option.label}
                </span>
                {option.desc && (
                  <span
                    id={`${optionId}-desc`}
                    className={
                      pills
                        ? "sr-only"
                        : "block mt-1 text-sm font-normal text-muted-foreground"
                    }
                  >
                    {option.desc}
                  </span>
                )}
              </span>
              {!pills && <OptionMark picked={selected} />}
            </Button>
          </div>
        );
      })}
    </div>
  );
}
