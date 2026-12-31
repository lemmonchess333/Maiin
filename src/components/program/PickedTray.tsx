import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { m } from "framer-motion";
import { PRESS_ROUND } from "@/components/ui/buttonClasses";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import { SPRING_SNAP } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { Exercise } from "@/lib/exercises";

/**
 * The exercises picked so far, over the picker's Add button: a picture each,
 * in the order they were ticked, which is the order they are added in. A tap
 * takes one back out, wherever the list has scrolled to.
 *
 * It gives its row back to the list on a screen under 560 px tall: a phone
 * on its side, or one with the keyboard up over a search.
 */
export default function PickedTray({
  picked,
  onRemove,
  disabled,
}: {
  picked: readonly Exercise[];
  onRemove: (id: string) => void;
  /** While the picks are being added. */
  disabled: boolean;
}) {
  const motionSafe = useMotionSafe();
  const ref = useRef<HTMLUListElement>(null);
  const shown = useRef(0);

  // A new pick goes on the end, which past six or so is off the screen.
  useEffect(() => {
    const list = ref.current;
    if (list && picked.length > shown.current)
      list.scrollLeft = list.scrollWidth;
    shown.current = picked.length;
  }, [picked.length]);

  const remove = (id: string, button: HTMLButtonElement) => {
    // The button goes with its exercise, so focus moves to the one beside
    // it and not to the top of the page.
    const item = button.closest("li");
    const beside = item?.nextElementSibling ?? item?.previousElementSibling;
    if (document.activeElement === button)
      beside?.querySelector("button")?.focus({ preventScroll: true });
    onRemove(id);
  };

  return (
    <ul
      ref={ref}
      data-no-page-swipe
      aria-label="Picked exercises"
      className="-mx-4 -mt-2 mb-2 flex gap-[10px] overflow-x-auto scroll-smooth px-4 py-2 [scrollbar-width:none] motion-reduce:scroll-auto [@media(max-height:560px)]:hidden"
    >
      {picked.map((exercise) => (
        <m.li
          key={exercise.id}
          initial={motionSafe({ opacity: 0, scale: 0.8 })}
          animate={{ opacity: 1, scale: 1 }}
          transition={SPRING_SNAP}
          className="shrink-0"
        >
          <button
            type="button"
            aria-label={`Remove ${exercise.name}`}
            disabled={disabled}
            onClick={(e) => remove(exercise.id, e.currentTarget)}
            className={cn("relative block rounded-xl", PRESS_ROUND)}
          >
            <ExerciseThumb
              exerciseId={exercise.id}
              className="size-[48px] bg-lifting/15"
            />
            <span className="absolute -right-[6px] -top-[6px] flex size-[20px] items-center justify-center rounded-full bg-foreground text-background">
              <X className="size-[12px]" strokeWidth={3} aria-hidden="true" />
            </span>
          </button>
        </m.li>
      ))}
    </ul>
  );
}
