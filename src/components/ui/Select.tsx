/**
 * Tropos design-system Select primitive.
 *
 * A native `<select>` on the `.ds-input` field, with the house chevron.
 * Native underneath on purpose: on iOS a select opens the system picker
 * wheel, the control a phone user already knows, and VoiceOver and the
 * keyboard get the platform's own handling. A custom listbox would trade
 * all of that for looks.
 *
 * The field is the text field's: `.ds-input` (components.css) gives the
 * radius, the 3:1 edge, the card fill, the inset, the 3rem floor (above
 * the 44px target) and the focus glow, so a select beside a text input
 * reads as the same kind of box. `appearance-none` drops the engine's own
 * arrow, which WebKit and Chromium draw differently, and the chevron here
 * replaces it with room cleared on the right.
 *
 * Focus: WebKit matches `:focus-visible` on a TAPPED select, so the global
 * keyboard outline would frame every tap on a phone. Focus that starts
 * with a pointer carries `.ds-input-pointer-focus` (components.css) until
 * blur; a keyboard focus never does and keeps the outline.
 *
 * Layout: `className` sizes the box (width, margin, flex) and the field
 * fills it, full width unless told otherwise. `fieldClassName` reaches the
 * select itself, for the rare one that must read as part of a figure (the
 * weight sheet's unit). `icon` puts a decorative glyph inside the field on
 * the left.
 *
 * Single choice only: `multiple` and `size` render a list box, which has
 * no chevron and is not this control.
 */
import { useState } from "react";
import type { ReactNode, Ref, SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import { QUIET_PLATE } from "@/components/ui/buttonClasses";
import { cn } from "@/lib/utils";

interface SelectProps extends Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  "className" | "multiple" | "size"
> {
  children: ReactNode;
  /** Layout on the box: width, margin, flex. Full width by default. */
  className?: string;
  /** Type and inset on the select itself. */
  fieldClassName?: string;
  /** A decorative glyph inside the field, before the value. */
  icon?: ReactNode;
  ref?: Ref<HTMLSelectElement>;
}

export function Select({
  children,
  className,
  fieldClassName,
  icon,
  onPointerDown,
  onBlur,
  ref,
  ...rest
}: SelectProps) {
  const [pointerFocus, setPointerFocus] = useState(false);
  return (
    // A span, so the box can sit inside a <label> (phrasing content only).
    <span className={cn("relative block w-full", className)}>
      {icon ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 inline-flex -translate-y-1/2 text-muted-foreground"
        >
          {icon}
        </span>
      ) : null}
      <select
        ref={ref}
        {...rest}
        onPointerDown={(event) => {
          setPointerFocus(true);
          onPointerDown?.(event);
        }}
        onBlur={(event) => {
          setPointerFocus(false);
          onBlur?.(event);
        }}
        className={cn(
          "peer ds-input appearance-none w-full min-w-0 max-w-full cursor-pointer pr-[36px] text-sm disabled:cursor-not-allowed",
          icon && "pl-10",
          pointerFocus && "ds-input-pointer-focus",
          fieldClassName
        )}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-[12px] top-1/2 size-4 -translate-y-1/2 text-muted-foreground peer-disabled:opacity-50"
      />
    </span>
  );
}

type UnseenSelectProps = Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  "className" | "multiple" | "size"
> & {
  "aria-label": string;
};

/** The real control, laid unseen over whatever shows what is picked: its
 *  nearest positioned parent. */
function UnseenSelect({ children, ...rest }: UnseenSelectProps) {
  return (
    <select
      {...rest}
      className="peer absolute inset-0 size-full cursor-pointer appearance-none text-base opacity-0 disabled:cursor-not-allowed"
    >
      {children}
    </select>
  );
}

/**
 * The same phone picker behind a plate that says what is picked: a filter
 * beside a search, where an outlined field would mean "type here" (§14al).
 * It is as wide as its own words, not as its longest option, and filled
 * once it narrows the list. The select lies over the plate unseen, so a
 * tap, the keyboard and VoiceOver all meet the real control.
 */
export function SelectPlate<T extends string>({
  value,
  options,
  onChange,
  filled,
  className,
  "aria-label": label,
}: {
  value: T;
  options: readonly T[];
  onChange: (next: T) => void;
  /** Something is picked: ink, as the picked chip beside it. */
  filled: boolean;
  className?: string;
  "aria-label": string;
}) {
  return (
    <span
      className={cn(
        "relative inline-flex h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-[14px] text-sm font-semibold has-[select:focus-visible]:ring-2 has-[select:focus-visible]:ring-primary",
        filled
          ? "bg-foreground text-background"
          : cn(QUIET_PLATE, "text-foreground"),
        className
      )}
    >
      <span aria-hidden="true">{value}</span>
      <ChevronDown className="size-4 shrink-0 opacity-70" aria-hidden="true" />
      <UnseenSelect
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </UnseenSelect>
    </span>
  );
}

/**
 * The same phone picker over a whole row that says what it is for ("Swap
 * for another run"): one tap anywhere on the row opens it, and VoiceOver and
 * a keyboard meet the real control. It lies over a `SettingsRow` with
 * nothing else to press, and draws the row's focus ring.
 */
export function SelectOver(props: UnseenSelectProps) {
  return (
    <>
      <UnseenSelect {...props} />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 peer-focus-visible:ring-2 peer-focus-visible:ring-inset peer-focus-visible:ring-primary"
      />
    </>
  );
}

export default Select;
