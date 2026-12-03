import { useRef } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A choice drawn as photograph cards, two to a row (Run plan's running goal
 * and distance, as Runna draws them; setup's goal and its Lifting, Running
 * or Both; Lift plan's focus; DESIGN_GUIDE §14m rule 26). Each card is a
 * photograph under a scrim, its name and one fact at its foot in white, and
 * the chosen one has its tone's ring and a tick: the running colour, the
 * lifting colour, or the chrome's where a selection is neutral (DS10 call 1).
 *
 * The same radiogroup as `SegmentedControl` (role, roving tabindex, arrows,
 * Home and End): a card's name is its label alone, and its fact is its
 * description, so "Marathon" is still the radio's name. An odd last card
 * takes the whole row. With larger text the cards go one to a row, and a
 * card grows taller rather than cutting its words.
 */
export interface PhotoChoice<T extends string> {
  value: T;
  label: string;
  /** One line under the name, e.g. "42.2 km · 12+ weeks". */
  fact: string;
  photo: string;
  /** Where the photograph's subject sits, as CSS object-position. */
  focus?: string;
  /** This card's tone where it differs from the group's (setup's goals:
   *  Support my running is a running card among lifting ones). */
  tone?: PhotoChoiceTone;
}

export type PhotoChoiceTone = "running" | "lifting" | "neutral";

/** The chosen card's ring, and its tick's fill and mark. */
const TONE: Record<PhotoChoiceTone, { ring: string; tick: string }> = {
  running: { ring: "ring-running", tick: "bg-running text-white" },
  lifting: { ring: "ring-lifting", tick: "bg-lifting text-white" },
  neutral: {
    ring: "ring-foreground",
    tick: "bg-foreground text-background",
  },
};

export default function PhotoChoiceCards<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  tall = false,
  large = false,
  tone = "running",
  selectionRole = "radio",
}: {
  ariaLabel: string;
  options: PhotoChoice<T>[];
  value: T | null | undefined;
  onChange: (next: T) => void;
  /** The taller card (the running goal), for a two-line name. */
  tall?: boolean;
  /** One to a row and taller, for a screen that asks this alone (setup's
   *  first question, DS12): the photograph shows the person whole. */
  large?: boolean;
  /** The chosen card's colour: the running colour unless said. */
  tone?: PhotoChoiceTone;
  /** `radio` (default) uses roving-tabindex radiogroup semantics; `button`
   *  uses standard button group + `aria-pressed` semantics so questions
   *  shared with AddLiftingFlow / RunPlanSettings keep button roles. */
  selectionRole?: "radio" | "button";
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = options.findIndex((o) => o.value === value);
  const tabbable = selectedIndex >= 0 ? selectedIndex : 0;
  const isRadio = selectionRole === "radio";

  function select(index: number) {
    const option = options[index];
    if (!option) return;
    refs.current[index]?.focus();
    if (!isRadio || option.value !== value) onChange(option.value);
  }

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    if (!isRadio) return;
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
      role={isRadio ? "radiogroup" : "group"}
      aria-label={ariaLabel}
      /* Two to a row, or one once larger text makes a card narrower than
         8.5rem (the minimum is in rem, so it grows with the text): a
         name like "Marathon" then has the row to itself. */
      className={cn(
        "grid gap-2",
        large
          ? "grid-cols-1 gap-3"
          : "grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))]"
      )}
    >
      {options.map((option, index) => {
        const selected = index === selectedIndex;
        const toneClasses = TONE[option.tone ?? tone];
        const id = `${ariaLabel}-${option.value}`.replace(/\s+/g, "-");
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role={isRadio ? "radio" : undefined}
            aria-checked={isRadio ? selected : undefined}
            aria-pressed={isRadio ? undefined : selected}
            aria-labelledby={`${id}-label`}
            aria-describedby={`${id}-fact`}
            tabIndex={isRadio ? (index === tabbable ? 0 : -1) : undefined}
            onClick={() => select(index)}
            onKeyDown={isRadio ? (e) => onKeyDown(e, index) : undefined}
            className={cn(
              "photo-choice relative isolate flex overflow-hidden rounded-xl text-left",
              "motion-safe:transition-transform active:scale-[0.98]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              large ? "min-h-[136px]" : tall ? "min-h-[104px]" : "min-h-[88px]",
              // An odd last card takes the whole row.
              !large && options.length % 2 === 1 && index === options.length - 1
                ? "col-span-full"
                : undefined,
              /* A ring outside the card, so the photograph keeps its
                 edge. Not an outline: a tapped card has focus, and the
                 global :focus:not(:focus-visible) rule (index.css) takes
                 the outline off it, so the chosen card had no edge. */
              selected && [
                "ring-2 ring-offset-2 ring-offset-background",
                toneClasses.ring,
              ]
            )}
          >
            <img
              src={option.photo}
              alt=""
              aria-hidden="true"
              decoding="async"
              draggable={false}
              className="absolute inset-0 -z-10 size-full object-cover"
              style={{ objectPosition: option.focus ?? "center" }}
            />
            <span aria-hidden="true" className="photo-choice-scrim -z-10" />
            <span className="mt-auto flex flex-col gap-0.5 p-3 text-stage-foreground">
              <span
                id={`${id}-label`}
                className={cn(
                  "font-bold leading-tight tracking-tight",
                  large ? "text-xl" : "text-lg"
                )}
              >
                {option.label}
              </span>
              <span
                id={`${id}-fact`}
                className={cn(
                  "font-medium text-stage-foreground/85",
                  large ? "text-sm" : "text-xs"
                )}
              >
                {option.fact}
              </span>
            </span>
            {selected && (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute right-2 top-2 flex size-5 items-center justify-center rounded-full",
                  toneClasses.tick
                )}
              >
                <Check className="size-3.5" strokeWidth={3} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
