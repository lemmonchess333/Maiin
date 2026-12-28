import {
  useId,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Minus, Plus } from "lucide-react";
import { clsx } from "clsx";

interface FieldProps {
  label: ReactNode;
  value: string;
  onChange: (text: string) => void;
  /** Beside the number, and read with it: "kg". */
  unit?: string;
  /** What is wrong with what was typed. */
  problem?: string;
  /** What a phone's keyboard should have: whole numbers alone, or a point.
   *  A time is typed with either: "22.30" reads as 22:30. */
  keys?: "numeric" | "decimal";
  className?: string;
}

/** The width of what is typed: a digit's each, half of one for a point or a
 *  colon, and a little for the caret. */
function roomFor(text: string) {
  const marks = text.replace(/[^.,:]/g, "").length;
  const wide = Math.max(1, text.length - marks) + marks * 0.45 + 0.2;
  return `${wide.toFixed(2)}ch`;
}

function Problem({ id, children }: { id: string; children?: string }) {
  return (
    <p id={id} role="status" className={children ? "tool-problem" : "sr-only"}>
      {children}
    </p>
  );
}

/**
 * A number at the size of an answer, typed in place or moved with a minus
 * and a plus (the up and down arrow keys do the same).
 */
export function BigNumber({
  label,
  value,
  onChange,
  onStep,
  stepWords: [less, more],
  atLeast = false,
  atMost = false,
  unit,
  problem,
  aside,
  keys = "decimal",
  className,
}: FieldProps & {
  /** Across from the label: a choice of units. */
  aside?: ReactNode;
  onStep: (direction: -1 | 1) => void;
  /** What the two buttons say: "2.5 kg less", "2.5 kg more". */
  stepWords: readonly [less: string, more: string];
  /** At the end of its range, so that button rests. */
  atLeast?: boolean;
  atMost?: boolean;
}) {
  const id = useId();
  const arrows = (event: KeyboardEvent) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    onStep(event.key === "ArrowUp" ? 1 : -1);
  };
  return (
    <div className={clsx("min-w-0", className)}>
      <div className="tool-label-row">
        <label htmlFor={id} className="tool-label">
          {label}
        </label>
        {aside}
      </div>
      <div className="tool-field">
        <button
          type="button"
          aria-label={less}
          disabled={atLeast}
          onClick={() => onStep(-1)}
        >
          <Minus className="size-[22px]" aria-hidden="true" />
        </button>
        <label className="tool-figure" htmlFor={id}>
          <input
            id={id}
            type="text"
            inputMode={keys}
            autoComplete="off"
            value={value}
            maxLength={8}
            aria-invalid={problem ? true : undefined}
            aria-describedby={`${id}-problem`}
            onKeyDown={arrows}
            onChange={(event) => onChange(event.target.value)}
            onFocus={(event) => event.target.select()}
            style={{ "--typed": roomFor(value) } as CSSProperties}
          />
          {unit && <span>{unit}</span>}
        </label>
        <button
          type="button"
          aria-label={more}
          disabled={atMost}
          onClick={() => onStep(1)}
        >
          <Plus className="size-[22px]" aria-hidden="true" />
        </button>
      </div>
      <Problem id={`${id}-problem`}>{problem}</Problem>
    </div>
  );
}

/** A number the sum needs that is not its subject: an age, a height. */
export function NumberBox({
  label,
  value,
  onChange,
  unit,
  problem,
  keys = "decimal",
  className,
}: FieldProps) {
  const id = useId();
  return (
    <div className={clsx("min-w-0", className)}>
      <label htmlFor={id} className="tool-label">
        {label}
      </label>
      <label className="tool-box" htmlFor={id}>
        <input
          id={id}
          type="text"
          inputMode={keys}
          autoComplete="off"
          value={value}
          maxLength={8}
          aria-invalid={problem ? true : undefined}
          aria-describedby={`${id}-problem`}
          onChange={(event) => onChange(event.target.value)}
        />
        {unit && <span>{unit}</span>}
      </label>
      <Problem id={`${id}-problem`}>{problem}</Problem>
    </div>
  );
}
