import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * One of a few short choices, side by side. Native radios, so the arrow
 * keys, a form and a screen reader work with no script of ours. `label` is
 * what is being chosen; it is read out, and drawn only if `showLabel`.
 */
export default function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  showLabel = false,
  className,
}: {
  label: string;
  options: readonly { value: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  showLabel?: boolean;
  className?: string;
}) {
  const name = useId();
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend
        className={showLabel ? "mb-2 text-base font-semibold" : "sr-only"}
      >
        {label}
      </legend>
      <div className="site-segmented">
        {options.map((option) => (
          <label key={option.value}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
