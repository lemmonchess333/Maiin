import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  cssEase,
  DURATION_BASE,
  DURATION_FAST,
  DURATION_SLOW,
  EASE_DRAWER,
} from "@/lib/motion";

const BELOW = "translateY(100%)";
const EASING = cssEase(EASE_DRAWER);

/** Every scrolled part of the screen, and how far. */
function scrolledParts(screen: HTMLElement): [Element, number][] {
  return [...screen.querySelectorAll("*")]
    .filter((part) => part.scrollTop > 0)
    .map((part) => [part, part.scrollTop]);
}

/**
 * A workout comes up over the page that started it and goes back down
 * when it is put away, as iOS presents a screen you will return from. It
 * used to replace the page in one frame, both ways, which said nothing
 * about the workout still being kept underneath.
 *
 * The way down is drawn with the screen's own nodes after React has let
 * go of them. Holding the component for the length of an exit animation
 * would hold what its unmount does (the draft is flushed, "Workout kept"
 * is said, the page behind is woken), and Train reads the draft at once.
 *
 * Focus goes to the workout's name, and back to what started it: it stayed
 * on Start, under the workout.
 */
export default function WorkoutRise({ children }: { children: ReactNode }) {
  const ref = useFocusTrap<HTMLDivElement>(true, "heading");
  const reduce = useReducedMotion();
  const reduceRef = useRef(reduce);
  useLayoutEffect(() => {
    reduceRef.current = reduce;
  }, [reduce]);

  useLayoutEffect(() => {
    const screen = ref.current;
    // jsdom has no Element.animate: the screen is simply there, and gone.
    if (!screen || typeof screen.animate !== "function") return;
    if (reduceRef.current)
      screen.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: DURATION_FAST * 1000,
      });
    else
      screen.animate([{ transform: BELOW }, { transform: "none" }], {
        duration: DURATION_SLOW * 1000,
        easing: EASING,
      });
    return () => {
      const scrolled = scrolledParts(screen);
      queueMicrotask(() => {
        // Still in the page: Strict Mode ran the effect twice, and the
        // workout has not closed.
        if (screen.isConnected) return;
        screen.inert = true;
        screen.setAttribute("aria-hidden", "true");
        document.body.append(screen);
        for (const [part, top] of scrolled) part.scrollTop = top;
        const leaving = reduceRef.current
          ? screen.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: DURATION_FAST * 1000,
            })
          : screen.animate([{ transform: "none" }, { transform: BELOW }], {
              duration: DURATION_BASE * 1000,
              easing: EASING,
            });
        const drop = () => screen.remove();
        void leaving.finished.then(drop, drop);
      });
    };
  }, [ref]);

  return (
    <div ref={ref} data-workout-rise className="fixed inset-0 z-50">
      {children}
    </div>
  );
}
