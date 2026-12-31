import { useCallback, useEffect, useState } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/** The fixed button's words until the facts have been seen. */
export const FACTS_FIRST_LABEL = "Continue";

/**
 * On a screen whose pay button stays in place while the offer scrolls, the
 * key facts can be below the fold when it is tapped, and UK law wants them
 * read without a step that buying does not need. So until their last line
 * has been on screen the button reads "Continue" and goes to them; after
 * that it pays. Where the button follows the facts (the Pro page, and any
 * of the three at the largest text) this has nothing to do.
 *
 * `cardRef` goes on `KeyFacts`. Without an IntersectionObserver nothing can
 * be known, and the button pays.
 */
export function useFactsFirst() {
  const [card, setCard] = useState<HTMLElement | null>(null);
  const [seen, setSeen] = useState(
    () => typeof IntersectionObserver === "undefined"
  );
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const last = card?.querySelector("dl > :last-child");
    if (!last || seen) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { threshold: 0.5 }
    );
    observer.observe(last);
    return () => observer.disconnect();
  }, [card, seen]);

  /** Bring the facts up, and start a screen reader at their heading. */
  const showFacts = useCallback(() => {
    const heading = card?.querySelector("h2");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    card?.scrollIntoView({
      block: "start",
      behavior: reducedMotion ? "auto" : "smooth",
    });
    setSeen(true);
  }, [card, reducedMotion]);

  return { cardRef: setCard, factsSeen: seen, showFacts };
}
