import { FOOD_NAME_MAX } from "@/lib/mealEntry";
import { cn } from "@/lib/utils";

/**
 * A pantry food's or a recipe's name. A name the pantry already holds is
 * said under the field and goes as soon as the name is changed: as a toast
 * it left after a few seconds, with the same name still in the field and
 * nothing beside it.
 */
export default function FoodNameField({
  id,
  label = "Name",
  value,
  onChange,
  taken,
  placeholder,
  disabled,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (next: string) => void;
  /** The name the last save was refused for, or null. */
  taken: string | null;
  placeholder?: string;
  disabled?: boolean;
}) {
  const refused = taken !== null && taken === value.trim();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm text-muted-foreground">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        maxLength={FOOD_NAME_MAX}
        disabled={disabled}
        aria-invalid={refused || undefined}
        aria-describedby={refused ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "ds-input px-3 py-3 text-base",
          refused && "border-destructive"
        )}
      />
      {refused && (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-sm text-destructive-strong"
        >
          {taken} is already in your pantry.
        </p>
      )}
    </div>
  );
}
