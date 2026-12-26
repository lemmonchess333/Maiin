import { useId, type ReactNode } from "react";
import { clsx } from "clsx";

export interface ChoiceOption<T extends string> {
  value: T;
  title: string;
  line?: ReactNode;
  /** A short mark beside the title: "Pro". */
  tag?: string;
}

/**
 * One of a few choices that each need a sentence, as large rows. Native
 * radios, named by the title and described by the line.
 */
export default function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  /** What is being chosen, read out and not drawn. */
  label: string;
  options: readonly ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  const name = useId();
  return (
    <fieldset className={clsx("min-w-0", className)}>
      <legend className="sr-only">{label}</legend>
      <div className="grid gap-1">
        {options.map((option) => (
          <label key={option.value} className="site-choice">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              aria-labelledby={`${name}-${option.value}`}
              aria-describedby={
                option.line ? `${name}-${option.value}-line` : undefined
              }
            />
            <span aria-hidden="true" className="site-radio" />
            <span className="min-w-0">
              <span
                id={`${name}-${option.value}`}
                className="flex items-center gap-2 text-lg font-bold"
              >
                {option.title}{" "}
                {option.tag && <span className="site-tag">{option.tag}</span>}
              </span>
              {option.line && (
                <span
                  id={`${name}-${option.value}-line`}
                  className="mt-1 block text-muted-foreground text-pretty"
                >
                  {option.line}
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
